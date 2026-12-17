"""The game mode wizard's coverage list (website#377) checks itself against oss-server's setting
descriptions, its cfghelp list (crates/oss-server/src/modules/cfghelp/settings.tsv). That list is
GPL-2.0-or-later, so this repository never keeps a copy: the tests read it from an oss-server
checkout, the folder OSS_SERVER_DIR names, else ../oss-server beside this repository. CI checks out
oss-server's main there. Without one, the test that needs it skips, saying so; under CI it fails.
Run: python3 -m unittest discover -s tests -v"""
import os
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTINGS_TSV = "crates/oss-server/src/modules/cfghelp/settings.tsv"
SERVER = Path(os.environ.get("OSS_SERVER_DIR") or ROOT.parent / "oss-server")
FILE = SERVER / SETTINGS_TSV
CI = bool(os.environ.get("CI"))
MISSING = (f"no oss-server checkout with {SETTINGS_TSV} at {SERVER}: clone "
           "subspace-foundation/oss-server there, or set OSS_SERVER_DIR")


class OssServerSettings(unittest.TestCase):
    def test_no_copy_of_the_list_is_kept_here(self):
        # The maintainer's decision on website#438: the GPL list is read from oss-server, not copied.
        for gone in ("data/oss-server-settings.tsv", "data/COPYING"):
            self.assertFalse((ROOT / gone).exists(), gone)
        # (CI's oss-server checkout, _deps/, is not this repository's.)
        tracked = [p for p in ROOT.rglob("settings.tsv") if not {".git", "node_modules", "_deps"} & set(p.relative_to(ROOT).parts)]
        self.assertEqual(tracked, [])
        self.assertNotIn("oss_server_settings", (ROOT / "sources.toml").read_text(encoding="utf-8"))

    @unittest.skipUnless(FILE.is_file() or CI, MISSING)
    def test_the_list_is_read_from_an_oss_server_checkout(self):
        self.assertTrue(FILE.is_file(), MISSING)
        lines = FILE.read_text(encoding="utf-8").splitlines()
        self.assertGreater(len(lines), 400)
        for n, line in enumerate(lines, 1):
            self.assertEqual(len(line.split("\t")), 8, f"line {n}")
            self.assertTrue(re.match(r"^\S", line), f"line {n}")


if __name__ == "__main__":
    unittest.main()
