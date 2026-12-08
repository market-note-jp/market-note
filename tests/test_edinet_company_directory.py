import importlib.util
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path


script = Path(__file__).resolve().parents[1] / "scripts/edinet-company-directory.py"
spec = importlib.util.spec_from_file_location("directory", script)
directory = importlib.util.module_from_spec(spec)
spec.loader.exec_module(directory)


def code_list(day="2026年12月08日現在", total=4):
    source = (
        f"ダウンロード実行日,{day},件数,{total}件\n"
        "ＥＤＩＮＥＴコード,提出者種別,上場区分,提出者名,証券コード,所在地\n"
        "E00003,個人（組合発行者を除く）,非上場,個人名,,住所\n"
        "E00004,外国政府等,,テスト政府,,住所\n"
        "E00001,内国法人・組合,上場,株式会社サンプル,123A0,住所\n"
        "E00002,外国法人・組合（有価証券報告書等の提出義務者以外）,,ファンド運営会社,,住所\n"
    )
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        archive.writestr("filers.csv", source.encode("cp932"))
    return data.getvalue()


class DirectoryTest(unittest.TestCase):
    def test_uses_official_date_and_includes_only_corporations_and_partnerships(self):
        result = directory.read_directory(code_list())
        self.assertEqual(result["asOf"], "2026-12-08")
        self.assertEqual((result["count"], result["listedCount"]), (2, 1))
        self.assertEqual(result["rows"], [
            ["E00001", "株式会社サンプル", "123A", "上場"], ["E00002", "ファンド運営会社", "", ""]
        ])

    def test_incomplete_and_older_download_leave_last_success_intact(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.zip"
            output = Path(tmp) / "latest" / "issuers.json"
            source.write_bytes(code_list())
            directory.update_directory(output, source)
            expected = output.read_bytes()
            for data in (code_list(total=200), code_list(day="2025年05月01日現在")):
                source.write_bytes(data)
                with self.assertRaises(ValueError):
                    directory.update_directory(output, source)
                self.assertEqual(output.read_bytes(), expected)
            self.assertEqual(len(json.loads(expected)["rows"]), 2)
