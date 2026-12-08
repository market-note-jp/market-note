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
    def test_scope_source_links_and_complete_initial_window(self):
        start = TODAY - timedelta(days=29)
        feed = Feed({
            start: [filing(1, start)],
            TODAY: [
                filing(2, issuerEdinetCode="E00002", edinetCode="E99999", filerName="提出者"),
                filing(3, subjectEdinetCode="E00002"), filing(4, fundCode="G00001"),
                filing(5, legalStatus="0"), filing(6, legalStatus="2"), filing(7, pdfFlag="0"),
                filing(8, edinetCode="E99999"), filing(9, subjectEdinetCode="E99999"),
                filing(10, issuerEdinetCode="E00002", subjectEdinetCode="E00001"),
                filing(11, day=start-timedelta(days=1)),
            ],
        })
        snapshot = edinet.reconcile(feed, None, NOW)
        self.assertEqual(feed.requests, [start + timedelta(days=i) for i in range(30)])
        rows = {r["id"]: r for r in snapshot["records"]}
        self.assertEqual(set(rows), {"S0000001", "S0000002", "S0000003", "S0000006"})
        self.assertEqual(rows["S0000002"], {
            "id": "S0000002", "source": "EDINET", "company": "会社B", "code": "123A",
            "title": "半期報告書", "date": f"{TODAY}T10:00:00+09:00",
            "url": edinet.PDF + "S0000002.pdf", "keywords": ["提出者"],
        })

    def test_intraday_corrections_withdrawal_hidden_and_release(self):
        feed = Feed({
            LAST_WEEK: [filing(n, LAST_WEEK) for n in (1, 4, 5, 6, 7)] +
                       [filing(2, LAST_WEEK, parentDocID="S0000001"),
                        filing(3, LAST_WEEK, parentDocID="S0000002")],
        })
        first = edinet.reconcile(feed, None, NOW)
        feed.requests.clear()
        feed.days[TODAY] = [
            filing(8, withdrawalStatus="1", parentDocID="S0000001"),
            event(4, "1", "10:01"), event(4, "0", "10:02", docInfoEditStatus="1"),
            event(5, "3", "10:05"), event(5, "1", "10:03"),
            event(6, "0", "10:06", docInfoEditStatus="1", docDescription="更新された書類名"),
            filing(7, LAST_WEEK, withdrawalStatus="2", pdfFlag="0"),
        ]
        revised = edinet.reconcile(feed, first, NOW + timedelta(minutes=5))
        self.assertEqual(feed.requests, [TODAY])
        self.assertEqual({r["id"]: r["title"] for r in revised["records"]},
                         {"S0000005": "半期報告書", "S0000006": "更新された書類名"})
        again = edinet.reconcile(feed, revised, NOW + timedelta(minutes=10))
        self.assertEqual(again["records"], revised["records"])

    def test_overnight_reconciles_expiration_and_does_not_replay_old_event(self):
        previous = edinet.reconcile(Feed({LAST_WEEK: [filing(1, LAST_WEEK)]}), None, NOW)
        tomorrow = TODAY + timedelta(days=1)
        feed = Feed({
            LAST_WEEK: [filing(1, LAST_WEEK, legalStatus="0"),
                        filing(2, LAST_WEEK, disclosureStatus="2"),
                        filing(3, LAST_WEEK, docInfoEditStatus="2", docDescription="修正後")],
            TODAY: [event(1, "3", "10:00"), event(3, "1", "10:00"), event(3, "3", "11:00", docDescription="修正後")],
        })
        revised = edinet.reconcile(feed, previous, NOW + timedelta(days=1))
        self.assertEqual(len(feed.requests), 30)
        self.assertEqual(feed.requests[-1], tomorrow)
        self.assertEqual([(r["id"], r["title"]) for r in revised["records"]], [("S0000003", "修正後")])

    def test_uses_jst_at_midnight_and_retains_first_month(self):
        first_day = TODAY - timedelta(days=29)
        feed = Feed({first_day: [filing(1, first_day)]})
        previous = edinet.reconcile(feed, None, NOW)
        instant = datetime(2026, 12, 8, 15, 1, tzinfo=timezone.utc)
        revised = edinet.reconcile(feed, previous, instant)
        self.assertEqual(revised["through"], "2026-12-09")
        self.assertEqual(revised["from"], first_day.isoformat())
        self.assertEqual(revised["records"], previous["records"])
        feed.requests.clear()
        edinet.reconcile(feed, revised, instant + timedelta(hours=5))
        self.assertEqual(len(feed.requests), 30)

    def test_rechecked_source_day_removes_missing_original_but_preserves_late_paper_filing(self):
        paper_list_day = TODAY - timedelta(days=2)
        feed = Feed({LAST_WEEK: [filing(1, LAST_WEEK)], paper_list_day: [filing(2, LAST_WEEK)]})
        first = edinet.reconcile(feed, None, NOW)
        self.assertEqual(first["originalFileDates"], {"S0000002": str(paper_list_day)})
        # An edit event with the same ID in the rechecked file is not an original.
        feed.days[LAST_WEEK] = [filing(1, LAST_WEEK, docInfoEditStatus="1", opeDateTime=f"{LAST_WEEK} 14:00")]
        revised = edinet.reconcile(feed, first, NOW + timedelta(days=1))
        self.assertEqual([r["id"] for r in revised["records"]], ["S0000002"])
        # The paper filing disappears from its list day, not its submission day.
        feed.days[paper_list_day] = []
        last = edinet.reconcile(feed, revised, NOW + timedelta(days=2))
        self.assertEqual(last["records"], [])
        self.assertEqual(last["originalFileDates"], {})

    def test_recovers_long_outage_in_bounded_contiguous_batches(self):
        earlier = NOW - timedelta(days=81)
        first_day = earlier.date() - timedelta(days=29)
        feed = Feed({first_day: [filing(1, first_day)]})
        snapshot = edinet.reconcile(feed, None, earlier)
        # A filing came in after the last poll before the outage.
        feed.days[earlier.date()] = [filing(2, earlier.date())]
        gap = earlier.date() + timedelta(days=44)
        feed.days[gap] = [filing(3, gap)]
        durations = []
        while snapshot["through"] != str(TODAY):
            last = snapshot["through"]
            feed.requests.clear()
            snapshot = edinet.reconcile(feed, snapshot, NOW)
            through = datetime.fromisoformat(snapshot["through"]).date()
            dates = edinet.dates_between(datetime.fromisoformat(last).date() + timedelta(days=1), through)
            self.assertTrue(set(dates).issubset(feed.requests))
            self.assertLessEqual(len(feed.requests), edinet.RECENT_DAYS + edinet.HISTORY_BATCH + 1)
            self.assertEqual(snapshot["from"], str(first_day))
            durations.append(len(dates))
        self.assertEqual(durations, [30, 30, 21])
        self.assertEqual({r["id"] for r in snapshot["records"]}, {"S0000001", "S0000002", "S0000003"})

    def test_one_year_limit_and_rotating_revalidation(self):
        floor = TODAY - timedelta(days=364)
        expired = floor - timedelta(days=1)
        prior = {"updatedAt": str(NOW - timedelta(days=1)), "from": str(expired),
                 "through": str(YESTERDAY), "records": [], "checkedDays": {}}
        dirs = Feed({}).companies()
        origin = floor + timedelta(days=12)
        prior["records"] = [edinet.public_record(filing(i, day), dirs, expired, TODAY)
                            for i, day in enumerate([expired, floor, origin], start=1)]
        feed = Feed({floor: [filing(2, floor)], origin: [filing(3, origin, legalStatus="0")]})
        first = edinet.reconcile(feed, prior, NOW)
        self.assertEqual(first["from"], str(floor))
        self.assertEqual({r["id"] for r in first["records"]}, {"S0000002", "S0000003"})
        self.assertEqual(len(feed.requests), 30 + edinet.HISTORY_BATCH)
        feed.requests.clear()
        second = edinet.reconcile(feed, first, NOW + timedelta(hours=3))
        self.assertEqual(len(feed.requests), 1 + edinet.HISTORY_BATCH)
        self.assertIn(origin, feed.requests)
        self.assertEqual({r["id"] for r in second["records"]}, {"S0000002"})
        self.assertTrue(all(str(floor) <= day <= str(TODAY) for day in second["checkedDays"]))

    def test_old_filings_reflect_missed_edits_and_same_day_withdrawals(self):
        start = TODAY - timedelta(days=110)
        old_date = TODAY - timedelta(days=95)
        last_poll = TODAY - timedelta(days=4)
        missed_time = TODAY - timedelta(days=2)
        feed = Feed({
            old_date: [filing(1, old_date, docDescription="修正済み本文"),
                       filing(2, old_date, legalStatus="0"), filing(3, old_date)],
            missed_time: [
                filing(1, old_date, docInfoEditStatus="1", opeDateTime=f"{missed_time} 09:00"),
                filing(2, old_date, disclosureStatus="3", opeDateTime=f"{missed_time} 10:00"),
            ],
            TODAY: [filing(4, withdrawalStatus="1", parentDocID="S0000003")],
        })
        prior = {"updatedAt": str(NOW - timedelta(days=4)), "from": str(start), "through": str(last_poll),
                 "records": [edinet.public_record(filing(i, old_date), feed.companies(), start, TODAY)
                             for i in [1, 2, 3]],
                 "checkedDays": {str(d): str(last_poll) for d in edinet.dates_between(start, last_poll)}}
        snapshot = edinet.reconcile(feed, prior, NOW)
        self.assertIn(old_date, feed.requests)
        self.assertEqual([(r["id"], r["title"]) for r in snapshot["records"]], [("S0000001", "修正済み本文")])

    def test_failed_full_refresh_preserves_existing_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            feed = Feed({TODAY: [filing(1)]})
            edinet.update(feed, directory, NOW)
            path = Path(directory) / "index.json"
            original = path.read_bytes()
            self.assertEqual(len(json.loads(original)["records"]), 1)
            feed.fail_on = YESTERDAY
            with self.assertRaises(edinet.SourceError):
                edinet.update(feed, directory, NOW + timedelta(days=1))
            self.assertEqual(path.read_bytes(), original)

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
        self.assertEqual(edinet.read_companies(directory(3)), {"E00001": ("会社Ａ", "123A")})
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
