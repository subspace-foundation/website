"""Signed README updates and the pack-only Name Effects bundle (website#469)."""

import os
import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

SIGNED = ["foundation.time-trial-1.0.1", "foundation.voice-menu-1.0.1", "foundation.name-fx-1.4.1"]
FILES = build.ROOT / "dist/features/files"


class SignedBundles(unittest.TestCase):
    def setUp(self):
        conf = tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))
        self.keys = conf["feature_catalogue"]["keys"]

    def test_each_signature_is_by_a_catalogue_key(self):
        for bundle in SIGNED:
            sig = build.SIGNATURES / f"{bundle}.feature.sig"
            match = build.SIG_TEXT.fullmatch(sig.read_text("utf-8"))
            self.assertIsNotNone(match, bundle)
            self.assertIn(match.group(1), self.keys, bundle)

    @unittest.skipUnless(FILES.is_dir(), "requires the signed site built by build.py")
    def test_published_signatures_verify_against_the_built_bundles(self):
        for bundle in SIGNED:
            sig = FILES / f"{bundle}.feature.sig"
            self.assertEqual(sig.read_bytes(), (build.SIGNATURES / sig.name).read_bytes())
            args = ["feature", "check", FILES / f"{bundle}.feature.zip", "--sig", sig]
            for key in self.keys:
                args += ["--trust", key]
            build.run_oss_pack(os.environ.get("OSS_PACK", "oss-pack"), args, bundle)


if __name__ == "__main__":
    unittest.main()
