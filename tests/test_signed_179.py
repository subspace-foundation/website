"""Four bundles the maintainer signed (website#179): Escort 0.3.0, Time Trial 1.0.0, Capture the flag
0.2.1 and Name Effects 1.2.0, a pack-only bundle. Each signature is in features/ and by a catalogue
key; the three with entries are [[features]] now, the older signed versions stay listed, and the newer
versions after them are signed too now (website#196). The build checks each signature against its bundle (CI builds with oss-pack).
"""

import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

FEATURES = build.ROOT / "features"
SIGNED = ["foundation.escort-0.3.0", "foundation.time-trial-1.0.0", "foundation.ctf-0.2.1",
          "foundation.name-fx-1.2.0"]


def conf():
    return tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))


class SignedFour(unittest.TestCase):
    def test_each_signature_is_by_a_catalogue_key(self):
        keys = conf()["feature_catalogue"]["keys"]
        for b in SIGNED:
            lines = (FEATURES / f"{b}.feature.sig").read_text("utf-8").splitlines()
            self.assertEqual(lines[0], "feature-bundle-signature 1", b)
            self.assertIn(lines[1].removeprefix("key "), keys, b)
            self.assertTrue(lines[2].startswith("sig "), b)

    def test_the_three_with_entries_are_features_and_only_newer_versions_are_candidates(self):
        c = conf()
        self.assertEqual([e["folder"] for e in c["feature_candidates"]],
                         ["features/voice-menu", "features/time-trial"])
        by_name = {e["name"]: e for e in c["features"]}
        for name, folder in (("Escort 0.3.0", "features/escort-0.3.0"), ("Capture the flag 0.2.1", "features/ctf-0.2.1"),
                             ("Time Trial", "features/time-trial-1.0.0")):
            build.check_feature_entry(by_name[name])
            self.assertEqual(by_name[name]["folder"], folder)
        for name, version in (("Escort 0.3.0", "0.3.0"), ("Capture the flag 0.2.1", "0.2.1"),
                              ("Time Trial", "1.0.0")):
            m = tomllib.loads((build.ROOT / by_name[name]["folder"] / "feature.toml").read_text("utf-8"))
            self.assertEqual(m["version"], version, name)

    def test_readme_candidates_keep_the_signed_pack_and_settings(self):
        c = conf()
        signed = {e["folder"]: e for e in c["features"]}
        for entry in c["feature_candidates"]:
            build.check_feature_entry(entry)
            folder = entry["folder"]
            old = signed[folder + "-1.0.0"]
            self.assertEqual(entry["pack"], old["pack"])
            before = build.ROOT / old["folder"]
            after = build.ROOT / folder
            m = tomllib.loads((before / "feature.toml").read_text("utf-8"))
            self.assertEqual(m["version"], "1.0.0")
            self.assertTrue((FEATURES / f"{m['id']}-1.0.0.feature.sig").is_file())
            self.assertEqual(tomllib.loads((after / "feature.toml").read_text("utf-8")),
                             dict(m, version="1.0.1"))
            readme = (before / "README.md").read_text("utf-8")
            self.assertEqual((after / "README.md").read_text("utf-8"), readme.replace("feature", "bundle"))

    def test_the_older_signed_versions_stay_listed(self):
        folders = {e["folder"] for e in conf()["features"]}
        for old in ("escort-0.1.0", "escort-0.2.0", "ctf-0.1.0", "ctf-0.2.0"):
            self.assertIn(f"features/{old}", folders)
            m = tomllib.loads((FEATURES / old / "feature.toml").read_text("utf-8"))
            self.assertTrue((FEATURES / f"{m['id']}-{m['version']}.feature.sig").is_file(), old)

    def test_name_effects_is_pack_only_and_has_no_entry(self):
        c = conf()
        entries = c["features"] + c.get("feature_candidates", [])
        self.assertFalse([e for e in entries if "name-fx" in str(e)],
                         "a pack-only bundle: its signature alone publishes it")
        self.assertIn("name-fx", [p for s in c["pack_source"] for p in s.get("packs", [])])


if __name__ == "__main__":
    unittest.main()
