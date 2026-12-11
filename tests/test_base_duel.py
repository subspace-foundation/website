"""Base duel in the catalogue: 0.1.0 signed and published, on the module commit that was signed.

The real files are checked here as they are, with no network: the entry in sources.toml, the
feature's own files in features/ and its signature beside them.
"""

import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

FEATURES = build.ROOT / "features"
# The oss-server commit of Base duel 0.1.0 (oss-server#241), the one its bundle was signed at.
SIGNED_REV = "b245d88efa4490d13e8f440e124b06dbb5223f52"


def conf():
    return tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))


class RealBaseDuel(unittest.TestCase):
    def test_0_1_0_is_published_on_the_signed_commit(self):
        [e] = [x for x in conf()["features"] if x["name"] == "Base duel"]
        build.check_feature_entry(e)
        self.assertEqual(e["folder"], "features/base-duel")
        self.assertEqual((e["module"]["path"], e["module"]["rev"]), ("examples/lua/base-duel", SIGNED_REV))
        self.assertNotIn("pack", e, "a module and no pack")
        m = tomllib.loads((FEATURES / "base-duel" / "feature.toml").read_text("utf-8"))
        self.assertEqual((m["id"], m["version"]), ("foundation.base-duel", "0.1.0"))

    def test_its_signature_is_by_a_catalogue_key(self):
        lines = (FEATURES / "foundation.base-duel-0.1.0.feature.sig").read_text("utf-8").splitlines()
        self.assertEqual(lines[0], "feature-bundle-signature 1")
        self.assertIn(lines[1].removeprefix("key "), conf()["feature_catalogue"]["keys"])
        self.assertTrue(lines[2].startswith("sig "))

    def test_it_is_no_longer_a_candidate_and_the_unsigned_ones_still_are(self):
        names = [c["name"] for c in conf().get("feature_candidates", [])]
        self.assertNotIn("Base duel", names)
        self.assertIn("Time Trial", names)
        self.assertTrue(any(n.startswith("Escort") for n in names), "Escort 0.3.0 waits for its signature")


if __name__ == "__main__":
    unittest.main()
