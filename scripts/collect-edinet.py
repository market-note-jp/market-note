"""Collect EDINET v2 metadata for listed companies and unambiguous listed targets.

Index only public filings with an EDINET viewer PDF. Store neither documents nor
API credentials. Start with 30 JST days, accumulate up to 365 and reconcile
older source dates in bounded batches. File dates include operations on past
filings (EDINET API specification, sections 3-1-4–7).
"""

import argparse
import csv
import io
import json
import os
import re
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

JST = timezone(timedelta(hours=9))
API = "https://api.edinet-fsa.go.jp/api/v2/documents.json"
CODES = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip"
PDF = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/"
DOC_ID = re.compile(r"S[0-9A-Z]{7}\Z")
MAX_BYTES = 32 * 1024 * 1024
RECENT_DAYS = 30
RETENTION_DAYS = 365
HISTORY_BATCH = 8
ONE_DAY = timedelta(days=1)


class SourceError(Exception):
    """A source is unavailable or inconsistent. Keep the previous snapshot."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    # The API key is passed in a query parameter. Never follow redirects.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self, key):
        self.key = key
        self.opener = urllib.request.build_opener(NoRedirect)
        self.previous_request = None

    def read(self, url):
        for attempt in range(3):
            if self.previous_request is not None:
                delay = self.previous_request + 1 - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
            self.previous_request = time.monotonic()
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "MarketNote-EDINET/1.0"})
                with self.opener.open(req, timeout=30) as response:
                    body = response.read(MAX_BYTES + 1)
                if len(body) > MAX_BYTES:
                    raise SourceError("Source response exceeded the size limit")
                return body
            except urllib.error.HTTPError as error:
                status = error.code
                error.close()
                if status != 429 and not 500 <= status <= 599:
                    raise SourceError("Source rejected the request") from None
            except (OSError, EOFError):
                pass
            if attempt < 2:
                time.sleep(2 ** attempt)
        raise SourceError("Source unavailable after retries") from None

    def companies(self):
        return read_companies(self.read(CODES))

    def filings(self, day):
        params = {"date": day.isoformat(), "type": "2", "Subscription-Key": self.key}
        payload = json.loads(self.read(API + "?" + urllib.parse.urlencode(params)))
        return validate_list(payload, day)


def read_companies(data):
    companies = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = [item for item in archive.infolist() if item.filename.lower().endswith(".csv")]
        if len(files) != 1 or files[0].file_size > MAX_BYTES:
            raise SourceError("Unexpected company directory")
        with archive.open(files[0]) as stream, io.TextIOWrapper(stream, encoding="cp932", newline="") as csv_file:
            rows = csv.reader(csv_file)
            summary = next(rows)
            header = [unicodedata.normalize("NFKC", value) for value in next(rows)]
            columns = [header.index(name) for name in ("EDINETコード", "上場区分", "提出者名", "証券コード")]
            if len(summary) < 4 or not re.fullmatch(r"[0-9]+件", summary[3]):
                raise SourceError("Unrecognized company directory count")
            total = 0
            for row in rows:
                if not row:
                    continue
                total += 1
                edinet, listed, name, code = (row[i].strip() for i in columns)
                if listed != "上場" or not code:
                    continue
                if not (re.fullmatch(r"E[0-9]{5}", edinet) and name and re.fullmatch(r"[A-Z0-9]{4,5}", code)):
                    raise SourceError("Invalid listed company")
                # EDINET uses a fifth issue digit. 72030 is quoted as 7203.
                companies[edinet] = (name, code[:4] if len(code) == 5 and code[-1] == "0" else code)
            if total != int(summary[3][:-1]) or not companies:
                raise SourceError("Incomplete company directory")
    return companies


def validate_list(payload, day):
    metadata = payload.get("metadata", {})
    if metadata.get("status") != "200" or metadata.get("parameter") != {"date": day.isoformat(), "type": "2"}:
        raise SourceError("Invalid filing list status or date")
    entries = payload.get("results")
    count = metadata.get("resultset", {}).get("count")
    if not isinstance(entries, list) or type(count) is not int or len(entries) != count:
        raise SourceError("Incomplete filing list")
    for row in entries:
        if not isinstance(row, dict) or not DOC_ID.fullmatch(row.get("docID") or ""):
            raise SourceError("Invalid document identifier")
        statuses = (("legalStatus", "012"), ("withdrawalStatus", "012"), ("disclosureStatus", "0123"),
                    ("docInfoEditStatus", "012"), ("pdfFlag", "01"))
        if any(row.get(field) not in list(allowed) for field, allowed in statuses):
            raise SourceError("Unrecognized document status")
    return entries


def public_record(row, companies, start, end):
    if row["legalStatus"] not in ("1", "2") or row["pdfFlag"] != "1":
        return None
    targets = {value for value in (row.get("issuerEdinetCode"), row.get("subjectEdinetCode")) if value}
    if len(targets) > 1 or (not targets and row.get("fundCode")):
        return None
    company = companies.get(next(iter(targets)) if targets else row.get("edinetCode"))
    if not company or not row.get("docDescription") or not row.get("submitDateTime"):
        return None
    filed = datetime.strptime(row["submitDateTime"], "%Y-%m-%d %H:%M").replace(tzinfo=JST)
    if not start <= filed.date() <= end:
        return None
    name, code = company
    doc_id = row["docID"]
    record = {"id": doc_id, "source": "EDINET", "company": name, "code": code,
              "title": row["docDescription"], "date": filed.isoformat(), "url": PDF + doc_id + ".pdf"}
    # Index the submitter when it differs from the company being researched.
    # Parent document IDs also allow immediate withdrawal of dependent amendments.
    keywords = [row.get("filerName"), row.get("currentReportReason"), row.get("parentDocID")]
    keywords = list(dict.fromkeys(value for value in keywords if value and value != name))
    if keywords:
        record["keywords"] = keywords
    return record


def dates_between(start, end):
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]


def reconcile(client, previous, now):
    now = now.astimezone(JST)
    today = now.date()
    oldest_allowed = today - timedelta(days=RETENTION_DAYS - 1)
    start = today - timedelta(days=RECENT_DAYS - 1)
    end = today
    last_covered = None
    checked = {}
    records = {}
    file_dates = {}
    refresh_recent = True
    if previous is not None:
        last_covered = date.fromisoformat(previous["through"])
        previous_start = date.fromisoformat(previous["from"])
        if not previous_start <= last_covered <= today:
            raise SourceError("Invalid snapshot dates")
        start = max(previous_start, oldest_allowed)
        # After an outage, advance only across dates actually downloaded. If
        # recovery spans several polls, 'through' exposes the remaining lag.
        first_missing = max(last_covered + ONE_DAY, start)
        end = min(today, first_missing + timedelta(days=RECENT_DAYS - 1))
        prior_update = datetime.fromisoformat(previous["updatedAt"]).astimezone(JST)
        refresh_recent = last_covered != end or prior_update.hour < 3 <= now.hour
        records = {r["id"]: r for r in previous["records"]
                   if start.isoformat() <= r["date"][:10] <= end.isoformat()}
        file_dates = dict(previous.get("originalFileDates", {}))
        checked = {day: stamp for day, stamp in previous.get("checkedDays", {}).items()
                   if start.isoformat() <= day <= end.isoformat()}

    recent_start = max(start, end - timedelta(days=RECENT_DAYS - 1))
    days = set(dates_between(recent_start, end) if refresh_recent else [end])
    # Re-read the last partial day after a gap: filings may have arrived
    # after its final successful poll.
    if last_covered and start <= last_covered < end:
        days.add(last_covered)
    # At four polls a day, eight older dates per poll cover 335 history days
    # in around eleven days. Never poll an unchanged small archive every hour.
    older = dates_between(start, recent_start - ONE_DAY)
    cutoff = (today - timedelta(days=7)).isoformat()
    due = sorted((day for day in older if checked.get(day.isoformat(), "") <= cutoff),
                 key=lambda day: (checked.get(day.isoformat(), ""), day))
    days.update(due[:HISTORY_BATCH])
    companies = client.companies()
    withdrawn = set()
    operations = []
    hidden = set()

    def apply(row):
        key = row["docID"]
        record = public_record(row, companies, start, end)
        if record is None:
            records.pop(key, None)
        else:
            records[key] = record

    # Paper and offline submissions can first appear in a later daily list
    # than their stated submission date (EDINET specification, section 3-1).
    previous_origins = {key: file_dates.get(key, row["date"][:10]) for key, row in records.items()}
    original_days_read = set()
    originals = set()
    missed_operations = {}

    def read_day(day):
        file_day = day.isoformat()
        for row in client.filings(day):
            key = row["docID"]
            withdrawal = row["withdrawalStatus"]
            visibility = row["disclosureStatus"]
            if withdrawal == "1":
                if not DOC_ID.fullmatch(row.get("parentDocID") or ""):
                    raise SourceError("Missing withdrawal target")
                withdrawn.add(row["parentDocID"])
            elif withdrawal == "2":
                withdrawn.add(key)
                originals.add(key)
            elif visibility in ("1", "3") or row["docInfoEditStatus"] == "1":
                # Old event rows permanently retain historical metadata. Past
                # operations missed in an outage require the current original.
                if day >= today - ONE_DAY:
                    operations.append((day, row))
                elif last_covered is not None and day >= last_covered:
                    submitted = date.fromisoformat(previous_origins.get(key, row["submitDateTime"][:10]))
                    if start <= submitted <= end:
                        missed_operations[key] = submitted
            else:
                originals.add(key)
                if row.get("submitDateTime") and row["submitDateTime"][:10] != file_day:
                    file_dates[key] = file_day
                else:
                    file_dates.pop(key, None)
                if visibility == "2":
                    hidden.add(key)
                    records.pop(key, None)
                else:
                    apply(row)
        checked[file_day] = today.isoformat()
        original_days_read.add(file_day)

    for day in sorted(days):
        read_day(day)
    affected = {day for key, day in missed_operations.items() if key not in originals}
    for day in sorted(affected - days)[:HISTORY_BATCH]:
        read_day(day)
    # A complete, validated daily response replaces that day's membership.
    # A historic edit or hide notice alone does not establish original presence.
    for key, file_day in previous_origins.items():
        if file_day in original_days_read and key not in originals:
            records.pop(key, None)
    for key, day in missed_operations.items():
        if key not in originals:
            # Temporarily suppress unverified historic event data. A missing
            # check marks this original date as due on the next maintenance run.
            records.pop(key, None)
            checked.pop(day.isoformat(), None)

    # Recent status changes override potentially stale original filing rows.
    initially_public = set(records)
    for day, row in sorted(operations, key=lambda event: (event[0], event[1]["opeDateTime"], event[1]["seqNumber"])):
        key = row["docID"]
        if row["disclosureStatus"] == "1":
            records.pop(key, None)
            hidden.add(key)
        elif row["disclosureStatus"] == "3":
            hidden.discard(key)
            # Past operations retain data even after a document has expired.
            # Re-open from event data only for an explicit current-day release.
            if day == today or key in initially_public:
                apply(row)
        elif key not in hidden and key in records:
            apply(row)

    if withdrawn:
        # EDINET also withdraws all corrections descended from a withdrawn filing.
        children = {}
        for key, record in records.items():
            for keyword in record.get("keywords", []):
                if DOC_ID.fullmatch(keyword):
                    children.setdefault(keyword, []).append(key)
        pending = list(withdrawn)
        while pending:
            key = pending.pop()
            records.pop(key, None)
            pending.extend(children.pop(key, ()))
    ordered = sorted(records.values(), key=lambda r: (r["date"], r["id"]), reverse=True)
    unusual_dates = {key: day for key, day in file_dates.items() if key in records}
    return {"updatedAt": now.astimezone(JST).isoformat(timespec="seconds"), "from": start.isoformat(),
            "through": end.isoformat(), "records": ordered, "checkedDays": checked, "originalFileDates": unusual_dates}


def update(client, directory, now):
    path = Path(directory) / "index.json"
    previous = json.loads(path.read_text(encoding="utf8")) if path.exists() else None
    if previous is not None and (not isinstance(previous, dict) or not isinstance(previous.get("records"), list)):
        raise SourceError("Invalid previous snapshot")
    snapshot = reconcile(client, previous, now)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf8", delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(snapshot, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
            handle.close()
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)
    return len(snapshot["records"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    key = os.environ.get("EDINET_API_KEY", "").strip()
    if not key:
        print("EDINET_API_KEY is required.", file=sys.stderr)
        return 1
    try:
        count = update(Client(key), args.output_dir, datetime.now(JST))
    except Exception:
        # Network, parse and filesystem exceptions can contain request URLs or raw data.
        print("EDINET collection failed. The previous snapshot has been preserved.", file=sys.stderr)
        return 1
    print(f"Indexed {count} public EDINET filings.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
