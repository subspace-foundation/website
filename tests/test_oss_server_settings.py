"""The game mode wizard's coverage list (website#377) reads oss-server's setting descriptions from a
pinned copy, data/oss-server-settings.tsv (sources.toml, [oss_server_settings]). The copy is never
edited by hand: its sha256 must be the pinned one, and CI compares it with oss-server at the pinned
revision. Run: python3 -m unittest discover -s tests -v"""
import hashlib
import re
import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class OssServerSettingsCopy(unittest.TestCase):
    def setUp(self):
        self.pin = tomllib.loads((ROOT / "sources.toml").read_text(encoding="utf-8"))["oss_server_settings"]

    def test_the_pin_names_a_commit_and_the_cfghelp_list(self):
        self.assertRegex(self.pin["rev"], r"^[0-9a-f]{40}$")
        self.assertEqual(self.pin["repo"], "https://github.com/subspace-foundation/oss-server")
        self.assertEqual(self.pin["path"], "crates/oss-server/src/modules/cfghelp/settings.tsv")

    def test_the_copy_is_the_pinned_file_unedited(self):
        data = (ROOT / self.pin["copy"]).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), self.pin["sha256"],
                         "copy the file from oss-server at the pinned rev and set sha256; never edit it")

    def test_the_gpl_text_is_beside_it(self):
        text = (ROOT / "data" / "COPYING").read_text(encoding="utf-8")
        self.assertIn("GNU GENERAL PUBLIC LICENSE", text)
        self.assertIn("Version 2, June 1991", text)

    def test_every_row_has_eight_tab_separated_fields(self):
        lines = (ROOT / self.pin["copy"]).read_text(encoding="utf-8").splitlines()
        self.assertTrue(lines)
        for n, line in enumerate(lines, 1):
            self.assertEqual(len(line.split("\t")), 8, f"line {n}")
            self.assertTrue(re.match(r"^\S", line), f"line {n}")


if __name__ == "__main__":
    unittest.main()
