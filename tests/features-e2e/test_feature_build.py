"""The Features list's bundles put to the real oss-pack: build.py builds an invented feature folder
with `oss-pack feature build`, checks it with `oss-pack feature check`, and checks its signature.

Set OSS_PACK to the oss-pack binary (CI builds it from oss-client at the pinned revision):

    OSS_PACK=path/to/oss-pack python3 -m unittest discover -s tests/features-e2e -v
"""

import contextlib
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import textwrap
import unittest
import unittest.mock
import zipfile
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

    def build_kw(self, keys=()):
        return {"local": self.src, "sources_file": self.sources(list(keys)), "cache": self.d / "cache",
                "releases": {}}

    def sign(self, out) -> list[str]:
        """The maintainer's way (`build.py --sign`) with this test's throwaway key, then what the
        session does with what it wrote: the .feature.sig files go into features/ (the .pack.sig
        files are there already)."""
        signed = self.d / "signed"
        wrote = build.sign_bundles(out, self.key, signed, oss_pack=OSS_PACK, signatures=self.sigs, **self.build_kw())
        for name in wrote:
            if name.endswith(".feature.sig"):
                (self.sigs / name).write_bytes((signed / name).read_bytes())
            else:
                self.assertEqual((self.sigs / name).read_bytes(), (signed / name).read_bytes())
        return wrote

    def test_built_signed_and_checked(self):
        # One pass signs the pack, builds the bundle carrying its signature and signs that bundle.
        first = self.d / "unsigned"
        wrote = self.sign(first)
        self.assertEqual(wrote, ["example.tag-hud-0.1.0.pack.sig", "test.hello-1.2.3.pack.sig",
                                 "example.tag-run-0.3.0.feature.sig", "test.hello-1.2.3.feature.sig"])
        out = self.d / "dist"
        self.run_build(out, [self.public])
        z = self.bundle(out).read_bytes()
        self.assertEqual(z, self.bundle(first).read_bytes(), "the same source makes the same bundle")
        with zipfile.ZipFile(self.bundle(out)) as zf:
            self.assertIn("pack/example.tag-hud-0.1.0.pack.sig", zf.namelist())
        [e] = [e for e in json.loads((out / "features" / "features.json").read_text())["features"]
               if e["id"] == "example.tag-run"]
        self.assertEqual(e["sha256"], hashlib.sha256(z).hexdigest())
        self.assertEqual(e["publisher_key"], self.public)
        self.assertEqual(e["module"], {"id": "tag_run", "api": "0.4.0"})
        self.assertEqual(e["pack"]["id"], "example.tag-hud")
        # What the site serves passes the zone's own check against the key.
        self.oss("feature", "check", self.bundle(out), "--sig", out / "features/files/example.tag-run-0.3.0.feature.sig",
                 "--trust", self.public)
        self.assertIn("Keeps its own saved data", (out / "bundles/example.tag-run/index.html").read_text())
        # Signing again finds nothing new.
        self.assertEqual(build.sign_bundles(self.d / "again", self.key, self.d / "signed-2", oss_pack=OSS_PACK,
                                            signatures=self.sigs, **self.build_kw()), [])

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

    def test_sign_stops_when_a_bundle_would_be_signed_without_its_pack_s_signature(self):
        # The safety net: had the build not put the new pack signature in, --sign says so, not "signed".
        real = build.build_bundle
        nowhere = self.d / "no-signatures"
        nowhere.mkdir()
        with unittest.mock.patch.object(build, "build_bundle",
                                        lambda tool, args, out, what, sigs: real(tool, args, out, what, nowhere)):
            with self.assertRaisesRegex(build.PackError, r"signed without its pack's signature; sign again"):
                build.sign_bundles(self.d / "unsigned", self.key, self.d / "signed", oss_pack=OSS_PACK,
                                   signatures=self.sigs, **self.build_kw())

    def test_a_pack_no_feature_carries_is_a_pack_only_bundle_signed_and_published(self):
        # examples/hello.zip is published and no feature carries it: the build makes its pack-only
        # bundle (feature-bundle 0.3.0), which signs and checks like any other.
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        candidate = first / "features" / "files" / "test.hello-1.2.3.feature.zip"
        self.oss("feature", "check", candidate)
        signing = self.d / "signing"
        self.sign(signing)
        held = self.sigs / "test.hello-1.2.3.feature.sig"
        kept = held.read_bytes()
        held.unlink()
        out = self.d / "dist"
        self.run_build(out, [self.public])
        ids = [e["id"] for e in json.loads((out / "features" / "features.json").read_text())["features"]]
        self.assertEqual(ids, ["example.tag-run"], "not published until it is signed")
        held.write_bytes(kept)
        self.run_build(out, [self.public])
        bundle = out / "features" / "files" / "test.hello-1.2.3.feature.zip"
        self.assertEqual(bundle.read_bytes(), (signing / "features/files/test.hello-1.2.3.feature.zip").read_bytes(),
                         "the same pack makes the same bundle")
        e = {e["id"]: e for e in json.loads((out / "features" / "features.json").read_text())["features"]}["test.hello"]
        self.assertIsNone(e["module"])
        self.assertEqual((e["pack"]["id"], e["publisher_key"]), ("test.hello", self.public))
        self.assertEqual(e["pack_signature"], (self.sigs / "test.hello-1.2.3.pack.sig").read_text())
        self.oss("feature", "check", bundle, "--sig", out / "features/files/test.hello-1.2.3.feature.sig",
                 "--trust", self.public)
        self.oss("pack", "verify", bundle, "--trust", self.public)
        self.assertIn("data-add-feature", (out / "packs/test.hello/index.html").read_text())

    def test_a_bundle_signed_before_its_pack_s_signature_keeps_its_bytes(self):
        # Signed the old way (or an older version that shares the pack): its .feature.sig signs the
        # bundle without the pack's signature. When the pack's signature arrives, it is published as
        # it was signed, and the build says why.
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.d / "example.tag-run-0.3.0.feature.sig")
        (self.sigs / "example.tag-run-0.3.0.feature.sig").write_bytes(
            (self.d / "example.tag-run-0.3.0.feature.sig").read_bytes())
        # feature sign also wrote the pack's signature beside it: now it is in features/ too
        (self.sigs / "example.tag-hud-0.1.0.pack.sig").write_bytes((self.d / "example.tag-hud-0.1.0.pack.sig").read_bytes())
        out = self.d / "dist"
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.run_build(out, [self.public])
        self.assertEqual(self.bundle(out).read_bytes(), self.bundle(first).read_bytes())
        self.assertIn("note: features/example.tag-run-0.3.0.feature.sig signs example.tag-run-0.3.0.feature.zip "
                      "without features/example.tag-hud-0.1.0.pack.sig", err.getvalue())
        # website#562: the pack's signature is published beside it all the same, without being carried
        sig_text = (self.sigs / "example.tag-hud-0.1.0.pack.sig").read_text()
        with zipfile.ZipFile(self.bundle(out)) as zf:
            self.assertFalse([n for n in zf.namelist() if n.endswith(".pack.sig")])
        [e] = json.loads((out / "features" / "features.json").read_text())["features"]
        self.assertEqual(e["pack_signature"], sig_text)
        self.assertEqual((out / "features" / "files" / "example.tag-hud-0.1.0.pack.sig").read_text(), sig_text)
        self.assertIn('href="/features/files/example.tag-hud-0.1.0.pack.sig" download>Pack signature file',
                      (out / "bundles/example.tag-run/index.html").read_text())

    def test_a_kept_bundle_s_pack_signature_by_a_key_not_trusted_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [], unsigned=True)
        self.oss("feature", "sign", self.bundle(first), "--key", self.key,
                 "-o", self.d / "example.tag-run-0.3.0.feature.sig")
        (self.sigs / "example.tag-run-0.3.0.feature.sig").write_bytes(
            (self.d / "example.tag-run-0.3.0.feature.sig").read_bytes())
        archive, sig_name = self.pack_archive(first)
        other, _ = self.other_key()
        self.oss("pack", "sign", archive, "--key", other, "-o", self.sigs / sig_name)
        with self.assertRaisesRegex(build.PackError, rf"pack verify of features/{re.escape(sig_name)}: .*\[untrusted_key\]"):
            self.run_build(self.d / "dist", [self.public])

    def test_sign_takes_back_the_pack_signatures_when_the_catalogue_does_not_trust_its_key(self):
        signed = self.d / "signed"
        # website#566: signatures from before the run, in features/ and in --sign-to, stay
        (self.sigs / "example.other-1.0.0.pack.sig").write_text("from before\n")
        signed.mkdir()
        (signed / "example.other-1.0.0.pack.sig").write_text("from before too\n")
        _, other_public = self.other_key()
        with self.assertRaisesRegex(build.PackError, r"\[untrusted_key\]"):
            build.sign_bundles(self.d / "unsigned", self.key, signed, oss_pack=OSS_PACK, signatures=self.sigs,
                               **self.build_kw([other_public]))
        self.assertEqual([p.name for p in self.sigs.glob("*.pack.sig")], ["example.other-1.0.0.pack.sig"])
        self.assertEqual((self.sigs / "example.other-1.0.0.pack.sig").read_text(), "from before\n")
        self.assertEqual([p.name for p in signed.glob("*.pack.sig")], ["example.other-1.0.0.pack.sig"])
        self.assertEqual((signed / "example.other-1.0.0.pack.sig").read_text(), "from before too\n")

    def test_sign_takes_back_the_pack_signatures_on_any_failure_of_the_build_after_them(self):
        signed = self.d / "signed"
        real, calls = build.build, []

        def second_fails(*a, **kw):
            calls.append(1)
            if len(calls) == 2:
                raise subprocess.CalledProcessError(1, ["git", "fetch"])
            return real(*a, **kw)

        with unittest.mock.patch.object(build, "build", side_effect=second_fails), \
                self.assertRaises(subprocess.CalledProcessError):
            build.sign_bundles(self.d / "unsigned", self.key, signed, oss_pack=OSS_PACK, signatures=self.sigs,
                               **self.build_kw([self.public]))
        self.assertEqual(len(calls), 2)
        self.assertEqual(list(self.sigs.glob("*.pack.sig")), [])
        self.assertEqual(list(signed.glob("*.pack.sig")), [])

    def test_sign_never_overwrites_a_signature_already_in_sign_to(self):
        signed = self.d / "signed"
        signed.mkdir()
        mine = signed / "example.tag-hud-0.1.0.pack.sig"
        mine.write_text("the maintainer's\n")
        with self.assertRaisesRegex(build.PackError, r"example\.tag-hud-0\.1\.0\.pack\.sig is there already: .*"
                                                     r"nothing was signed"):
            build.sign_bundles(self.d / "unsigned", self.key, signed, oss_pack=OSS_PACK, signatures=self.sigs,
                               **self.build_kw([self.public]))
        self.assertEqual(mine.read_text(), "the maintainer's\n")
        self.assertEqual(list(self.sigs.glob("*.sig")), [])
        self.assertEqual(sorted(p.name for p in signed.iterdir()), ["example.tag-hud-0.1.0.pack.sig"])

    def test_sign_never_overwrites_a_feature_signature_already_in_sign_to(self):
        signed = self.d / "signed"
        signed.mkdir()
        mine = signed / "example.tag-run-0.3.0.feature.sig"
        mine.write_text("the maintainer's\n")
        with self.assertRaisesRegex(build.PackError, r"example\.tag-run-0\.3\.0\.feature\.sig is there already"):
            build.sign_bundles(self.d / "unsigned", self.key, signed, oss_pack=OSS_PACK, signatures=self.sigs,
                               **self.build_kw([self.public]))
        self.assertEqual(mine.read_text(), "the maintainer's\n")
        self.assertEqual(list(self.sigs.glob("*.sig")), [])

    def test_a_prebuilt_bundle_s_pack_signature_for_another_archive_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [self.public], unsigned=True)
        _, sig_name = self.pack_archive(first)
        prebuilt = self.src / "dist-bundles" / self.bundle(first).name
        prebuilt.parent.mkdir()
        prebuilt.write_bytes(self.bundle(first).read_bytes())
        self.oss("pack", "sign", self.src / "examples" / "hello.zip", "--key", self.key, "-o", self.sigs / sig_name)
        sources = self.sources([self.public])
        sources.write_text(sources.read_text().replace(
            'folder = "features/tag-run"\npack = "packs/tag-hud"',
            f'bundle = "dist-bundles/{prebuilt.name}"'))
        self.assertIn("bundle = ", sources.read_text())
        with self.assertRaisesRegex(build.PackError,
                                    rf"pack verify of features/{re.escape(sig_name)}: .*\[bad_signature\]"):
            build.build(self.d / "dist", local=self.src, sources_file=sources, cache=self.d / "cache",
                        releases={}, oss_pack=OSS_PACK, unsigned=True, signatures=self.sigs)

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

    # The pack's own signature (website#519): features/<pack id>-<version>.pack.sig, carried in the
    # bundle with `feature build --pack-sig` and published beside the bundle's .feature.sig.

    def pack_archive(self, out) -> tuple[Path, str]:
        """The pack zip inside a built bundle, written out, and its .pack.sig name."""
        [e] = [e for e in json.loads((out / "features" / "features.json").read_text())["features"]
               if e["id"] == "example.tag-run"]
        name = f"{e['pack']['id']}-{e['pack']['version']}"
        at = self.d / f"{name}.zip"
        with zipfile.ZipFile(self.bundle(out)) as zf:
            at.write_bytes(zf.read(f"pack/{name}.zip"))
        return at, f"{name}.pack.sig"

    def other_key(self) -> tuple[Path, str]:
        key = self.d / "keys" / "other.key"
        out = self.oss("feature", "keygen", key).stdout
        return key, re.search(r"\b[0-9a-f]{64}\b", out).group(0)

    def test_a_pack_signature_in_features_is_carried_and_published_beside_the_bundle_s(self):
        first = self.d / "unsigned"
        self.run_build(first, [self.public], unsigned=True)
        archive, sig_name = self.pack_archive(first)
        self.oss("pack", "sign", archive, "--key", self.key, "-o", self.sigs / sig_name)
        sig_text = (self.sigs / sig_name).read_text()
        # The maintainer's way: build unsigned (the bundle now carries the pack's signature), sign it.
        second = self.d / "unsigned-2"
        self.run_build(second, [self.public], unsigned=True)
        self.assertNotEqual(self.bundle(second).read_bytes(), self.bundle(first).read_bytes())
        with zipfile.ZipFile(self.bundle(second)) as zf:
            self.assertEqual(zf.read(f"pack/{sig_name}").decode(), sig_text)
        self.oss("feature", "sign", self.bundle(second), "--key", self.key,
                 "-o", self.sigs / "example.tag-run-0.3.0.feature.sig")
        self.assertEqual((self.sigs / sig_name).read_text(), sig_text, "signing leaves the pack's signature as it was")
        out = self.d / "dist"
        self.run_build(out, [self.public])
        self.assertEqual(self.bundle(out).read_bytes(), self.bundle(second).read_bytes())
        files = out / "features" / "files"
        self.assertEqual((files / sig_name).read_text(), sig_text)
        [e] = json.loads((out / "features" / "features.json").read_text())["features"]
        self.assertEqual(e["pack_signature"], sig_text)
        page = (out / "bundles/example.tag-run/index.html").read_text()
        self.assertIn(f'href="/features/files/{sig_name}" download>Pack signature file', page)
        self.assertIn('download>Signature file', page)
        # What the site serves passes a zone's and a player's own checks against the key.
        self.oss("feature", "check", self.bundle(out), "--sig", files / "example.tag-run-0.3.0.feature.sig",
                 "--trust", self.public)
        self.oss("pack", "verify", self.bundle(out), "--trust", self.public)
        self.oss("pack", "verify", archive, "--sig", files / sig_name, "--trust", self.public)

    def test_without_a_pack_signature_the_entry_is_unchanged(self):
        out = self.d / "dist"
        self.run_build(out, [self.public], unsigned=True)
        [e] = [e for e in json.loads((out / "features" / "features.json").read_text())["features"]
               if e["id"] == "example.tag-run"]
        self.assertIsNone(e["pack_signature"])
        self.assertEqual(list((out / "features" / "files").glob("*.pack.sig")), [])
        with zipfile.ZipFile(self.bundle(out)) as zf:
            self.assertFalse([n for n in zf.namelist() if n.endswith(".sig")])
        self.assertNotIn("Pack signature file", (out / "bundles/example.tag-run/index.html").read_text())

    def test_a_pack_only_bundle_carries_its_pack_s_signature_too(self):
        self.oss("pack", "sign", self.src / "examples" / "hello.zip", "--key", self.key,
                 "-o", self.sigs / "test.hello-1.2.3.pack.sig")
        out = self.d / "dist"
        self.run_build(out, [self.public], unsigned=True)
        with zipfile.ZipFile(out / "features" / "files" / "test.hello-1.2.3.feature.zip") as zf:
            self.assertEqual(zf.read("pack/test.hello-1.2.3.pack.sig").decode(),
                             (self.sigs / "test.hello-1.2.3.pack.sig").read_text())
        self.assertTrue((out / "features" / "files" / "test.hello-1.2.3.pack.sig").is_file())

    def test_a_pack_signature_for_another_archive_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [self.public], unsigned=True)
        _, sig_name = self.pack_archive(first)
        self.oss("pack", "sign", self.src / "examples" / "hello.zip", "--key", self.key, "-o", self.sigs / sig_name)
        with self.assertRaisesRegex(build.PackError, rf"features/{re.escape(sig_name)}: .*\[bad_signature\]"):
            self.run_build(self.d / "dist", [self.public], unsigned=True)

    def test_a_file_that_is_not_a_pack_signature_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [self.public], unsigned=True)
        _, sig_name = self.pack_archive(first)
        # a bundle's signature is not a pack's
        self.oss("feature", "sign", self.bundle(first), "--key", self.key, "-o", self.d / "bundle.feature.sig")
        (self.sigs / sig_name).write_bytes((self.d / "bundle.feature.sig").read_bytes())
        with self.assertRaisesRegex(build.PackError, r"\[bad_signature_file\]"):
            self.run_build(self.d / "dist", [self.public], unsigned=True)

    def test_a_pack_signature_by_a_key_the_site_does_not_trust_stops_the_build(self):
        first = self.d / "unsigned"
        self.run_build(first, [self.public], unsigned=True)
        archive, sig_name = self.pack_archive(first)
        other, other_public = self.other_key()
        self.oss("pack", "sign", archive, "--key", other, "-o", self.sigs / sig_name)
        with self.assertRaisesRegex(build.PackError, r"oss-pack pack verify .*\[untrusted_key\]"):
            self.run_build(self.d / "dist", [self.public], unsigned=True)
        # with that key trusted too, the same file is published
        out = self.d / "dist-2"
        self.run_build(out, [self.public, other_public], unsigned=True)
        self.assertTrue((out / "features" / "files" / sig_name).is_file())

    def test_a_module_that_does_not_compile_stops_the_build(self):
        (self.feat / "main.lua").write_text("function on_load(\n")
        with self.assertRaisesRegex(build.PackError, r"\[syntax\]"):
            self.run_build(self.d / "dist", [], unsigned=True)


if __name__ == "__main__":
    unittest.main()
