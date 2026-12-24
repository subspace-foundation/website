"""Hold the base in the catalogue: 0.1.0 signed and published, its files kept as they were signed;
0.2.1 (the Hold Base HUD 1.1.1 and its three layouts, website#167, and the module naming that HUD
as its own, website#188) signed too (website#196), its files kept in features/hold-base-0.2.1 as
they were signed; and 0.2.2 (website#368), whose README says "bundle", a candidate until the
maintainer signs it.

The real files are checked here as they are, with no network: the pins in sources.toml, the
feature's own files in features/, and the Hub's stills of each layout an owner may pick.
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
# The Hold Base HUD 1.1.1, with its layouts (oss-client#357).
HUD_1_1_REV = "f10305a84d35345d442ba9a036d98a5773a3fbcc"
# The hold-base module 0.2.1, which names its HUD pack (oss-server#264).
MODULE_0_2_REV = "455b96432a3b00dbee37131abaea68b80cb2c6b4"
# The hold-base module 0.2.2, changed only in its version (oss-server#551).
MODULE_0_2_2_REV = "ef1e4300bcbf37e5f1062c77abd37da08e6c7c8d"
LAYOUTS = ["classic", "minimal", "big-score"]


def entries(table):
    conf = tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))
    return [e for e in conf.get(table, []) if e["name"].startswith("Hold the base")]


def manifest(folder):
    return tomllib.loads((FEATURES / folder / "feature.toml").read_text("utf-8"))


class RealHoldBase(unittest.TestCase):
    def test_0_1_0_stays_published_as_it_was_signed(self):
        [e, _] = entries("features")
        build.check_feature_entry(e)
        self.assertEqual(e["folder"], "features/hold-base-0.1.0", "listed first, as the older version")
        self.assertEqual(e["module"]["rev"], "d143741c02b5b98a8e144abde4515a1fe77c2a03", "the signed bundle's own pins")
        self.assertEqual(e["pack"]["rev"], "1b606fdbadd662b2a5c50d76c579eddeda8b2a36")
        m = manifest("hold-base-0.1.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.hold-base", "0.1.0"))
        self.assertNotIn("pack_settings", m)
        self.assertTrue((FEATURES / "foundation.hold-base-0.1.0.feature.sig").is_file())

    def test_0_2_1_is_signed_with_the_hud_layouts(self):
        [_, c] = entries("features")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Hold the base 0.2.1", "features/hold-base-0.2.1"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/hold-base", MODULE_0_2_REV))
        self.assertEqual((c["pack"]["repo"], c["pack"]["path"], c["pack"]["rev"]),
                         (OSS_CLIENT, "examples/hold-base-hud", HUD_1_1_REV))
        self.assertTrue((FEATURES / "foundation.hold-base-0.2.1.feature.sig").is_file())
        self.assertFalse((FEATURES / "foundation.hold-base-0.2.0.feature.sig").exists(), "0.2.0 was never signed")
        m, old = manifest("hold-base-0.2.1"), manifest("hold-base-0.1.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.hold-base", "0.2.1"))
        self.assertEqual(m["pack_settings"], {"layout": {"type": "choice", "from": "layouts"}})
        self.assertEqual(m["owner"]["settings"], {**old["owner"]["settings"], "layout": {}})
        self.assertEqual((m["requires"], m["uses"]), (old["requires"], old["uses"]))

    def test_0_2_2_is_a_candidate_whose_readme_says_bundle(self):
        [c] = entries("feature_candidates")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Hold the base 0.2.2", "features/hold-base"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/hold-base", MODULE_0_2_2_REV))
        self.assertEqual((c["pack"]["repo"], c["pack"]["path"], c["pack"]["rev"]),
                         (OSS_CLIENT, "examples/hold-base-hud", HUD_1_1_REV), "0.2.1's pack")
        self.assertFalse((FEATURES / "foundation.hold-base-0.2.2.feature.sig").exists(), "not signed yet")
        m, old = manifest("hold-base"), manifest("hold-base-0.2.1")
        self.assertEqual((m["id"], m["version"]), ("foundation.hold-base", "0.2.2"))
        self.assertEqual({k: v for k, v in m.items() if k != "version"},
                         {k: v for k, v in old.items() if k != "version"}, "only the version changes")
        readme = (FEATURES / "hold-base" / "README.md").read_text("utf-8")
        self.assertEqual(readme, (FEATURES / "hold-base-0.2.1" / "README.md").read_text("utf-8")
                         .replace("comes with the feature", "comes with the bundle"))
        self.assertNotRegex(readme, r"\bfeature\b")
        log = (FEATURES / "hold-base" / "CHANGELOG.md").read_text("utf-8")
        self.assertTrue(log.split("\n## ", 2)[1].startswith("0.2.2"))

    def test_each_layout_has_its_still(self):
        for fid in ("foundation.hold-base", "foundation.escort"):
            ids = LAYOUTS if fid.endswith("hold-base") else ["classic", "minimal", "big-progress"]
            for lid in ids:
                for name in (f"{lid}.jpg", f"{lid}-thumb.jpg"):
                    self.assertTrue((build.LAYOUT_SHOTS / fid / name).is_file(), f"{fid}/{name}")


if __name__ == "__main__":
    unittest.main()
