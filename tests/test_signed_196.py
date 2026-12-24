"""Three bundles the maintainer signed (website#196): Escort 0.4.0, Capture the flag 0.2.2 and Hold the
base 0.2.1, each with the HUD layouts an arena's owner may pick. Each signature is in features/ and by
a catalogue key; the three are [[features]] now, each its feature's newest signed version, the older
signed versions stay listed, and none of the three are candidates (Escort 0.5.0, the beacon as a
flag, is a candidate since, website#424; so are Capture the flag 0.2.3 and Hold the base 0.2.2,
whose READMEs say "bundle", website#368, and the three signed ones keep their files in folders of
their own). The build checks each signature against its bundle
(CI builds with oss-pack).
"""

import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

FEATURES = build.ROOT / "features"
SIGNED = {"Escort 0.4.0": ("features/escort-0.4.0", "foundation.escort", "0.4.0"),
          "Capture the flag 0.2.2": ("features/ctf-0.2.2", "foundation.ctf", "0.2.2"),
          "Hold the base 0.2.1": ("features/hold-base-0.2.1", "foundation.hold-base", "0.2.1")}
OLDER = {"foundation.escort": ["0.1.0", "0.2.0", "0.3.0"],
         "foundation.ctf": ["0.1.0", "0.2.0", "0.2.1"],
         "foundation.hold-base": ["0.1.0"]}


def conf():
    return tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))


def manifest(folder):
    return tomllib.loads((build.ROOT / folder / "feature.toml").read_text("utf-8"))


class SignedThree(unittest.TestCase):
    def test_each_signature_is_by_a_catalogue_key(self):
        keys = conf()["feature_catalogue"]["keys"]
        for _, fid, version in SIGNED.values():
            lines = (FEATURES / f"{fid}-{version}.feature.sig").read_text("utf-8").splitlines()
            self.assertEqual(lines[0], "feature-bundle-signature 1", fid)
            self.assertIn(lines[1].removeprefix("key "), keys, fid)
            self.assertTrue(lines[2].startswith("sig "), fid)

    def test_the_three_are_features_on_their_own_folders_and_none_are_candidates(self):
        c = conf()
        candidates = {e["name"] for e in c.get("feature_candidates", [])}
        by_name = {e["name"]: e for e in c["features"]}
        for name, (folder, fid, version) in SIGNED.items():
            self.assertNotIn(name, candidates, name)
            build.check_feature_entry(by_name[name])
            self.assertEqual(by_name[name]["folder"], folder, name)
            m = manifest(folder)
            self.assertEqual((m["id"], m["version"]), (fid, version), name)

    def test_each_is_the_newest_and_the_older_signed_versions_stay_listed(self):
        versions = {}
        for e in conf()["features"]:
            m = manifest(e["folder"])
            versions.setdefault(m["id"], []).append(m["version"])
            self.assertTrue((FEATURES / f"{m['id']}-{m['version']}.feature.sig").is_file(), e["folder"])
        for _, fid, version in SIGNED.values():
            self.assertEqual(versions[fid], OLDER[fid] + [version], fid)


if __name__ == "__main__":
    unittest.main()
