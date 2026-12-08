"""Publish the corporate portion of the FSA's public EDINET code list."""

import argparse
import csv
import io
import json
import os
import re
import sys
import tempfile
import unicodedata
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path


SOURCE = "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/codelist/Edinetcode.zip"
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "public" / "edinet" / "issuers.json"
MAX_BYTES = 32 * 1024 * 1024


def read_directory(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = [f for f in archive.infolist() if f.filename.lower().endswith(".csv")]
        if len(files) != 1 or files[0].file_size > MAX_BYTES:
            raise ValueError("Unexpected EDINET ZIP contents")
        with archive.open(files[0]) as stream, io.TextIOWrapper(stream, encoding="cp932", newline="") as text:
            reader = csv.reader(text)
            summary = next(reader)
            if len(summary) < 4 or not re.fullmatch(r"[0-9]+件", summary[3]):
                raise ValueError("Missing EDINET directory record count")
            source_date = datetime.strptime(summary[1], "%Y年%m月%d日現在").date().isoformat()
            header = [unicodedata.normalize("NFKC", v) for v in next(reader)]
            indexes = [header.index(key) for key in ("提出者種別", "EDINETコード", "提出者名", "証券コード", "上場区分")]
            seen, rows = set(), []
            total = 0
            for row in reader:
                if not row:
                    continue
                total += 1
                kind, code, name, ticker, status = (row[i].strip() for i in indexes)
                if not kind.startswith(("内国法人・組合", "外国法人・組合")):
                    continue
                if not re.fullmatch(r"E[0-9]{5}", code) or code in seen or not name:
                    raise ValueError("Invalid EDINET corporate filer")
                if ticker and not re.fullmatch(r"[A-Z0-9]{4,5}", ticker):
                    raise ValueError("Invalid security code")
                if status not in ("", "上場", "非上場"):
                    raise ValueError("Unknown listing status")
                if len(ticker) == 5 and ticker.endswith("0"):
                    ticker = ticker[:4]
                seen.add(code)
                rows.append([code, name, ticker, status])
    if not rows or total != int(summary[3][:-1]):
        raise ValueError("Incomplete EDINET directory")
    rows.sort(key=lambda row: (row[3] != "上場", not row[2], row[2], row[0]))
    return {"asOf": source_date, "source": SOURCE,
            "columns": ["edinetCode", "name", "securityCode", "listingStatus"],
            "count": len(rows), "listedCount": sum(row[3] == "上場" for row in rows), "rows": rows}


def update_directory(output, local_zip=None):
    if local_zip:
        data = local_zip.read_bytes()
    else:
        request = urllib.request.Request(SOURCE, headers={"User-Agent": "MarketNote-EDINET/1.0"})
        with urllib.request.urlopen(request, timeout=40) as response:
            data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("EDINET download is too large")
    directory = read_directory(data)
    if output.exists():
        current = json.loads(output.read_text(encoding="utf-8"))
        if current["asOf"] > directory["asOf"]:
            raise ValueError("EDINET source is older than the published directory")
    output.parent.mkdir(parents=True, exist_ok=True)
    # One row per line keeps directory updates reviewable in version control.
    rows = directory.pop("rows")
    header = json.dumps(directory, ensure_ascii=False, separators=(",", ":"))[:-1]
    with tempfile.NamedTemporaryFile("w", dir=output.parent, encoding="utf-8", delete=False) as temporary:
        name = temporary.name
        try:
            temporary.write(header + ',"rows":[\n')
            temporary.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows))
            temporary.write("\n]}\n")
            temporary.flush()
            os.fsync(temporary.fileno())
        except BaseException:
            Path(name).unlink(missing_ok=True)
            raise
    try:
        os.replace(name, output)
    finally:
        Path(name).unlink(missing_ok=True)
    return directory


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", type=Path, help="Use an already downloaded official ZIP file")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    try:
        result = update_directory(args.output, args.zip)
    except (OSError, csv.Error, ValueError, IndexError, StopIteration, zipfile.BadZipFile) as error:
        sys.exit(f"EDINET directory update failed: {error}")
    print(f"{result['asOf']}  {result['count']} corporate filers, {result['listedCount']} marked listed")
