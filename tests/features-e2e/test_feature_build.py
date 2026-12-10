"""The Features list's bundles put to the real oss-pack: build.py builds an invented feature folder
with `oss-pack feature build`, checks it with `oss-pack feature check`, and checks its signature.

Set OSS_PACK to the oss-pack binary (CI builds it from oss-client at the pinned revision):

    OSS_PACK=path/to/oss-pack python3 -m unittest discover -s tests/features-e2e -v
"""

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent))
sys.path.insert(0, str(HERE.parent))
import build  # noqa: E402
from test_build import make_zip  # noqa: E402

OSS_PACK = os.environ.get("OSS_PACK")
REV = "0123456789abcdef0123456789abcdef01234567"

FEATURE_TOML = """id = "example.tag-run"
version = "0.3.0"
name = "Tag run"
summary = "Tag the runner before the clock stops."
license = "MIT"
authors = ["Zone Team"]
module = "server/"

[requires]
server_api = ">=0.4"

[uses]
store = "module"
scope = ["arena"]
"""

MODULE_TOML = """id = "tag_run"
name = "Tag run"
version = "0.3.0"
api = "0.4.0"
pack = "example.tag-hud"
"""


@unittest.skipUnless(OSS_PACK, "needs OSS_PACK (the oss-pack binary)")
class FeatureBundles(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.d = d
        self.src = d / "src"
        (self.src / "examples").mkdir(parents=True)
        make_zip(self.src / "examples" / "hello.zip", {})
        (self.src / "examples" / "README.md").write_text("- **Hello**: says hello.\n")
        self.feat = self.src / "features" / "tag-run"
        self.feat.mkdir(parents=True)
        (self.feat / "feature.toml").write_text(FEATURE_TOML)
        (self.feat / "module.toml").write_text(MODULE_TOML)
        (self.feat / "main.lua").write_text("function on_load() end\n")
        (self.feat / "README.md").write_text("# Tag run\n\nOne player runs; everyone chases.\n")
        self.oss("new", "blank", self.src / "packs" / "tag-hud", "--id", "example.tag-hud")
        self.sigs = d / "sigs"
        self.sigs.mkdir()
        self.key = d / "keys" / "publisher.key"
        self.key.parent.mkdir(mode=0o700)
        out = self.oss("feature", "keygen", self.key).stdout
        self.public = re.search(r"\b[0-9a-f]{64}\b", out).group(0)

    def tearDown(self):
        self.tmp.cleanup()

    def oss(self, *args, ok=True):
        r = subprocess.run([OSS_PACK, *map(str, args)], capture_output=True, text=True)
        if ok:
            self.assertEqual(r.returncode, 0, r.stderr)
        return r

    def sources(self, keys):
        text = textwrap.dedent(f"""
            [[pack_source]]
            name = "fixture"
            repo = "https://example.org/fixture"
            rev = "{REV}"
            path = "examples"
            readme = "examples/README.md"

            [feature_catalogue]
            origin = "https://example.org"
            keys = {json.dumps(keys)}

            [[features]]
            name = "fixture features"
            repo = "https://example.org/fixture"
            rev = "{REV}"
            folder = "features/tag-run"
            pack = "packs/tag-hud"
        """)
        p = self.d / "sources.toml"
        p.write_text(text)
        return p

    def run_build(self, out, keys, unsigned=False):
        return build.build(out, local=self.src, sources_file=self.sources(keys), cache=self.d / "cache",
                           releases={}, oss_pack=OSS_PACK, unsigned=unsigned, signatures=self.sigs)

    def bundle(self, out):
        return out / "features" / "files" / "example.tag-run-0.3.0.feature.zip"

    def test_built_signed_and_checked(self):
        # The maintainer's way: build unsigned, sign the bundle it made, commit the signature.
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.sigs / "example.tag-run-0.3.0.feature.sig")
        out = self.d / "dist"
        self.run_build(out, [self.public])
        z = self.bundle(out).read_bytes()
        self.assertEqual(z, self.bundle(first).read_bytes(), "the same source makes the same bundle")
        [e] = json.loads((out / "features" / "features.json").read_text())["features"]
        self.assertEqual(e["sha256"], hashlib.sha256(z).hexdigest())
        self.assertEqual(e["publisher_key"], self.public)
        self.assertEqual(e["module"], {"id": "tag_run", "api": "0.4.0"})
        self.assertEqual(e["pack"]["id"], "example.tag-hud")
        # What the site serves passes the zone's own check against the key.
        self.oss("feature", "check", self.bundle(out), "--sig", out / "features/files/example.tag-run-0.3.0.feature.sig",
                 "--trust", self.public)
        self.assertIn("Keeps its own saved data", (out / "features/example.tag-run/index.html").read_text())

    def test_owner_and_the_pack_s_layouts_reach_features_json(self):
        man = self.src / "packs" / "tag-hud" / "manifest.toml"
        man.write_text(man.read_text() + textwrap.dedent("""
            [[layout]]
            id = "classic"
            name = "Classic"
            description = "Score at the top."

            [[layout]]
            id = "big-score"
            name = "Big score"
            description = "The score large in the middle."
        """))
        (self.feat / "feature.toml").write_text(FEATURE_TOML + textwrap.dedent("""
            [owner.settings]
            layout = { choices = ["big-score"] }

            [pack_settings.layout]
            type = "choice"
            from = "layouts"
        """))
        out = self.d / "dist"
        self.run_build(out, [], unsigned=True)
        [e] = [f for f in json.loads((out / "features" / "features.json").read_text())["features"]
               if f["id"] == "example.tag-run"]
        self.assertEqual(e["owner"], {"settings": {"layout": {"choices": ["big-score"]}}})
        self.assertEqual(e["pack_settings"], {"layout": {"type": "choice", "from": "layouts", "choices": [
            {"id": "classic", "name": "Classic", "description": "Score at the top."},
            {"id": "big-score", "name": "Big score", "description": "The score large in the middle."},
        ]}})

    def test_a_pack_no_feature_carries_is_a_pack_only_bundle_signed_and_published(self):
        # examples/hello.zip is published and no feature carries it: the build makes its pack-only
        # bundle (feature-bundle 0.3.0), which signs and checks like any other.
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        candidate = first / "features" / "files" / "test.hello-1.2.3.feature.zip"
        self.oss("feature", "check", candidate)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.sigs / "example.tag-run-0.3.0.feature.sig")
        out = self.d / "dist"
        self.run_build(out, [self.public])
        ids = [e["id"] for e in json.loads((out / "features" / "features.json").read_text())["features"]]
        self.assertEqual(ids, ["example.tag-run"], "not published until it is signed")
        self.oss("feature", "sign", candidate, "--key", self.key, "-o", self.sigs / "test.hello-1.2.3.feature.sig")
        self.run_build(out, [self.public])
        bundle = out / "features" / "files" / "test.hello-1.2.3.feature.zip"
        self.assertEqual(bundle.read_bytes(), candidate.read_bytes(), "the same pack makes the same bundle")
        e = {e["id"]: e for e in json.loads((out / "features" / "features.json").read_text())["features"]}["test.hello"]
        self.assertIsNone(e["module"])
        self.assertEqual((e["pack"]["id"], e["publisher_key"]), ("test.hello", self.public))
        self.oss("feature", "check", bundle, "--sig", out / "features/files/test.hello-1.2.3.feature.sig",
                 "--trust", self.public)
        self.assertIn("data-add-feature", (out / "packs/test.hello/index.html").read_text())

    def test_a_signature_from_a_key_not_trusted_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.sigs / "example.tag-run-0.3.0.feature.sig")
        with self.assertRaisesRegex(build.PackError, r"oss-pack feature check"):
            self.run_build(self.d / "dist", ["ef" * 32])

    def test_a_signature_for_other_bytes_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.sigs / "example.tag-run-0.3.0.feature.sig")
        (self.feat / "main.lua").write_text("function on_load() print('changed') end\n")
        with self.assertRaisesRegex(build.PackError, r"oss-pack feature check"):
            self.run_build(self.d / "dist", [self.public])

    def test_a_bundle_oss_pack_refuses_stops_the_build(self):
        (self.feat / "module.toml").write_text(MODULE_TOML.replace('version = "0.3.0"', 'version = "0.2.0"'))
        with self.assertRaisesRegex(build.PackError, r"oss-pack feature build: .*\[version_mismatch\]"):
            self.run_build(self.d / "dist", [], unsigned=True)

    def test_a_module_that_does_not_compile_stops_the_build(self):
        (self.feat / "main.lua").write_text("function on_load(\n")
        with self.assertRaisesRegex(build.PackError, r"\[syntax\]"):
            self.run_build(self.d / "dist", [], unsigned=True)


if __name__ == "__main__":
    unittest.main()
