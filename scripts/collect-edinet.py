"""Collect public EDINET filing metadata, prioritizing new filings and progressively covering ten years.

Monthly shards contain records sorted by submission date. Immutable files are written before the
manifest and published in one data-branch commit. Never download or store filing documents or keys.
"""

import argparse
import csv
import hashlib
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
BACKFILL_DAYS = 30
RETENTION_YEARS = 10
HISTORY_BATCH = 8
ONE_DAY = timedelta(days=1)


# Only fixed codes, validated HTTP/API status values, and locally chosen dates
# may go into logs. Server messages, exception text, URLs, and bodies may contain keys.
SAFE_REASONS = {
    "HTTP error", "API error", "Network unavailable", "Source response exceeded the size limit",
    "Invalid response JSON", "Missing metadata", "Invalid status field", "Unexpected response date",
    "Unexpected response type", "Incomplete filing list", "Invalid document identifier",
    "Invalid document status", "Invalid filing submission date", "Invalid filing data",
    "Unexpected company directory", "Unrecognized company directory count", "Invalid issuer directory entry",
    "Incomplete company directory", "Invalid directory ZIP", "Invalid directory CSV",
    "Invalid archive path", "Archive checksum mismatch", "Unsupported EDINET archive", "Invalid legacy index",
    "Invalid archive month", "Invalid monthly shard", "Snapshot date precedes previous poll",
    "Missing withdrawal target", "No daily list was verified", "Source unavailable",
}
FLAG_VALUES = {"legalStatus": "012", "withdrawalStatus": "012", "disclosureStatus": "0123",
               "docInfoEditStatus": "012", "pdfFlag": "01"}


def numeric_status(value):
    if type(value) in (int, str) and re.fullmatch(r"[1-5][0-9]{2}", str(value)):
        return int(value)
    return None


class SourceError(Exception):
    def __init__(self, reason, *, status=None, field=None):
        super().__init__(reason if reason in SAFE_REASONS else "Source unavailable")
        self.status = numeric_status(status)
        self.field = field if field in FLAG_VALUES else None
        self.source = "archive"
        self.day = None

    def at(self, source, day=None):
        self.source = source if source in ("filing-list", "issuer-directory") else "archive"
        self.day = day if type(day) is date else None
        return self

    def safe_summary(self):
        items = [self.source, str(self)]
        if self.day:
            items.append("date=" + self.day.isoformat())
        if self.status is not None:
            items.append("status=" + str(self.status))
        if self.field:
            items.append("field=" + self.field)
        return ", ".join(items)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    # The API key is passed in a query parameter. Never follow redirects.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self, key):
        self.key = key
        self.opener = urllib.request.build_opener(NoRedirect)
        self.previous_request = None

    def read(self, url, day=None):
        failure = SourceError("Network unavailable")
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
                if day is None:
                    return body
                try:
                    payload = json.loads(body)
                except (UnicodeError, ValueError):
                    raise SourceError("Invalid response JSON") from None
                return validate_list(payload, day)
            except urllib.error.HTTPError as error:
                failure = SourceError("HTTP error", status=error.code)
                error.close()
            except SourceError as error:
                failure = error
            except (OSError, EOFError):
                failure = SourceError("Network unavailable")
            if failure.status != 429 and not (failure.status and failure.status >= 500) and str(failure) != "Network unavailable":
                break
            if attempt < 2:
                time.sleep(2 ** attempt)
        raise failure from None

    def companies(self):
        try:
            return read_companies(self.read(CODES))
        except SourceError as error:
            raise error.at("issuer-directory") from None
        except zipfile.BadZipFile:
            raise SourceError("Invalid directory ZIP").at("issuer-directory") from None
        except (IndexError, StopIteration, UnicodeError, ValueError, csv.Error):
            raise SourceError("Invalid directory CSV").at("issuer-directory") from None

    def filings(self, day):
        params = {"date": day.isoformat(), "type": "2", "Subscription-Key": self.key}
        try:
            return self.read(API + "?" + urllib.parse.urlencode(params), day)
        except SourceError as error:
            raise error.at("filing-list", day) from None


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
            columns = [header.index(name) for name in ("EDINETコード", "提出者名", "証券コード")]
            if len(summary) < 4 or not re.fullmatch(r"[0-9]+件", summary[3]):
                raise SourceError("Unrecognized company directory count")
            total = 0
            for row in rows:
                if not row:
                    continue
                total += 1
                edinet, name, code = (row[i].strip() for i in columns)
                if not (re.fullmatch(r"E[0-9]{5}", edinet) and name):
                    raise SourceError("Invalid issuer directory entry")
                companies[edinet] = (name, display_code(code))
            if total != int(summary[3][:-1]) or not companies:
                raise SourceError("Incomplete company directory")
    return companies


def validate_list(payload, day):
    if not isinstance(payload, dict):
        raise SourceError("Missing metadata")
    # EDINET can return HTTP 200 for an application error. APIM sends its
    # status at the top level, whereas the EDINET app sends metadata.status.
    for name in ("StatusCode", "statusCode"):
        if name in payload:
            status = numeric_status(payload[name])
            if status is None:
                raise SourceError("Invalid status field")
            if status != 200:
                raise SourceError("API error", status=status)
    metadata = payload.get("metadata")
    if not isinstance(metadata, dict):
        raise SourceError("Missing metadata")
    status = numeric_status(metadata.get("status"))
    if status is None:
        raise SourceError("Invalid status field")
    if status != 200:
        raise SourceError("API error", status=status)
    params = metadata.get("parameter")
    if not isinstance(params, dict) or params.get("date") != day.isoformat():
        raise SourceError("Unexpected response date")
    if params.get("type") not in ("2", 2):
        raise SourceError("Unexpected response type")
    entries = payload.get("results")
    resultset = metadata.get("resultset")
    count = resultset.get("count") if isinstance(resultset, dict) else None
    if not isinstance(entries, list) or type(count) is not int or len(entries) != count:
        raise SourceError("Incomplete filing list")
    for row in entries:
        if not isinstance(row, dict) or not isinstance(row.get("docID"), str) or not DOC_ID.fullmatch(row["docID"]):
            raise SourceError("Invalid document identifier")
        for field, allowed in FLAG_VALUES.items():
            value = row.get(field)
            if type(value) not in (str, int) or str(value) not in tuple(allowed):
                raise SourceError("Invalid document status", field=field)
            row[field] = str(value)
    return entries


def display_code(value):
    code = value or ""
    if not re.fullmatch(r"[A-Z0-9]{4,5}", code):
        return ""
    return code[:4] if len(code) == 5 and code.endswith("0") else code


def public_record(row, companies, file_day, floor, today):
    if row["legalStatus"] not in ("1", "2"):
        return None
    doc_id = row["docID"]
    filer_code = row.get("edinetCode") or ""
    directory_name, directory_code = companies.get(filer_code, ("", ""))
    filer = row.get("filerName") or directory_name
    targets = list(dict.fromkeys(x for x in (row.get("issuerEdinetCode"), row.get("subjectEdinetCode")) if x))
    # When exactly one issuer/subject is known, a holding or takeover filing is
    # discoverable against that issuer as well as against the actual filer.
    target = companies.get(targets[0]) if len(targets) == 1 else None
    company, code = target or (filer or filer_code or "提出者名の提供なし", display_code(row.get("secCode")) or directory_code)
    if row.get("submitDateTime"):
        try:
            stamp = datetime.strptime(row["submitDateTime"], "%Y-%m-%d %H:%M").replace(tzinfo=JST)
        except (TypeError, ValueError):
            raise SourceError("Invalid filing submission date") from None
        filed = stamp.date()
        timestamp = stamp.isoformat()
    else:
        filed = file_day
        timestamp = file_day.isoformat()
    if not (floor <= file_day <= today and filed <= today):
        return None
    record = {"id": doc_id, "source": "EDINET", "company": company, "code": code,
              "title": row.get("docDescription") or "書類名の提供なし", "date": timestamp}
    if row.get("docTypeCode") in ("350", "360"):
        issuer = companies.get(row.get("issuerEdinetCode"))
        record["holdingIssuer"] = {"name": issuer[0], "code": issuer[1]} if issuer else {}
    if row["pdfFlag"] == "1":
        record["url"] = PDF + doc_id + ".pdf"
    fields = {"filer": filer, "edinetCode": filer_code, "docTypeCode": row.get("docTypeCode"),
              "fundCode": row.get("fundCode"), "parentId": row.get("parentDocID")}
    record.update((k, v) for k, v in fields.items() if v)
    if filed != file_day:
        record["fileDate"] = file_day.isoformat()
    words = [filer, filer_code, display_code(row.get("secCode")), row.get("fundCode"),
             row.get("parentDocID"), row.get("currentReportReason"), row.get("docTypeCode"),
             directory_name, directory_code]
    related_codes = targets + ([row["subsidiaryEdinetCode"]] if row.get("subsidiaryEdinetCode") else [])
    for target_code in related_codes:
        words.append(target_code)
        words.extend(companies.get(target_code, ()))
    keywords = list(dict.fromkeys(v for v in words if v and v not in (company, code)))
    if keywords:
        record["keywords"] = keywords
    return record


def holdings_snapshot(records, checked_days, now):
    """Project verified filing metadata into one lightweight seven-day public feed."""
    start = (now.date() - timedelta(days=6)).isoformat()
    days = sorted((d for d in checked_days if start <= d <= now.date().isoformat()), reverse=True)
    rows = []
    for record in records:
        doc_type = record.get("docTypeCode")
        if doc_type not in ("350", "360") or record["date"][:10] not in days:
            continue
        title = record["title"]
        if doc_type == "360":
            kind = "correction"
        elif title.startswith("大量保有報告書"):
            kind = "initial"
        elif title.startswith("変更報告書"):
            kind = "change"
        else:
            kind = "other"
        # Older snapshots use the filer's name in company when no issuer matched.
        # Positive evidence is required before labeling it as the issuer.
        filer = record.get("filer", "")
        issuer = record.get("holdingIssuer")
        if issuer is None and filer and record["company"] != filer:
            issuer = {"name": record["company"], "code": record["code"]}
        rows.append({"id": record["id"], "date": record["date"], "kind": kind, "title": title,
                     "filer": filer, "issuer": issuer or None, "pdf": bool(record.get("url"))})
    rows.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
    return {"version": 1, "updatedAt": now.isoformat(timespec="seconds"), "days": days, "records": rows}


def earliest_day(today):
    try:
        anniversary = today.replace(year=today.year - RETENTION_YEARS)
    except ValueError:  # leap day in the current year
        anniversary = today.replace(year=today.year - RETENTION_YEARS, day=28)
    return anniversary + ONE_DAY


def encode(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n").encode("utf8")


def atomic_write(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        name = Path(handle.name)
        try:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
            handle.close()
            os.replace(name, path)
        finally:
            name.unlink(missing_ok=True)


def read_immutable(directory, relative, pattern):
    if not isinstance(relative, str) or not re.fullmatch(pattern, relative):
        raise SourceError("Invalid archive path")
    body = (directory / relative).read_bytes()
    digest = Path(relative).stem.split("-")[-1]
    if hashlib.sha256(body).hexdigest()[:16] != digest:
        raise SourceError("Archive checksum mismatch")
    return body


def immutable(directory, prefix, value):
    body = encode(value)
    relative = prefix + hashlib.sha256(body).hexdigest()[:16] + ".json"
    path = directory / relative
    if not path.exists():
        atomic_write(path, body)
    return relative


MONTH_PATH = r"months/\d{4}-\d{2}-[0-9a-f]{16}\.json"
STATE_PATH = r"state/[0-9a-f]{16}\.json"


class Archive:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.months = {}
        self.loaded = {}
        self.dirty = set()
        self.checked = {}
        self.failed = {}
        self.late = {}
        self.legacy_days = set()
        self.last_poll = None
        self.previous_files = set()
        self.older_files = []
        manifest_path = self.directory / "manifest.json"
        legacy_path = self.directory / "index.json"
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_bytes())
            if manifest["version"] != 2:
                raise SourceError("Unsupported EDINET archive")
            self.months = {item["month"]: item for item in manifest["months"]}
            state = json.loads(read_immutable(self.directory, manifest["statePath"], STATE_PATH))
            self.checked = state["checked"]
            self.late = state["late"]
            self.failed = state.get("failed", {})
            self.legacy_days = set(state.get("legacy", []))
            self.last_poll = datetime.fromisoformat(manifest["updatedAt"]).astimezone(JST)
            self.previous_files = {i["path"] for i in self.months.values()} | {manifest["statePath"]}
            self.older_files = state.get("retainOneGeneration", [])
        elif legacy_path.exists():
            previous = json.loads(legacy_path.read_bytes())
            if not isinstance(previous.get("records"), list):
                raise SourceError("Invalid legacy index")
            for record in previous["records"]:
                origin = previous.get("originalFileDates", {}).get(record["id"], record["date"][:10])
                if record["date"][:10] != origin:
                    record["fileDate"] = origin
                self.put(record)
                self.legacy_days.add(origin)
            # Version 1 filtered out unlisted filers and non-PDF filings. Its
            # checked days cannot count toward full EDINET coverage.

    def month(self, key):
        if not re.fullmatch(r"[0-9]{4}-(?:0[1-9]|1[0-2])", key):
            raise SourceError("Invalid archive month")
        if key not in self.loaded:
            rows = []
            if key in self.months:
                info = self.months[key]
                value = json.loads(read_immutable(self.directory, info["path"], MONTH_PATH))
                if value["month"] != key or len(value["records"]) != info["count"]:
                    raise SourceError("Invalid monthly shard")
                rows = value["records"]
            self.loaded[key] = {r["id"]: r for r in rows}
        return self.loaded[key]

    def put(self, row):
        key = row["id"]
        month = row["date"][:7]
        records = self.month(month)
        if records.get(key) != row:
            records[key] = row
            self.dirty.add(month)
        if row.get("fileDate"):
            self.late[key] = [row["fileDate"], month]
        else:
            self.late.pop(key, None)

    def remove(self, month, key):
        if self.month(month).pop(key, None) is not None:
            self.dirty.add(month)
            self.late.pop(key, None)

    def original_members(self, day):
        origin = day.isoformat()
        months = {day.strftime("%Y-%m")} | {month for d, month in self.late.values() if d == origin}
        return {key: month for month in months for key, row in self.month(month).items()
                if row.get("fileDate", row["date"][:10]) == origin}

    def remove_tree(self, withdrawn):
        # Withdrawals identify the signed document but not its submission month.
        # Skip decoding untouched shards that contain none of the affected IDs.
        pending = set(withdrawn)
        while pending:
            children = set()
            match = re.compile(rb'"(?:' + b"|".join(s.encode("ascii") for s in sorted(pending)) + rb')"')
            for m in set(self.months) | set(self.loaded):
                if m not in self.loaded:
                    if not match.search(read_immutable(self.directory, self.months[m]["path"], MONTH_PATH)):
                        continue
                for key, record in list(self.month(m).items()):
                    # Old-format records put the parent ID in keywords.
                    parents = [record["parentId"]] if record.get("parentId") else record.get("keywords", [])
                    if key in pending or any(p in pending for p in parents):
                        if key not in pending:
                            children.add(key)
                        self.remove(m, key)
            pending = children

    def trim(self, floor):
        limit = floor.isoformat()
        retained_late_months = {m for day, m in self.late.values() if day >= limit}
        for key in set(self.months) | set(self.loaded):
            if key < limit[:7] and key not in retained_late_months:
                self.loaded[key] = {}
                self.dirty.add(key)
            elif key <= limit[:7]:
                for doc_id, row in list(self.month(key).items()):
                    if row.get("fileDate", row["date"][:10]) < limit:
                        self.remove(key, doc_id)
        self.late = {k: v for k, v in self.late.items() if v[0] >= limit}
        self.checked = {k: v for k, v in self.checked.items() if k >= limit}
        self.failed = {k: v for k, v in self.failed.items() if k >= limit}
        self.legacy_days = {k for k in self.legacy_days if k >= limit}

    def save(self, now, floor):
        for m in sorted(self.dirty):
            records = self.month(m)
            if not records:
                self.months.pop(m, None)
                continue
            values = sorted(records.values(), key=lambda r: (r["date"], r["id"]), reverse=True)
            path = immutable(self.directory, "months/" + m + "-", {"month": m, "records": values})
            self.months[m] = {"month": m, "count": len(values), "path": path}
        months = [self.months[m] for m in sorted(self.months, reverse=True)]
        current_files = {m["path"] for m in months}
        keep = sorted(self.previous_files - current_files)
        state = {"checked": self.checked, "late": self.late, "failed": self.failed,
                 "legacy": sorted(self.legacy_days), "retainOneGeneration": keep}
        state_path = immutable(self.directory, "state/", state)
        groups = []
        for day in sorted(self.checked):
            if groups and (date.fromisoformat(groups[-1]["through"]) + ONE_DAY).isoformat() == day:
                groups[-1]["through"] = day
            else:
                groups.append({"from": day, "through": day})
        stamp = now.isoformat(timespec="seconds")
        manifest = {"version": 2, "updatedAt": stamp, "from": groups[0]["from"], "through": groups[-1]["through"],
                    "targetFrom": floor.isoformat(), "checkedDays": len(self.checked), "ranges": groups,
                    "total": sum(m["count"] for m in months), "months": months, "statePath": state_path,
                    "pendingRetryDays": len(self.failed), "legacyPartialDays": len(self.legacy_days)}
        recent = (now.date() - timedelta(days=RECENT_DAYS - 1)).isoformat()
        all_recent = [r for m in months if m["month"] >= recent[:7] for r in self.month(m["month"]).values()
                      if r["date"][:10] >= recent]
        atomic_write(self.directory / "large-holdings.json", encode(holdings_snapshot(all_recent, self.checked, now)))
        recent_rows = [r for r in all_recent if r.get("url")]
        recent_rows.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
        legacy = {"updatedAt": stamp, "from": recent, "through": manifest["through"], "records": recent_rows}
        atomic_write(self.directory / "index.json", encode(legacy))
        atomic_write(self.directory / "manifest.json", encode(manifest))
        # Retain the previous generation for in-flight clients. Only remove files
        # with known collector paths that have aged out of both generations.
        for name in set(self.older_files) - set(keep) - current_files - {state_path}:
            if re.fullmatch(MONTH_PATH, name) or re.fullmatch(STATE_PATH, name):
                (self.directory / name).unlink(missing_ok=True)
        return manifest


def planned_days(archive, today, floor):
    previous = archive.last_poll.date() if archive.last_poll else None
    # Today's results are always fetched first. Re-open both ends of a gap to
    # catch after-hours filings and the following morning's finalization.
    live = [today]
    if previous and previous < today:
        live.extend(sorted({today - ONE_DAY, max(floor, previous)}, reverse=True))
    elif archive.last_poll and archive.last_poll.hour < 3:
        live.append(today - ONE_DAY)
    live = list(dict.fromkeys(d for d in live if d >= floor))
    missing = []
    day = today
    while day >= floor:
        if day.isoformat() not in archive.checked and day not in live:
            missing.append(day)
        day -= ONE_DAY
    # A persistently unavailable date is retried each day without holding up
    # the remaining years of history. Unsatisfied dates stay outside coverage.
    retry = [date.fromisoformat(k) for k, stamp in sorted(archive.failed.items(), key=lambda item: item[1])
             if stamp < today.isoformat() and date.fromisoformat(k) not in live]
    pending = [d for d in missing if d.isoformat() not in archive.failed]
    backfill = (retry[:2] + pending)[:BACKFILL_DAYS - (1 if not archive.checked else 0)]
    cutoff = (today - timedelta(days=7)).isoformat()
    checks = [date.fromisoformat(k) for k, stamp in sorted(archive.checked.items(), key=lambda item: (item[1], item[0]))
              if stamp <= cutoff and date.fromisoformat(k) not in live and k not in archive.failed]
    maintenance = HISTORY_BATCH if missing else BACKFILL_DAYS
    return live, backfill + checks[:maintenance]


def update(client, directory, now):
    now = now.astimezone(JST)
    today = now.date()
    floor = earliest_day(today)
    archive = Archive(directory)
    archive.trim(floor)
    if archive.last_poll and archive.last_poll.date() > today:
        raise SourceError("Snapshot date precedes previous poll")
    companies = client.companies()
    live, history = planned_days(archive, today, floor)
    responses = {}

    def fetch(day):
        try:
            responses[day] = client.filings(day)
            archive.failed.pop(day.isoformat(), None)
            return True
        except (SourceError, OSError, ValueError) as cause:
            failure = cause if isinstance(cause, SourceError) else SourceError("Source unavailable")
            failure.at("filing-list", day)
            # At JST midnight EDINET rebuilds past lists before creating today's
            # file. A 404 on that date says nothing about yesterday's availability.
            if (day == today and failure.status != 404) or failure.status in (401, 403, 429):
                raise failure from None
            print("EDINET deferred " + failure.safe_summary(), file=sys.stderr)
            archive.failed[day.isoformat()] = today.isoformat()
            return False

    for day in live:
        fetch(day)
    errors = 0
    for day in history:
        if not fetch(day):
            errors += 1
            if errors >= 2:
                break

    if not responses:
        raise SourceError("No daily list was verified").at("filing-list", today)

    withdrawn = set()
    recent_events = []
    missed_events = {}

    def process(day, rows):
        old = archive.original_members(day)
        observed = set()
        for row in rows:
            key = row["docID"]
            visibility = row["disclosureStatus"]
            if row["withdrawalStatus"] == "1":
                parent = row.get("parentDocID")
                if not DOC_ID.fullmatch(parent or ""):
                    raise SourceError("Missing withdrawal target")
                withdrawn.add(parent)
            elif row["withdrawalStatus"] == "2":
                withdrawn.add(key)
            elif visibility in ("1", "3") or row["docInfoEditStatus"] == "1":
                if day >= today - ONE_DAY:
                    recent_events.append((day, row))
                elif row.get("submitDateTime"):
                    origin = archive.late.get(key, [row["submitDateTime"][:10]])[0]
                    if (floor.isoformat() <= origin <= today.isoformat()
                            and archive.checked.get(origin, "") <= day.isoformat()):
                        missed_events[key] = (date.fromisoformat(origin), row["submitDateTime"][:7])
            else:
                record = public_record(row, companies, day, floor, today) if visibility != "2" else None
                if record:
                    if key in old and old[key] != record["date"][:7]:
                        archive.remove(old[key], key)
                    archive.put(record)
                    observed.add(key)
        # Original rows (including expiry, hidden and missing rows) replace the
        # original membership for this file date; operations alone do not.
        for key in old.keys() - observed:
            archive.remove(old[key], key)
        archive.checked[day.isoformat()] = today.isoformat()
        archive.legacy_days.discard(day.isoformat())

    def apply_day(day):
        try:
            process(day, responses[day])
        except SourceError as error:
            raise error.at("filing-list", day) from None
        except (KeyError, TypeError, ValueError, IndexError):
            raise SourceError("Invalid filing data").at("filing-list", day) from None

    for day in sorted(responses):
        apply_day(day)
    # Old operation rows are never sufficient to republish an older filing.
    # Re-fetch the original list if this event postdates the original's last
    # verification; a later rotation can recover overflow without stale rows.
    origins = {day for day, _ in missed_events.values()} - responses.keys()
    for day in sorted(origins)[:HISTORY_BATCH]:
        if fetch(day):
            apply_day(day)
    for key, (origin, m) in missed_events.items():
        if origin not in responses:
            archive.remove(m, key)
            archive.checked.pop(origin.isoformat(), None)

    def event_order(event):
        day, row = event
        return day, row.get("opeDateTime") or "", row.get("seqNumber") or 0

    for day, row in sorted(recent_events, key=event_order):
        if not row.get("submitDateTime"):
            continue
        key = row["docID"]
        m = row["submitDateTime"][:7]
        known = archive.month(m).get(key)
        visibility = row["disclosureStatus"]
        if visibility == "1":
            archive.remove(m, key)
        elif known or (visibility == "3" and day == today):
            origin = date.fromisoformat((known or {}).get("fileDate", row["submitDateTime"][:10]))
            record = public_record(row, companies, origin, floor, today)
            if record:
                archive.put(record)
            else:
                archive.remove(m, key)

    if withdrawn:
        archive.remove_tree(withdrawn)
    return archive.save(now, floor)["total"]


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
    except SourceError as error:
        print("EDINET collection failed: " + error.safe_summary(), file=sys.stderr)
        return 1
    except OSError:
        print("EDINET collection failed: local snapshot I/O.", file=sys.stderr)
        return 1
    except Exception:
        print("EDINET collection failed: unexpected internal or snapshot format error.", file=sys.stderr)
        return 1
    print(f"Indexed {count} public EDINET filings.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
