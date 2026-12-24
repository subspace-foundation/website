"""Capture the flag in the catalogue: 0.1.0, 0.2.0 and 0.2.1 signed and published, each with its files
kept as they were signed; 0.2.2 (website#188), whose module names its HUD pack so the CTF HUD draws
in an arena that installs it (oss-server#264), signed too (website#196), its files kept in
features/ctf-0.2.2 as they were signed; and 0.2.3 (website#368), whose README says "bundle", a
candidate until the maintainer signs it.

The real files are checked here as they are, with no network: the pins in sources.toml and the
feature's own files in features/.
"""
import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build  # noqa: E402

FEATURES = build.ROOT / "features"
OSS_SERVER = "https://github.com/subspace-foundation/oss-server"
OSS_CLIENT = "https://github.com/subspace-foundation/oss-client"
# The ctf module 0.2.1 (oss-server#253), in the signed 0.2.1.
MODULE_0_2_1_REV = "d398bca16cd5e3c5e28868af4920a54588882b80"
# The ctf module 0.2.2, which names its HUD pack (oss-server#264).
MODULE_0_2_2_REV = "455b96432a3b00dbee37131abaea68b80cb2c6b4"
# The ctf module 0.2.3, changed only in its version (oss-server#551).
MODULE_0_2_3_REV = "ef1e4300bcbf37e5f1062c77abd37da08e6c7c8d"
# The CTF HUD 1.1.2 (oss-client#358), in 0.2.1, 0.2.2 and 0.2.3.
HUD_1_1_2_REV = "cb7890cc9a1e2d42ef6b84db3c6d3b0ad7c1fe73"


def entries(table):
    conf = tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))
    return [e for e in conf.get(table, []) if e["name"].startswith("Capture the flag")]


def manifest(folder):
    return tomllib.loads((FEATURES / folder / "feature.toml").read_text("utf-8"))


class RealCtf(unittest.TestCase):
    def test_the_signed_versions_stay_published_with_their_own_files(self):
        by_folder = {e["folder"]: e for e in entries("features")}
        self.assertEqual(sorted(by_folder), ["features/ctf-0.1.0", "features/ctf-0.2.0", "features/ctf-0.2.1",
                                             "features/ctf-0.2.2"])
        for folder, e in by_folder.items():
            build.check_feature_entry(e)
            m = manifest(folder.removeprefix("features/"))
            self.assertTrue((FEATURES / f"{m['id']}-{m['version']}.feature.sig").is_file(), folder)
        e = by_folder["features/ctf-0.2.1"]
        self.assertEqual((e["module"]["rev"], e["pack"]["rev"]), (MODULE_0_2_1_REV, HUD_1_1_2_REV),
                         "the signed bundle's own pins")
        self.assertEqual(manifest("ctf-0.2.1")["version"], "0.2.1")

    def test_0_2_2_is_signed_on_the_module_that_names_its_hud(self):
        [c] = [e for e in entries("features") if e["folder"] == "features/ctf-0.2.2"]
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Capture the flag 0.2.2", "features/ctf-0.2.2"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/ctf", MODULE_0_2_2_REV))
        self.assertEqual((c["pack"]["repo"], c["pack"]["path"], c["pack"]["rev"]),
                         (OSS_CLIENT, "examples/ctf-hud", HUD_1_1_2_REV), "0.2.1's pack")
        self.assertTrue((FEATURES / "foundation.ctf-0.2.2.feature.sig").is_file())
        m, old = manifest("ctf-0.2.2"), manifest("ctf-0.2.1")
        self.assertEqual((m["id"], m["version"]), ("foundation.ctf", "0.2.2"))
        self.assertEqual({k: v for k, v in m.items() if k != "version"},
                         {k: v for k, v in old.items() if k != "version"}, "only the version changes")

    def test_the_changelog_says_what_0_2_2_fixes(self):
        log = (FEATURES / "ctf-0.2.2" / "CHANGELOG.md").read_text("utf-8")
        self.assertTrue(log.split("\n## ", 2)[1].startswith("0.2.2"))
        self.assertIn('hud = "foundation.ctf-hud"', log)
        self.assertEqual((FEATURES / "ctf-0.2.1" / "README.md").read_bytes(),
                         (FEATURES / "ctf-0.2.2" / "README.md").read_bytes())

    def test_0_2_3_is_a_candidate_whose_readme_says_bundle(self):
        [c] = entries("feature_candidates")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Capture the flag 0.2.3", "features/ctf"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/ctf", MODULE_0_2_3_REV))
        self.assertEqual((c["pack"]["repo"], c["pack"]["path"], c["pack"]["rev"]),
                         (OSS_CLIENT, "examples/ctf-hud", HUD_1_1_2_REV), "0.2.2's pack")
        self.assertFalse((FEATURES / "foundation.ctf-0.2.3.feature.sig").exists(), "not signed yet")
        m, old = manifest("ctf"), manifest("ctf-0.2.2")
        self.assertEqual((m["id"], m["version"]), ("foundation.ctf", "0.2.3"))
        self.assertEqual({k: v for k, v in m.items() if k != "version"},
                         {k: v for k, v in old.items() if k != "version"}, "only the version changes")
        readme = (FEATURES / "ctf" / "README.md").read_text("utf-8")
        self.assertEqual(readme, (FEATURES / "ctf-0.2.2" / "README.md").read_text("utf-8")
                         .replace("comes with the feature", "comes with the bundle"))
        self.assertNotRegex(readme, r"\bfeature\b")
        log = (FEATURES / "ctf" / "CHANGELOG.md").read_text("utf-8")
        self.assertTrue(log.split("\n## ", 2)[1].startswith("0.2.3"))


if __name__ == "__main__":
    unittest.main()
