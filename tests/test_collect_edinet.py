import importlib.util
import io
import json
import sys
import tempfile
import unittest
import urllib.error
import zipfile
from contextlib import redirect_stderr
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

SPEC = importlib.util.spec_from_file_location(
    "collect_edinet", Path(__file__).resolve().parents[1] / "scripts" / "collect-edinet.py"
)
edinet = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(edinet)

NOW = datetime(2026, 12, 8, 13, tzinfo=edinet.JST)
TODAY = NOW.date()
YESTERDAY = TODAY - timedelta(days=1)
LAST_WEEK = TODAY - timedelta(days=7)


def filing(n, day=TODAY, **changes):
    row = {
        "docID": f"S{n:07d}", "seqNumber": n, "edinetCode": "E00001", "filerName": "会社A",
        "submitDateTime": f"{day.isoformat()} 10:00", "docDescription": "半期報告書",
        "withdrawalStatus": "0", "docInfoEditStatus": "0", "disclosureStatus": "0",
        "pdfFlag": "1", "legalStatus": "1",
    }
    row.update(changes)
    return row


def event(n, status, at, **updates):
    return filing(n, LAST_WEEK, disclosureStatus=status, opeDateTime=f"{TODAY} {at}", **updates)


class Feed:
    def __init__(self, days):
        self.days = days
        self.requests = []
        self.fail_on = None

    def filings(self, day):
        self.requests.append(day)
        if day == self.fail_on:
            raise edinet.SourceError("source unavailable")
        return self.days.get(day, [])

    def companies(self):
        return {"E00001": ("会社A", "1234"), "E00002": ("会社B", "123A")}


class CollectorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def poll(self, feed, now=NOW):
        edinet.update(feed, self.root, now)
        manifest = json.loads((self.root / "manifest.json").read_text())
        rows = {}
        for entry in manifest["months"]:
            data = json.loads(edinet.read_immutable(self.root, entry["path"], edinet.MONTH_PATH))
            self.assertEqual(data["month"], entry["month"])
            self.assertEqual(len(data["records"]), entry["count"])
            rows.update((r["id"], r) for r in data["records"])
        self.assertEqual(len(rows), manifest["total"])
        return manifest, rows

    def test_holdings_feed_keeps_corrections_and_missing_issuers_distinct(self):
        first = filing(1, docTypeCode="350", docDescription="大量保有報告書", issuerEdinetCode="E00002")
        correction = filing(2, docTypeCode="360", docDescription="訂正報告書（大量保有報告書・変更報告書）",
                            issuerEdinetCode="E99999", pdfFlag="0")
        other = filing(3, docTypeCode="350", docDescription="未知の様式", subjectEdinetCode="E00002")
        self.poll(Feed({TODAY: [first, correction, other, filing(4)], LAST_WEEK: [filing(5, LAST_WEEK)]}))
        snap = json.loads((self.root / "large-holdings.json").read_text())
        self.assertEqual((len(snap["days"]), snap["days"][0]), (7, str(TODAY)))
        self.assertNotIn(str(LAST_WEEK), snap["days"])
        docs = {r["id"]: r for r in snap["records"]}
        self.assertEqual(set(docs), {"S0000001", "S0000002", "S0000003"})
        self.assertEqual(docs["S0000001"]["issuer"], {"name": "会社B", "code": "123A"})
        self.assertEqual(docs["S0000001"]["kind"], "initial")
        self.assertEqual(docs["S0000002"]["kind"], "correction")
        self.assertFalse(docs["S0000002"]["pdf"])
        self.assertIsNone(docs["S0000002"]["issuer"])
        self.assertIsNone(docs["S0000003"]["issuer"])
        self.assertEqual(docs["S0000003"]["kind"], "other")

    def test_older_holdings_rows_never_identify_fallback_filers_as_the_issuer(self):
        row = {"id": "S0000001", "company": "会社A", "code": "1234", "filer": "会社A",
               "docTypeCode": "350", "title": "変更報告書", "date": str(TODAY)}
        docs = edinet.holdings_snapshot([row], {str(TODAY)}, NOW)["records"]
        self.assertIsNone(docs[0]["issuer"])
        self.assertEqual(docs[0]["kind"], "change")
        row.update(company="会社B", code="123A")
        docs = edinet.holdings_snapshot([row], {str(TODAY)}, NOW)["records"]
        self.assertEqual(docs[0]["issuer"], {"name": "会社B", "code": "123A"})

    def test_whole_edinet_scope_and_confirmed_pdf_links(self):
        start = TODAY - timedelta(days=29)
        feed = Feed({start: [filing(1, start)], TODAY: [
            filing(2, issuerEdinetCode="E00002", edinetCode="E99999", filerName="提出者"),
            filing(3, subjectEdinetCode="E00002"), filing(4, fundCode="G00001"),
            filing(5, legalStatus="0"), filing(6, legalStatus="2"), filing(7, pdfFlag="0"),
            filing(8, edinetCode=None, filerName="個人提出者"), filing(9, subjectEdinetCode="E99999"),
            filing(10, issuerEdinetCode="E00002", subjectEdinetCode="E00001"),
        ]})
        manifest, rows = self.poll(feed)
        self.assertEqual(feed.requests[0], TODAY)
        self.assertEqual(len(feed.requests), 30)
        self.assertEqual(set(rows), {f"S{i:07d}" for i in range(1,11) if i != 5})
        self.assertEqual((rows["S0000002"]["company"], rows["S0000002"]["code"]), ("会社B", "123A"))
        self.assertIn("提出者", rows["S0000002"]["keywords"])
        self.assertIn("E00002", rows["S0000002"]["keywords"])
        self.assertEqual(rows["S0000004"]["fundCode"], "G00001")
        self.assertNotIn("url", rows["S0000007"])
        self.assertEqual(rows["S0000008"]["company"], "個人提出者")
        self.assertEqual(rows["S0000008"]["code"], "")
        self.assertEqual(rows["S0000006"]["url"], edinet.PDF + "S0000006.pdf")
        self.assertEqual(manifest["ranges"], [{"from": str(start), "through": str(TODAY)}])
        self.assertEqual(manifest["checkedDays"], 30)
        self.assertEqual(len(json.loads((self.root / "index.json").read_text())["records"]), 8)

    def test_shards_backfill_10year_target_and_legacy_recent_only(self):
        old = TODAY - timedelta(days=48)
        recent = TODAY - timedelta(days=4)
        feed = Feed({old: [filing(1, old)], recent: [filing(2, recent)]})
        one, _ = self.poll(feed)
        feed.requests.clear()
        two, rows = self.poll(feed, NOW + timedelta(hours=3))
        self.assertEqual(one["checkedDays"], 30)
        self.assertEqual(two["checkedDays"], 60)
        self.assertEqual(len(set(feed.requests)), 31)
        self.assertEqual(two["targetFrom"], "2016-12-09")
        self.assertEqual(one["months"][0], next(m for m in two["months"] if m["month"] == "2026-12"))
        self.assertEqual(set(rows), {"S0000001", "S0000002"})
        self.assertEqual([r["id"] for r in json.loads((self.root / "index.json").read_text())["records"]], ["S0000002"])
        self.assertEqual(str(edinet.earliest_day(datetime(2024, 2, 29).date())), "2014-03-01")

    def test_intraday_corrections_withdrawal_hidden_and_release(self):
        feed = Feed({LAST_WEEK: [filing(n, LAST_WEEK) for n in [1,4,5,6,7]] + [
            filing(2, LAST_WEEK, parentDocID="S0000001"),
            filing(3, LAST_WEEK, parentDocID="S0000002")]})
        self.poll(feed)
        feed.days[TODAY] = [
            filing(8, withdrawalStatus="1", parentDocID="S0000001"),
            event(4, "1", "10:01"), event(4, "0", "10:02", docInfoEditStatus="1"),
            event(5, "3", "10:05"), event(5, "1", "10:03"),
            event(6, "0", "10:06", docInfoEditStatus="1", docDescription="更新された書類名"),
            filing(7, LAST_WEEK, withdrawalStatus="2", pdfFlag="0"),
        ]
        _, rows = self.poll(feed, NOW + timedelta(minutes=5))
        self.assertEqual({k: v["title"] for k,v in rows.items()}, {"S0000005":"半期報告書", "S0000006":"更新された書類名"})
        self.assertEqual(rows, self.poll(feed, NOW + timedelta(minutes=10))[1])

    def test_migration_preserves_older_hits_without_claiming_new_universe(self):
        origin = TODAY - timedelta(days=90)
        row = {"id":"S0000010", "source":"EDINET","date": str(origin) + "T10:00:00+09:00",
               "company":"従来分", "code":"1234", "title":"有価証券報告書", "url": edinet.PDF+"S0000010.pdf"}
        (self.root / "index.json").write_text(json.dumps({"records":[row],"checkedDays":{str(origin):str(origin)}}))
        feed = Feed({})
        manifest, rows = self.poll(feed)
        self.assertIn(row["id"], rows)
        self.assertEqual(manifest["legacyPartialDays"],1)
        self.assertEqual(manifest["checkedDays"],30)
        for offset in range(1,4):
            manifest, rows = self.poll(feed, NOW+timedelta(minutes=offset))
        self.assertNotIn(row["id"],rows)
        self.assertEqual(manifest["legacyPartialDays"],0)

    def test_offline_day_keeps_latest_published_and_unchecked_gap_retries(self):
        broken = TODAY - timedelta(days=10)
        feed = Feed({TODAY:[filing(1)], broken:[filing(2,broken)]})
        feed.fail_on = broken
        one, rows = self.poll(feed)
        self.assertEqual(one["checkedDays"],29)
        self.assertEqual(one["pendingRetryDays"],1)
        self.assertEqual(len(one["ranges"]),2)
        self.assertEqual(set(rows),{"S0000001"})
        feed.requests.clear()
        two,_ = self.poll(feed, NOW+timedelta(hours=3))
        self.assertNotIn(broken, feed.requests)
        self.assertEqual(two["checkedDays"],59)
        feed.fail_on = None
        three,rows = self.poll(feed,NOW+timedelta(days=1))
        self.assertEqual(three["pendingRetryDays"],0)
        self.assertIn("S0000002",rows)
        self.assertEqual(len(three["ranges"]),1)

    def test_recovers_long_outage_but_never_holds_back_current_date(self):
        earlier = NOW - timedelta(days=83)
        start = earlier.date()
        self.poll(Feed({}),earlier)
        feed = Feed({start:[filing(1,start)], TODAY:[filing(2)]})
        manifest,rows = self.poll(feed)
        self.assertEqual(feed.requests[0],TODAY)
        self.assertEqual(manifest["through"],str(TODAY))
        self.assertEqual(len(manifest["ranges"]),2)
        self.assertLessEqual(len(feed.requests),edinet.BACKFILL_DAYS+edinet.HISTORY_BATCH+3)
        self.assertEqual(set(rows),{"S0000001","S0000002"})

    def test_rechecked_source_day_removes_missing_original_and_paper_outside_original_date(self):
        paper_day = TODAY-timedelta(days=1)
        feed = Feed({TODAY: [filing(1)], paper_day:[filing(2,LAST_WEEK)]})
        first, rows = self.poll(feed)
        self.assertEqual(rows["S0000002"]["fileDate"],str(paper_day))
        feed.days[TODAY] = [event(1,"0","12:00",docInfoEditStatus="1")]
        feed.days[paper_day] = []
        _,rows = self.poll(feed,NOW+timedelta(days=8))
        self.assertNotIn("S0000001",rows)
        # Eventually the paper listing day, not its nominal submission date, is checked.
        for i in range(1,6):
            _,rows=self.poll(feed, NOW+timedelta(days=8,hours=i))
        self.assertNotIn("S0000002",rows)

    def test_expiry_and_older_events_do_not_reintroduce_hidden_documents(self):
        feed=Feed({LAST_WEEK:[filing(1,LAST_WEEK),filing(2,LAST_WEEK)]})
        self.poll(feed)
        feed.days[LAST_WEEK]=[filing(1,LAST_WEEK,submitDateTime=None,legalStatus="0",filerName=None,pdfFlag="0"),
                              filing(2,LAST_WEEK,disclosureStatus="2")]
        feed.days[TODAY]=[event(1,"3","09:00"),event(2,"3","09:00")]
        # These historic operation rows retain old metadata, even after expiry or re-hiding.
        for i in range(6):
            _,rows=self.poll(feed,NOW+timedelta(days=9,hours=i))
        self.assertEqual(rows,{})

    def test_today_error_preserves_previous_public_snapshot(self):
        feed = Feed({TODAY: [filing(1)]})
        self.poll(feed)
        before={f.relative_to(self.root):f.read_bytes() for f in self.root.rglob("*.json")}
        feed.fail_on=TODAY
        with self.assertRaises(edinet.SourceError):
            self.poll(feed,NOW+timedelta(minutes=1))
        self.assertEqual(before,{f.relative_to(self.root):f.read_bytes() for f in self.root.rglob("*.json")})

    def test_dirty_month_only_and_previous_snapshot_for_inflight_clients(self):
        feed=Feed({TODAY:[filing(1)]})
        first,_=self.poll(feed)
        path=self.root/first["months"][0]["path"]
        feed.days[TODAY]=[filing(1,docDescription="修正後")]
        second,_=self.poll(feed,NOW+timedelta(hours=1))
        self.assertTrue(path.is_file())
        self.assertNotEqual(first["months"][0]["path"],second["months"][0]["path"])
        self.poll(feed,NOW+timedelta(hours=2))
        self.assertFalse(path.exists())

    def test_official_expired_and_empty_day_examples(self):
        # EDINET API specification 3-1-4 pp. 57–58: identifiers remain. All
        # categories/flags are "0", and every other descriptive value is null.
        original = filing(1)
        original["docID"] = "S1000001"
        self.poll(Feed({TODAY: [original]}))
        fields = ("edinetCode secCode JCN filerName fundCode ordinanceCode formCode docTypeCode "
                  "periodStart periodEnd submitDateTime docDescription issuerEdinetCode "
                  "subjectEdinetCode subsidiaryEdinetCode currentReportReason parentDocID opeDateTime")
        expired = dict.fromkeys(fields.split())
        flags = ("withdrawalStatus docInfoEditStatus disclosureStatus xbrlFlag pdfFlag attachDocFlag "
                 "englishDocFlag csvFlag legalStatus")
        expired.update(dict.fromkeys(flags.split(), "0"), docID="S1000001", seqNumber=1)
        metadata = {"parameter": {"date": str(TODAY), "type": "2"}, "resultset": {"count": 1},
                    "status": "200", "message": "OK"}
        result = edinet.validate_list({"metadata": metadata, "results": [expired]}, TODAY)
        manifest, rows = self.poll(Feed({TODAY: result}), NOW + timedelta(hours=1))
        self.assertEqual(manifest["total"], 0)
        self.assertEqual(rows, {})
        # Example C in 3-1-2 p. 54 has an explicit empty results list.
        metadata["resultset"]["count"] = 0
        self.assertEqual(edinet.validate_list({"metadata": metadata, "results": []}, TODAY), [])

    def test_withdrawal_cascades_across_months_even_after_restart(self):
        base_day = TODAY - timedelta(days=40)
        child_day = TODAY - timedelta(days=10)
        feed = Feed({base_day: [filing(1, base_day)],
                     child_day: [filing(2, child_day, parentDocID="S0000001")],
                     TODAY: [filing(3, parentDocID="S0000002")]})
        self.poll(feed)
        manifest, rows = self.poll(feed, NOW + timedelta(hours=1))
        self.assertEqual(manifest["total"], 3)
        self.assertGreaterEqual(len(manifest["months"]), 2)
        feed.days[TODAY].append(filing(4, withdrawalStatus="1", parentDocID="S0000001"))
        _, rows = self.poll(feed, NOW + timedelta(hours=2))
        self.assertEqual(rows, {})

    def test_ten_year_boundary_keeps_late_paper_filings_and_expires_old_file_dates(self):
        floor = edinet.earliest_day(TODAY)
        older = floor - timedelta(days=70)
        archive = edinet.Archive(self.root)
        companies = Feed({}).companies()
        for key, file_day in [(1, older), (2, floor)]:
            record = edinet.public_record(filing(key, older), companies, file_day, older, TODAY)
            archive.put(record)
        archive.checked = {str(older): str(older), str(floor): str(floor), str(TODAY): str(TODAY)}
        archive.trim(floor)
        manifest = archive.save(NOW, floor)
        self.assertEqual(manifest["checkedDays"], 2)
        self.assertEqual(manifest["total"], 1)
        _, rows = self.poll(Feed({floor: [filing(2, older)]}), NOW + timedelta(hours=1))
        self.assertIn("S0000002", rows)

    def test_official_application_errors_do_not_log_arbitrary_messages(self):
        secret = "private-key-never-log"
        for payload, expected in [
            ({"metadata": {"status": "404", "message": secret}}, 404),
            ({"StatusCode": 401, "message": secret}, 401),
            ({"statusCode": 429, "message": secret}, 429),
            ({"metadata": {"status": 500, "message": secret}}, 500),
        ]:
            with self.subTest(status=expected):
                client = edinet.Client(secret)
                client.opener = MagicMock()
                client.opener.open.side_effect = lambda *a, **k: io.BytesIO(json.dumps(payload).encode())
                with patch.object(edinet.time, "sleep"), self.assertRaises(edinet.SourceError) as err:
                    client.filings(TODAY)
                self.assertEqual(err.exception.status, expected)
                self.assertIn("API error", err.exception.safe_summary())
                self.assertIn(str(TODAY), err.exception.safe_summary())
                self.assertNotIn(secret, err.exception.safe_summary())
                self.assertEqual(client.opener.open.call_count, 3 if expected in (429, 500) else 1)

        client = edinet.Client(secret)
        client.opener = MagicMock()
        client.opener.open.side_effect = urllib.error.HTTPError(
            edinet.API + "?Subscription-Key=" + secret, 403, secret, None, io.BytesIO(secret.encode()))
        with self.assertRaises(edinet.SourceError) as err:
            client.filings(TODAY)
        self.assertEqual(err.exception.safe_summary(), f"filing-list, HTTP error, date={TODAY}, status=403")
        self.assertNotIn(secret, edinet.SourceError(secret, status=secret, field=secret).safe_summary())

    def test_metadata_shape_and_field_failure_without_echoing_server_data(self):
        secret = "private-key-never-log"
        fields = {"status": 200, "parameter": {"date": str(TODAY), "type": 2, "Subscription-Key": secret},
                  "resultset": {"count": 1}}
        rows = edinet.validate_list({"metadata": fields, "results": [filing(1, pdfFlag=1)]}, TODAY)
        self.assertEqual(rows[0]["pdfFlag"], "1")
        with self.assertRaises(edinet.SourceError) as err:
            edinet.validate_list({"metadata": fields, "results": [filing(1, pdfFlag=secret)]}, TODAY)
        self.assertIn("field=pdfFlag", err.exception.safe_summary())
        self.assertNotIn(secret, err.exception.safe_summary())

    def test_unavailable_current_file_keeps_history_and_recovers_same_day(self):
        midnight = NOW.replace(hour=0, minute=1)
        yesterday_doc = filing(1, YESTERDAY)
        feed = Feed({YESTERDAY: [yesterday_doc], TODAY: [filing(2)]})
        def at_midnight(day):
            if day == TODAY:
                raise edinet.SourceError("API error", status=404)
            return feed.days.get(day, [])
        sink = io.StringIO()
        with patch.object(feed, "filings", side_effect=at_midnight), redirect_stderr(sink):
            manifest, rows = self.poll(feed, midnight)
        self.assertEqual(manifest["through"], str(YESTERDAY))
        self.assertEqual(manifest["pendingRetryDays"], 1)
        self.assertEqual(manifest["checkedDays"], 29)
        self.assertEqual(set(rows), {"S0000001"})
        self.assertIn("status=404", sink.getvalue())
        manifest, rows = self.poll(feed, NOW)
        self.assertEqual(manifest["through"], str(TODAY))
        self.assertEqual(manifest["pendingRetryDays"], 0)
        self.assertEqual(set(rows), {"S0000001", "S0000002"})

    def test_system_authentication_and_empty_failure_do_not_publish(self):
        for status in [401, 403, 429, 500, 404]:
            feed = Feed({})
            with self.subTest(status=status), patch.object(
                    feed, "filings", side_effect=edinet.SourceError("API error", status=status)) as calls, \
                    self.assertRaises(edinet.SourceError), redirect_stderr(io.StringIO()):
                self.poll(feed)
            self.assertEqual(calls.call_count, 3 if status == 404 else 1)
            self.assertFalse((self.root / "manifest.json").exists())

    def test_directory_failure_reports_endpoint_and_not_response_body(self):
        client = edinet.Client("private-key-never-log")
        with patch.object(client, "read", return_value=b"bad ZIP, including private-key-never-log"), \
             self.assertRaises(edinet.SourceError) as err:
            client.companies()
        self.assertEqual(err.exception.safe_summary(), "issuer-directory, Invalid directory ZIP")

    def test_validates_list_count_parameters_status_and_flags(self):
        fields = {"parameter": {"date": TODAY.isoformat(), "type": "2"}, "status": "200", "resultset": {"count": 0}}
        self.assertEqual(edinet.validate_list({"metadata": fields, "results": []}, TODAY), [])
        for payload in [
            {"statusCode": 401}, {"metadata": fields}, {"metadata": fields, "results": [filing(1)]},
            {"metadata": dict(fields, status="500"), "results": []},
            {"metadata": dict(fields, resultset={"count": 1}), "results": [filing(1, pdfFlag=None)]},
            {"metadata": dict(fields, parameter={"date": str(YESTERDAY), "type": "2"}), "results": []},
        ]:
            with self.subTest(payload=payload), self.assertRaises(edinet.SourceError):
                edinet.validate_list(payload, TODAY)

    def test_official_code_directory_and_unlisted_company(self):
        def directory(count):
            data = io.BytesIO()
            with zipfile.ZipFile(data, "w") as bundle:
                bundle.writestr("EdinetcodeDlInfo.csv", (
                    f"ダウンロード実行日,2026年12月8日現在,件数,{count}件\n"
                    "ＥＤＩＮＥＴコード,上場区分,提出者名,証券コード\n"
                    "E00001,上場,会社Ａ,123A0\nE00002,非上場,会社Ｂ,12340\nE00003,上場,準備中,\n"
                ).encode("cp932"))
            return data.getvalue()
        self.assertEqual(edinet.read_companies(directory(3)), {"E00001": ("会社Ａ", "123A"),
                         "E00002": ("会社Ｂ", "1234"), "E00003": ("準備中", "")})
        with self.assertRaises(edinet.SourceError):
            edinet.read_companies(directory(4))

    def test_throttling_bounded_retries_and_secret_safe_error(self):
        clock = [0.]
        def sleep(seconds):
            clock[0] += seconds
        times = []
        def fake_open(*args, **kwargs):
            times.append(clock[0])
            if len(times) != 2:
                raise urllib.error.URLError("secret-in-error")
            return io.BytesIO(b"ok")
        client = edinet.Client("test")
        client.opener = MagicMock()
        client.opener.open.side_effect = fake_open
        with patch.object(edinet.time, "monotonic", side_effect=lambda: clock[0]), patch.object(edinet.time, "sleep", side_effect=sleep):
            self.assertEqual(client.read(edinet.CODES), b"ok")
            with self.assertRaises(edinet.SourceError):
                client.read(edinet.CODES)
        self.assertEqual(len(times), 5)
        self.assertTrue(all(b - a >= 1 for a, b in zip(times, times[1:])))
        output = io.StringIO()
        with patch.dict(edinet.os.environ, {"EDINET_API_KEY": "secret-in-error"}), \
             patch.object(sys, "argv", ["collect-edinet", "--output-dir", "unused"]), \
             patch.object(edinet, "update", side_effect=ValueError("secret-in-error")), redirect_stderr(output):
            self.assertEqual(edinet.main(), 1)
        self.assertNotIn("secret-in-error", output.getvalue())


if __name__ == "__main__":
    unittest.main()
