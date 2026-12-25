"""The Features list (build.py): bundles from [[features]], their pages and features.json.

oss-pack is replaced here by a stand-in that zips a feature folder the way `oss-pack feature build`
lays it out and passes `check` unless told not to; tests/features-e2e puts real bundles to the real
oss-pack. Run: python3 -m unittest discover -s tests -v
"""

import contextlib
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import textwrap
import tomllib
import types
from unittest import mock
import unittest
import unittest.mock
import shutil
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402
from test_build import make_zip, manifest, NO_OSS_PACK  # noqa: E402

REV = "0123456789abcdef0123456789abcdef01234567"
KEY = "ab" * 32
OTHER_KEY = "cd" * 32

FAKE_OSS_PACK = textwrap.dedent('''\
    import hashlib, os, sys, zipfile
    from pathlib import Path
    a = sys.argv[1:]
    assert a[0] == "feature", a
    if a[1] == "build":
        src, out = Path(a[2]), Path(a[a.index("-o") + 1])
        ft = (src / "feature.toml").read_text()
        entries = {}
        if "--pack" in a:
            pz = Path(a[a.index("--pack") + 1]).read_bytes()
            h = hashlib.sha256(pz).hexdigest()
            line = f'pack = {{ id = "test.hello", version = "1.2.3", sha256 = "{h}", cosmetic = true }}\\n'
            at = ft.find("\\n[")
            ft = ft[:at + 1] + line + ft[at + 1:] if at >= 0 else ft + line
            entries["pack/test.hello-1.2.3.zip"] = pz
        (src / "feature.toml").write_text(ft)  # as build does: it fills in the pack
        entries["feature.toml"] = ft.encode()
        for f in sorted(src.rglob("*")):
            rel = f.relative_to(src).as_posix()
            if f.is_file() and rel != "feature.toml":
                entries[rel if rel in ("README.md", "CHANGELOG.md") else "server/" + rel] = f.read_bytes()
        fid = [l.split('"')[1] for l in ft.splitlines() if l.startswith("id =")][0]
        ver = [l.split('"')[1] for l in ft.splitlines() if l.startswith("version =")][0]
        with zipfile.ZipFile(out / f"{fid}-{ver}.feature.zip", "w") as z:
            for k in sorted(entries):
                z.writestr(zipfile.ZipInfo(k, (1980, 1, 1, 0, 0, 0)), entries[k])
        if "BROKEN" in ft:
            print("error: feature.toml: summary is missing. [missing_field]", file=sys.stderr)
            sys.exit(1)
    elif a[1] == "check":
        with open(os.environ["FAKE_LOG"], "a") as log:
            log.write(" ".join(a[1:]) + "\\n")
        if os.environ.get("FAKE_CHECK_FAILS"):
            print("error: server/main.lua: does not compile. [syntax]", file=sys.stderr)
            sys.exit(1)
        if "--sig" in a:
            key = Path(a[a.index("--sig") + 1]).read_text().splitlines()[1][4:]
            trusted = [a[i + 1] for i, x in enumerate(a) if x == "--trust"]
            if key not in trusted:
                print("error: the bundle is not signed by a trusted key. [signature_rejected]", file=sys.stderr)
                sys.exit(1)
    else:
        sys.exit(2)
''')

FEATURE_TOML = """id = "example.tag-run"
version = "0.3.0"
name = "Tag run"
summary = "Tag the runner before the clock stops."
license = "MIT"
authors = ["Zone Team"]
module = "server/"

[requires]
server_api = ">=0.4, <1"
server = ["ledger>=1"]
features = ["example.teams>=0.1"]

[uses]
ledger = { earn_per_player_hour = 500, items = ["tag-badge"], items_per_player_hour = 3 }
store = "module"
scope = ["arena"]

[migrate]
"0.2.0" = { rename = { RoundTime = "RoundSecs" } }
"0.3.0" = { drop = ["OldMode"], rename = { Path = "Route" } }
"""

MODULE_TOML = """id = "tag_run"
name = "Tag run"
version = "0.3.0"
api = "0.4.0"

[[setting]]
key = "RoundSecs"
type = "int"
label = "Round length"
unit = "s"
min = 60
max = 3600
default = 300

[[setting]]
key = "Route"
type = "path"
label = "Runner route"
group = "Map"
"""


def sig_text(key=KEY):
    return f"feature-bundle-signature 1\nkey {key}\nsig {'0' * 128}\n"


class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.d = d
        self.src = d / "src"
        ex = self.src / "examples"
        ex.mkdir(parents=True)
        make_zip(ex / "hello.zip", {})
        (ex / "README.md").write_text("- **Hello**: says hello.\n")
        feat = self.src / "features" / "tag-run"
        feat.mkdir(parents=True)
        self.feature_toml = feat / "feature.toml"
        self.feature_toml.write_text(FEATURE_TOML)
        (feat / "module.toml").write_text(MODULE_TOML)
        (feat / "main.lua").write_text("function on_load() end\n")
        (feat / "CHANGELOG.md").write_text("# Changes\n\n## 0.3.0\n\n- A runner route.\n\n## 0.2.0\n\n- Rounds in seconds.\n")
        (feat / "README.md").write_text("# Tag run\n\nOne player runs, <b>everyone</b> chases.\n\n- Rounds of `RoundSecs`\n")
        self.sigs = d / "sigs"
        self.sigs.mkdir()
        (self.sigs / "example.tag-run-0.3.0.feature.sig").write_text(sig_text())
        fake = d / "oss-pack"
        fake.write_text(f"#!{sys.executable}\n" + FAKE_OSS_PACK)
        fake.chmod(0o755)
        self.oss_pack = str(fake)
        self.log = d / "check.log"
        os.environ["FAKE_LOG"] = str(self.log)
        os.environ.pop("FAKE_CHECK_FAILS", None)
        self.out = d / "dist"
        self.write_sources()

    def tearDown(self):
        os.environ.pop("FAKE_CHECK_FAILS", None)
        self.tmp.cleanup()

    def write_sources(self, features=None, keys=None, origin="https://example.org", candidates=()):
        if features is None:
            features = [{"name": "fixture features", "repo": "https://example.org/fixture", "rev": REV,
                         "folder": "features/tag-run", "pack": "examples/hello.zip"}]
        keys = [KEY] if keys is None else keys
        text = textwrap.dedent(f"""
            [[pack_source]]
            name = "fixture"
            repo = "https://example.org/fixture"
            rev = "{REV}"
            path = "examples"
            readme = "examples/README.md"

            [feature_catalogue]
            origin = "{origin}"
            keys = {json.dumps(keys)}
        """)
        def value(v):
            if isinstance(v, dict):
                return "{ " + ", ".join(f"{k} = {value(x)}" for k, x in v.items()) + " }"
            return json.dumps(v)
        for table, items in (("features", features), ("feature_candidates", candidates)):
            for f in items:
                text += f"\n[[{table}]]\n" + "".join(f"{k} = {value(v)}\n" for k, v in f.items())
        self.sources = self.d / "sources.toml"
        self.sources.write_text(text)

    def run_build(self, **kw):
        kw.setdefault("oss_pack", self.oss_pack)
        return build.build(self.out, local=self.src, sources_file=self.sources, cache=self.d / "c",
                           releases={}, signatures=self.sigs, **kw)

    def page(self, rel):
        return (self.out / rel).read_text("utf-8")

    def catalogue(self):
        return json.loads(self.page("features/features.json"))


class Features(Fixture):
    def test_a_feature_is_built_checked_and_listed(self):
        self.run_build()
        f = self.catalogue()
        self.assertEqual(f["format"], 1)
        [e] = f["features"]
        z = self.out / "features/files/example.tag-run-0.3.0.feature.zip"
        self.assertEqual(e["sha256"], hashlib.sha256(z.read_bytes()).hexdigest())
        self.assertEqual(e["url"], "https://example.org/features/files/example.tag-run-0.3.0.feature.zip")
        self.assertEqual(e["signature"], sig_text())
        self.assertEqual(e["publisher_key"], KEY)
        self.assertEqual(e["module"], {"id": "tag_run", "api": "0.4.0"})
        self.assertEqual((e["pack"]["id"], e["pack"]["cosmetic"]), ("test.hello", True))
        self.assertEqual(e["requires"], {"server_api": ">=0.4, <1", "client_api": None,
                                         "server": ["ledger>=1"], "features": ["example.teams>=0.1"]})
        self.assertEqual(e["uses"]["scope"], ["arena"])
        self.assertEqual(e["uses"]["ledger"]["spend_per_player_hour"], 0, "defaults are filled in")
        self.assertEqual(e["source"], f"https://example.org/fixture/tree/{REV}/features/tag-run")
        self.assertEqual(self.page("features/files/example.tag-run-0.3.0.feature.sig"), sig_text())
        # The check ran with the signature and every trusted key.
        self.assertIn(f"--sig {self.sigs / 'example.tag-run-0.3.0.feature.sig'} --trust {KEY}",
                      self.log.read_text())
        # The source's feature.toml is left as it was: build fills in the pack in a copy.
        self.assertEqual(self.feature_toml.read_text(), FEATURE_TOML)

    def test_the_site_service_reads_every_entry(self):
        # What site-service's catalogue needs of an entry (its docs/api.md, "features.json").
        self.run_build()
        [e] = self.catalogue()["features"]
        for k in ("id", "version", "url", "sha256", "signature"):
            self.assertIsInstance(e[k], str, k)
        self.assertTrue(e["url"].startswith("https://"))
        self.assertLessEqual(len(e["signature"]), 512)
        self.assertRegex(e["sha256"], r"^[0-9a-f]{64}$")

    def test_list_and_page_say_it_in_plain_words(self):
        self.run_build()
        listing = self.page("bundles/index.html")
        self.assertIn('href="/bundles/example.tag-run/"', listing)
        self.assertIn("Tag the runner before the clock stops.", listing)
        self.assertIn("cosmetic", listing)
        p = self.page("bundles/example.tag-run/index.html")
        for words in ("Can pay each player up to 500 an hour from the zone’s ledger.",
                      "Never takes anything from players’ balances.",
                      "<code>tag-badge</code>, at most 3 items per player an hour",
                      "Keeps its own saved data in the zone.",
                      "In the arenas you choose.",
                      "It is cosmetic: it only changes how players look, and each player can turn it off.",
                      "<code>ledger</code>, version 1 or newer",
                      "<code>&gt;=0.4, &lt;1</code>",
                      "Signed by", "Download bundle", "MIT",
                      f"https://example.org/fixture/tree/{REV}/features/tag-run"):
            self.assertIn(words, p)
        # The README is shown as text, never as markup.
        self.assertIn("&lt;b&gt;everyone&lt;/b&gt;", p)
        self.assertNotIn("<b>everyone</b>", p)
        self.assertIn('<a href="/bundles/" aria-current="page">Bundles</a>', p)

    def test_bundles_live_at_bundles_and_the_old_addresses_send_you_there(self):
        # website#206: a server module and its pack is a bundle; its pages moved from /features/
        self.run_build()
        self.assertIn("<title>Bundles · Foundation</title>", self.page("bundles/index.html"))
        self.assertIn("<title>Tag run · Bundles · Foundation</title>", self.page("bundles/example.tag-run/index.html"))
        for old, new in (("features/index.html", "/bundles/"),
                         ("features/example.tag-run/index.html", "/bundles/example.tag-run/")):
            moved = self.page(old)
            self.assertIn(f'<meta http-equiv="refresh" content="0; url={new}">', moved, old)
            self.assertIn(f'<link rel="canonical" href="{new}">', moved, old)
            self.assertIn(f'<a href="{new}">', moved, old)
            self.assertNotIn("<script", moved, "the CSP allows no inline script")
        # what zones and tools fetch stays where the spec names it
        self.assertEqual(self.catalogue()["features"][0]["id"], "example.tag-run")
        self.assertTrue((self.out / "features" / "files" / "example.tag-run-0.3.0.feature.zip").is_file())
        self.assertFalse((self.out / "bundles" / "files").exists())
        self.assertFalse((self.out / "bundles" / "features.json").exists())
        # nothing a player or owner reads on these pages says "feature" for a bundle; machine names stay
        # in <code>, and the catalogue keeps its file name
        for rel in ("bundles/index.html", "bundles/example.tag-run/index.html", "packs/test.hello/index.html",
                    "index.html"):
            text = re.sub(r"<code>.*?</code>|<(?:script|style)[^>]*>.*?</(?:script|style)>", " ", self.page(rel), flags=re.S)
            text = re.sub(r"<[^>]+>", " ", text).replace("features.json", "").replace("fixture features", "")
            hit = BundleWord.WORD.search(text)
            self.assertIsNone(hit, f"{rel}: {hit and text[max(0, hit.start() - 80):hit.end() + 20]}")
        nav = self.page("packs/index.html").split("<nav", 1)[1].split("</nav>", 1)[0]
        self.assertIn('<a href="/bundles/">Bundles</a>', nav)
        self.assertNotIn(">Features<", nav)

    def test_add_to_my_zone_on_the_feature_page_and_the_pack_it_carries(self):
        self.run_build()
        p = self.page("bundles/example.tag-run/index.html")
        self.assertIn('<div class="add-zone" data-add-feature="example.tag-run" data-name="Tag run">', p)
        self.assertIn('class="add-zone-nojs hint"', p)
        self.assertIn('class="btn btn-secondary" href="/features/files/example.tag-run-0.3.0.feature.zip"', p)
        pack = self.page("packs/test.hello/index.html")
        self.assertIn('data-add-feature="example.tag-run"', pack)
        self.assertIn('It comes with the bundle <a class="link" href="/bundles/example.tag-run/">Tag run</a>', pack)
        self.assertNotIn("add-zone-none", pack)

    def test_add_to_my_zone_is_static_the_page_holds_nothing_about_a_person(self):
        # The pages are the same for everyone: the button is filled in by static/add-to-zone.js,
        # which asks the site service only when it is pressed.
        self.run_build()
        for rel in ("bundles/example.tag-run/index.html", "packs/test.hello/index.html"):
            p = self.page(rel)
            box = re.search(r'<div class="add-zone"[^>]*>.*?</div>', p, re.S).group(0)
            attrs = dict(re.findall(r'data-([a-z-]+)="([^"]*)"', box))
            self.assertEqual(attrs, {"add-feature": "example.tag-run", "name": "Tag run"}, rel)
            for word in ("/api/", "zone_id", "binding", "data-zone="):
                self.assertNotIn(word, p, rel)

    def test_each_signed_row_of_the_list_has_a_small_add_to_my_zone(self):
        # website#328: the list's rows carry the same box as the bundle page, marked inline.
        self.run_build()
        listing = self.page("bundles/index.html")
        row = re.search(r'<div class="pitem">.*?</div></div>', listing, re.S).group(0)
        self.assertIn('<div class="add-zone add-zone-inline" data-add-feature="example.tag-run" data-name="Tag run"></div>', row)
        self.assertEqual(listing.count("data-add-feature="), 1)
        self.assertIn("Add one to an arena you own with Add to my zone, or from the arena's Game mode tab on "
                      '<a class="link" href="/my-arenas/">My arenas</a>.', listing)

    def test_an_unsigned_feature_and_a_pack_no_signed_feature_carries_have_no_add(self):
        (self.sigs / "example.tag-run-0.3.0.feature.sig").unlink()
        self.run_build(unsigned=True)
        self.assertNotIn("data-add-feature", self.page("bundles/index.html"), "an unsigned row has no Add")
        self.assertNotIn("data-add-feature", self.page("bundles/example.tag-run/index.html"))
        pack = self.page("packs/test.hello/index.html")
        self.assertNotIn("data-add-feature", pack)
        self.assertIn("This pack is not in a signed bundle yet, so it cannot be added to a zone from here", pack)
        self.assertIn('class="btn btn-primary" href="/packs/files/', pack, "the zip download stays")

    def test_a_pack_with_no_feature_explains_and_keeps_the_download(self):
        self.write_sources(features=[], keys=[])
        self.run_build()
        pack = self.page("packs/test.hello/index.html")
        self.assertNotIn("data-add-feature", pack)
        self.assertIn("add-zone-none", pack)
        self.assertIn("list the pack in the zone", pack)

    def test_nothing_listed_needs_no_oss_pack(self):
        self.write_sources(features=[], keys=[])
        self.run_build(oss_pack=NO_OSS_PACK)
        self.assertEqual(self.catalogue(), {"format": 1, "features": []})
        self.assertIn("No official bundles yet", self.page("bundles/index.html"))

    def test_a_bundle_without_a_signature_stops_the_build(self):
        (self.sigs / "example.tag-run-0.3.0.feature.sig").unlink()
        with self.assertRaisesRegex(build.PackError, "no signature features/example.tag-run-0.3.0.feature.sig"):
            self.run_build()

    def test_a_signature_by_another_key_stops_the_build(self):
        (self.sigs / "example.tag-run-0.3.0.feature.sig").write_text(sig_text(OTHER_KEY))
        with self.assertRaisesRegex(build.PackError, r"signature_rejected"):
            self.run_build()

    def test_a_failed_check_stops_the_build(self):
        os.environ["FAKE_CHECK_FAILS"] = "1"
        with self.assertRaisesRegex(build.PackError, r"oss-pack feature check: .*\[syntax\]"):
            self.run_build()

    def test_a_failed_build_stops_the_build(self):
        self.feature_toml.write_text(FEATURE_TOML + "# BROKEN\n")
        with self.assertRaisesRegex(build.PackError, r"oss-pack feature build: .*\[missing_field\]"):
            self.run_build()

    def test_unsigned_builds_say_so(self):
        (self.sigs / "example.tag-run-0.3.0.feature.sig").unlink()
        self.run_build(unsigned=True)
        [e] = self.catalogue()["features"]
        self.assertEqual((e["signature"], e["publisher_key"]), ("", None))
        self.assertIn("Not signed", self.page("bundles/example.tag-run/index.html"))
        self.assertNotIn("--sig", self.log.read_text())

    def test_a_prebuilt_bundle(self):
        self.run_build()
        z = (self.out / "features/files/example.tag-run-0.3.0.feature.zip").read_bytes()
        (self.src / "dist-bundles").mkdir()
        (self.src / "dist-bundles/example.tag-run-0.3.0.feature.zip").write_bytes(z)
        self.write_sources(features=[{"name": "prebuilt", "repo": "https://example.org/fixture", "rev": REV,
                                      "bundle": "dist-bundles/example.tag-run-0.3.0.feature.zip"}])
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["sha256"], hashlib.sha256(z).hexdigest())
        self.assertEqual(e["source"], f"https://example.org/fixture/blob/{REV}/dist-bundles/"
                                      "example.tag-run-0.3.0.feature.zip")

    def test_entries_that_are_wrong_stop_the_build(self):
        base = {"name": "x", "repo": "https://example.org/fixture", "rev": REV}
        for entry, says in (
            ({**base, "folder": "features/tag-run", "bundle": "a.feature.zip"}, "either folder"),
            ({**base}, "either folder"),
            ({**base, "folder": "features/tag-run", "colour": "red"}, "unknown key colour"),
            ({**base, "rev": "main", "folder": "features/tag-run"}, "full 40-character commit"),
            ({**base, "folder": "features/nothing"}, "no feature.toml"),
            ({**base, "folder": "features/tag-run", "pack": "examples/gone.zip"}, "no examples/gone.zip"),
        ):
            self.write_sources(features=[entry])
            with self.subTest(entry=entry), self.assertRaisesRegex(build.PackError, says):
                self.run_build()

    def test_the_settings_schema_is_in_features_json(self):
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["settings"], [
            {"key": "RoundSecs", "type": "int", "label": "Round length", "default": 300, "min": 60, "max": 3600,
             "unit": "s"},
            {"key": "Route", "type": "path", "label": "Runner route", "group": "Map"},
        ])

    def use_layouts(self, layouts):
        """Makes the fixture's pack offer `layouts` (a list of [[layout]] tables, as TOML text)."""
        man = manifest({}) + "".join(f"\n[[layout]]\n{t}\n" for t in layouts)
        make_zip(self.src / "examples" / "hello.zip", {}, man=man)

    def layout_feature(self, owner_layout='layout = { choices = ["classic"] }'):
        """A feature whose pack offers classic and big-score, its owners picking per `owner_layout`."""
        self.use_layouts(['id = "classic"\nname = "Classic"\ndescription = "Score at the top."',
                          'id = "big-score"\nname = "Big score"\ndescription = "The score large."'])
        self.feature_toml.write_text(FEATURE_TOML + textwrap.dedent(f"""
            [owner.settings]
            RoundSecs = {{ min = 120, max = 900 }}
            Route = {{}}
            {owner_layout}

            [pack_settings.layout]
            type = "choice"
            from = "layouts"
        """))

    def stills(self, *names):
        """A layout stills folder for the build, holding `names` (e.g. "classic", "classic-thumb")."""
        shots = self.d / "layout-shots"
        (shots / "example.tag-run").mkdir(parents=True, exist_ok=True)
        for n in names:
            (shots / "example.tag-run" / f"{n}.jpg").write_bytes(b"\xff\xd8\xff")
        return mock.patch.object(build, "LAYOUT_SHOTS", shots)

    def test_owner_and_pack_settings_are_in_features_json(self):
        self.layout_feature()
        with self.stills("classic", "classic-thumb"):
            self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["owner"], {"settings": {
            "RoundSecs": {"min": 120, "max": 900}, "Route": {}, "layout": {"choices": ["classic"]}}})
        self.assertEqual(e["pack_settings"], {"layout": {"type": "choice", "from": "layouts", "choices": [
            {"id": "classic", "name": "Classic", "description": "Score at the top.",
             "preview": "/static/shots/layouts/example.tag-run/classic.jpg",
             "thumb": "/static/shots/layouts/example.tag-run/classic-thumb.jpg"},
            {"id": "big-score", "name": "Big score", "description": "The score large."},
        ]}})

    def test_a_signed_feature_needs_a_still_of_each_layout_its_owners_may_pick(self):
        self.layout_feature("layout = {}")
        with self.stills("classic", "classic-thumb", "big-score"):
            with self.assertRaises(build.PackError) as cm:
                self.run_build()
        self.assertIn("static/shots/layouts/example.tag-run/big-score-thumb.jpg", str(cm.exception))
        self.assertNotIn("classic", str(cm.exception))

    def test_an_unsigned_build_or_a_layout_owners_dont_pick_needs_no_still(self):
        self.layout_feature("layout = {}")
        with self.stills():
            self.run_build(unsigned=True)
        self.layout_feature("")
        with self.stills():
            self.run_build()
        self.assertNotIn("preview", json.dumps(self.catalogue()))

    def test_the_feature_page_shows_its_layouts_with_their_stills(self):
        self.layout_feature()
        with self.stills("classic", "classic-thumb"):
            self.run_build()
        page = self.page("bundles/example.tag-run/index.html")
        self.assertIn('id="layouts">HUD layouts</h2>', page)
        self.assertIn("An arena&#x27;s owner picks one for their arena on My zones.", page)
        self.assertIn('<img src="/static/shots/layouts/example.tag-run/classic.jpg"', page)
        self.assertIn('<span class="lay-name">Classic</span><span class="lay-tag">Default</span>', page)
        self.assertIn('<span class="lay-name">Big score</span><span class="lay-desc">The score large.</span>', page)
        self.assertEqual(page.count("<img src=\"/static/shots/layouts/"), 1, "big-score has no still yet")

    def test_point_and_path_pack_choices_are_in_features_json_with_their_tiles(self):
        # feature-bundle 0.7.0: a place on the arena's map, which needs no layouts
        self.feature_toml.write_text(FEATURE_TOML + textwrap.dedent("""
            [owner.settings]
            gates = { max = 12 }
            start = {}

            [pack_settings.gates]
            type = "path"
            max = 32

            [pack_settings.start]
            type = "path"
            min = 2
            max = 2

            [pack_settings.spot]
            type = "point"
        """))
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["pack_settings"], {
            "gates": {"type": "path", "min": 2, "max": 32},
            "spot": {"type": "point"},
            "start": {"type": "path", "min": 2, "max": 2},
        })
        self.assertEqual(e["owner"], {"settings": {"gates": {"max": 12}, "start": {}}})

    def test_a_path_choice_out_of_range_stops_the_build(self):
        for entry in ('min = 1', 'max = 65', 'min = 9\nmax = 8', 'max = "8"'):
            with self.subTest(entry=entry):
                self.feature_toml.write_text(FEATURE_TOML + f'\n[pack_settings.gates]\ntype = "path"\n{entry}\n')
                with self.assertRaisesRegex(build.PackError, "a path of 2 to 64 tiles"):
                    self.run_build()

    def test_without_owner_or_pack_settings_the_feature_is_for_staff_with_no_choices(self):
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertIsNone(e["owner"])
        self.assertEqual(e["pack_settings"], {})

    def test_a_pack_choice_without_layouts_stops_the_build(self):
        # oss-pack refuses it (no_layouts); the build does not pass on a choice with nothing to pick.
        for layouts in ([], ['id = "Not Valid"\nname = "Bad"\ndescription = "Bad id."'],
                        ['id = "a"\nname = "A"\ndescription = "One."',
                         'id = "a"\nname = "A again"\ndescription = "Twice."']):
            with self.subTest(layouts=layouts):
                self.use_layouts(layouts)
                self.feature_toml.write_text(FEATURE_TOML + '\n[pack_settings.layout]\ntype = "choice"\nfrom = "layouts"\n')
                with self.assertRaisesRegex(build.PackError, "offers none"):
                    self.run_build()

    def test_pack_layouts_follow_the_spec_s_rules(self):
        ok = {"id": "classic", "name": "Classic", "description": "Score at the top."}
        self.assertEqual(build.pack_layouts({"layout": [ok]}), [ok])
        self.assertEqual(build.pack_layouts({}), [])
        self.assertEqual(build.pack_layouts({"layout": [{**ok, "extra": 1}]}), [ok], "unknown fields are ignored")
        for bad in ([], [ok] * 1 + [{**ok, "id": f"l{i}"} for i in range(16)], [{**ok, "id": "x" * 33}],
                    [{**ok, "name": ""}], [{**ok, "description": "d" * 281}], [{"id": "a", "name": "A"}], ["classic"],
                    "classic"):
            with self.subTest(bad=bad):
                self.assertEqual(build.pack_layouts({"layout": bad}), [])

    def test_migrate_and_the_changelog_are_in_features_json(self):
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["migrate"], {
            "0.2.0": {"rename": {"RoundTime": "RoundSecs"}, "drop": []},
            "0.3.0": {"rename": {"Path": "Route"}, "drop": ["OldMode"]},
        })
        self.assertEqual(e["changelog"], "# Changes\n\n## 0.3.0\n\n- A runner route.\n\n## 0.2.0\n\n- Rounds in seconds.\n")

    def test_no_migrate_or_changelog_is_empty(self):
        self.feature_toml.write_text(FEATURE_TOML.split("\n[migrate]")[0] + "\n")
        (self.src / "features" / "tag-run" / "CHANGELOG.md").unlink()
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual((e["migrate"], e["changelog"]), ({}, ""))

    def test_a_readme_or_changelog_that_is_not_utf8_stops_the_build(self):
        for name in ("CHANGELOG.md", "README.md"):
            with self.subTest(name):
                (self.src / "features" / "tag-run" / name).write_bytes(b"# Notes\n\n\xff\xfe broken\n")
                with self.assertRaisesRegex(build.PackError, f"{name} is not UTF-8"):
                    self.run_build()
                (self.src / "features" / "tag-run" / name).write_text("# Notes\n")

    def test_an_id_that_is_a_dot_or_starts_with_one_stops_the_build(self):
        for fid in (".", "..", ".hidden"):
            self.feature_toml.write_text(FEATURE_TOML.replace('id = "example.tag-run"', f'id = "{fid}"'))
            with self.subTest(fid=fid), self.assertRaisesRegex(build.PackError, "starts with a dot"):
                self.run_build(unsigned=True)

    def test_the_same_feature_twice_stops_the_build(self):
        e = {"name": "a", "repo": "https://example.org/fixture", "rev": REV, "folder": "features/tag-run"}
        self.write_sources(features=[e, {**e, "name": "b"}])
        with self.assertRaisesRegex(build.PackError, "example.tag-run 0.3.0 is offered twice"):
            self.run_build()

    def older(self, version, settings_toml, migrate_toml=""):
        """An older version of the fixture feature in its own folder, signed like the newest."""
        folder = self.src / "features" / f"tag-run-{version}"
        folder.mkdir()
        ft = FEATURE_TOML.replace('version = "0.3.0"', f'version = "{version}"').split("\n[migrate]")[0]
        (folder / "feature.toml").write_text(ft + "\n" + migrate_toml)
        (folder / "module.toml").write_text(MODULE_TOML.split("[[setting]]")[0].replace('version = "0.3.0"', f'version = "{version}"')
                                            + settings_toml)
        (folder / "main.lua").write_text("function on_load() end\n")
        (self.sigs / f"example.tag-run-{version}.feature.sig").write_text(sig_text())
        return {"name": f"fixture {version}", "repo": "https://example.org/fixture", "rev": REV,
                "folder": f"features/tag-run-{version}"}

    def test_older_versions_give_their_settings_to_the_newest_entry(self):
        old = self.older("0.2.0", '[[setting]]\nkey = "RoundTime"\ntype = "int"\nlabel = "Round time"\ndefault = 5\n',
                         '[migrate]\n"0.2.0" = { drop = ["OldMode"] }\n\n[owner.settings]\nRoundTime = { max = 10 }\n')
        oldest = self.older("0.1.0", "")
        newest = {"name": "fixture features", "repo": "https://example.org/fixture", "rev": REV,
                  "folder": "features/tag-run", "pack": "examples/hello.zip"}
        self.write_sources(features=[oldest, newest, old])
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual(e["version"], "0.3.0", "the newest is the one offered")
        self.assertEqual(list(e["versions"]), ["0.2.0", "0.1.0"], "newest first")
        self.assertEqual(e["versions"]["0.2.0"], {
            "settings": [{"key": "RoundTime", "type": "int", "label": "Round time", "default": 5}],
            "migrate": {"0.2.0": {"rename": {}, "drop": ["OldMode"]}},
            "owner": {"settings": {"RoundTime": {"max": 10}}},
            "pack_settings": {},
        })
        self.assertEqual(e["versions"]["0.1.0"], {"settings": [], "migrate": {}, "owner": None, "pack_settings": {}})
        files = sorted(p.name for p in (self.out / "features" / "files").iterdir())
        self.assertEqual(files, ["example.tag-run-0.3.0.feature.sig", "example.tag-run-0.3.0.feature.zip"],
                         "only the newest bundle is published")
        checked = self.log.read_text()
        for v in ("0.1.0", "0.2.0", "0.3.0"):
            self.assertIn(f"example.tag-run-{v}.feature.zip --sig", checked, "every version is checked, signature too")

    def test_an_older_version_without_its_signature_stops_the_build(self):
        old = self.older("0.2.0", "")
        (self.sigs / "example.tag-run-0.2.0.feature.sig").unlink()
        self.write_sources(features=[{"name": "fixture features", "repo": "https://example.org/fixture", "rev": REV,
                                      "folder": "features/tag-run"}, old])
        with self.assertRaisesRegex(build.PackError, "no signature features/example.tag-run-0.2.0.feature.sig"):
            self.run_build()

    def test_too_many_older_versions_or_too_much_stops_the_build(self):
        newest = {"name": "fixture features", "repo": "https://example.org/fixture", "rev": REV, "folder": "features/tag-run"}
        olds = [self.older(f"0.0.{i}", "") for i in range(build.MAX_OLDER_VERSIONS + 1)]
        self.write_sources(features=[newest, *olds])
        with self.assertRaisesRegex(build.PackError, "17 older versions listed; keep at most 16"):
            self.run_build()
        big = "".join(f'[[setting]]\nkey = "K{i}"\ntype = "text"\nlabel = "{"x" * 60}"\nhelp = "{"y" * 200}"\n' for i in range(128))
        self.write_sources(features=[newest, self.older("0.2.0", big), self.older("0.2.1", big)])
        with self.assertRaisesRegex(build.PackError, "keep at most 65536"):
            self.run_build()

    def test_no_trusted_keys_or_no_origin_stops_the_build(self):
        self.write_sources(keys=[])
        with self.assertRaisesRegex(build.PackError, "keys is empty"):
            self.run_build()
        self.write_sources(origin="http://example.org")
        with self.assertRaisesRegex(build.PackError, "origin must be"):
            self.run_build()

    def test_without_oss_pack_a_listed_feature_stops_the_build(self):
        with self.assertRaisesRegex(build.PackError, "need oss-pack"):
            self.run_build(oss_pack=NO_OSS_PACK)

    def test_uses_in_words_for_a_feature_that_touches_nothing(self):
        f = build.Feature(feature_id="example.calm", version="1.0.0", name="Calm", summary="s", license="MIT",
                          authors=[], homepage="", zip_name="example.calm-1.0.0.feature.zip", size=1,
                          sha256="0" * 64, module=None, pack=None,
                          requires={"server_api": None, "client_api": None, "server": [], "features": []},
                          uses={"ledger": None, "store": "none", "scope": ["zone", "arena"]})
        self.assertEqual(build.uses_lines(f), [
            "Never touches players’ balances or items in the zone’s ledger.",
            "Keeps no saved data.",
            "In the whole zone, or in the arenas you choose.",
        ])
        self.assertEqual(build.players_line(f), "Nothing to download: it runs on the zone only.")


class OneTemplate(Fixture):
    """Every feature and pack page in one template (website#107): the line, the thing in play, the
    action and a few key facts up top; the long text, checks and hashes under "More about", closed."""

    def with_signer(self, name="Dare"):
        self.sources.write_text(self.sources.read_text().replace(
            "keys = ", f'signers = {{ "{KEY}" = "{name}" }}\nkeys = ', 1))

    def test_signed_by_the_signers_name_with_the_key_on_hover_and_under_details(self):
        self.with_signer()
        self.run_build()
        for rel in ("bundles/example.tag-run/index.html", "packs/test.hello/index.html"):
            p = self.page(rel)
            self.assertIn(f'<dt>Signed by</dt><dd><span class="signer" title="Key {KEY}">Dare</span></dd>', p, rel)
        f = self.page("bundles/example.tag-run/index.html")
        self.assertIn(f'data-copy="{KEY}"', f.split('class="lst-tech"', 1)[1])
        self.assertIn(f'Signed by <span class="signer" title="Key {KEY}">Dare</span>', f)  # the check, too

    def test_a_key_with_no_name_shows_its_fingerprint(self):
        self.run_build()
        f = self.page("bundles/example.tag-run/index.html")
        self.assertIn(f'<dt>Signed by</dt><dd><code title="{KEY}">{build.short_hash(KEY)}</code></dd>', f)

    def test_signers_must_name_hex_keys(self):
        self.sources.write_text(self.sources.read_text().replace("keys = ", 'signers = { "abc" = "X" }\nkeys = ', 1))
        with self.assertRaisesRegex(build.PackError, "signers must map"):
            self.run_build()

    def test_skim_order_line_picture_action_facts_then_more_closed(self):
        self.run_build()
        for rel in ("bundles/example.tag-run/index.html", "packs/test.hello/index.html"):
            p = self.page(rel)
            order = [p.index(x) for x in ('class="pack-line"', 'class="pack-preview', 'class="pack-rest"',
                                         '<details class="lst-more">', 'class="facts"', 'class="dl key-facts"',
                                         '<details class="lst-tech">')]
            self.assertEqual(order, sorted(order), rel)
            self.assertNotIn('<details class="lst-more" open', p)
            more = p.split('<details class="lst-more">', 1)[1]
            self.assertIn('id="checks-h"', more, rel)  # the checks are in the closed part
            for words in ("<dt>Adds</dt>", "<dt>Install</dt>", "<dt>Players get</dt>", "<dt>Version</dt>"):
                self.assertIn(words, p, rel)

    def test_the_download_icon_is_sized_inside_its_button(self):
        css = (build.ROOT / "static/site.css").read_text()
        self.assertRegex(css, r"\.btn > svg \{ width: 16px; height: 16px; flex: none; \}")
        p = (self.run_build(), self.page("bundles/example.tag-run/index.html"))[1]
        self.assertRegex(p, r'download><svg viewBox="0 0 16 16" aria-hidden="true">.*?</svg><span>Download bundle')


class RealSources(unittest.TestCase):
    def test_the_real_catalogue_settings(self):
        conf = tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))
        cat = conf["feature_catalogue"]
        self.assertEqual(cat["origin"], "https://subspacefoundation.com")
        for e in conf.get("features", []):
            build.check_feature_entry(e)
        self.assertTrue(cat["keys"] or not conf.get("features"), "listed features need a trusted key")
        # the Foundation key is shown by name (website#107)
        self.assertEqual(cat["signers"], {k: "Dare" for k in cat["keys"]})

    def test_every_published_page_has_its_skim_line(self):
        # each listed feature and pack has its own line and "Adds" fact, written for a skim
        names = {p.name for p in (build.ROOT / "features").glob("*.feature.sig")}
        ids = {n.rsplit("-", 1)[0] for n in names}
        ids |= {p for p in build.FEATURED}
        self.assertEqual(sorted(ids - set(build.LISTINGS)), [])
        for line, adds in build.LISTINGS.values():
            self.assertLessEqual(len(line), 90, line)
            self.assertTrue(line.endswith("."), line)
            self.assertLessEqual(len(adds), 60, adds)



ESCORT_TOML = """id = "example.escort"
version = "0.3.0"
name = "Escort"
summary = "Escort the beacon."
license = "MIT"
module = "server/"
"""


class Assembled(Fixture):
    """A feature whose halves come from their own repositories: its own files here in features/."""

    def setUp(self):
        super().setUp()
        own = self.d / "features" / "escort"
        own.mkdir(parents=True)
        (own / "feature.toml").write_text(ESCORT_TOML)
        (own / "README.md").write_text("# Escort\n\nEscort the beacon.\n")
        (own / "CHANGELOG.md").write_text("# Changes\n\n## 0.3.0\n\n- First.\n")
        (self.sigs / "example.escort-0.3.0.feature.sig").write_text(sig_text())
        self.module = {"repo": "https://github.com/subspace-foundation/oss-server", "rev": REV, "path": "features/tag-run"}
        self.pack = {"repo": "https://github.com/subspace-foundation/oss-client", "rev": "f" * 40, "path": "examples/hello.zip"}

    def entry(self, **kw):
        return {"name": "Escort", "folder": "features/escort", "module": self.module, "pack": self.pack, **kw}

    def test_the_halves_and_its_own_files_make_one_bundle(self):
        self.write_sources(features=[self.entry()])
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual((e["id"], e["version"]), ("example.escort", "0.3.0"))
        self.assertEqual(e["pack"]["id"], "test.hello")
        with zipfile.ZipFile(self.out / "features" / "files" / "example.escort-0.3.0.feature.zip") as z:
            names = sorted(z.namelist())
            self.assertEqual(z.read("README.md").decode(), "# Escort\n\nEscort the beacon.\n", "its own README, not the module's")
        self.assertEqual(names, ["CHANGELOG.md", "README.md", "feature.toml", "pack/test.hello-1.2.3.zip",
                                 "server/main.lua", "server/module.toml"])
        self.assertIn("example.escort-0.3.0.feature.zip --sig", self.log.read_text())
        listing = self.page("bundles/index.html")
        self.assertNotIn("Built from", listing, "the list names no sources (website#198); each page links its own")
        self.assertNotIn(f"/tree/{REV}", listing)
        self.assertIn(">Source</dt>", self.page("bundles/example.escort/index.html"))

    def test_a_pack_with_no_module(self):
        (self.d / "features" / "escort" / "feature.toml").write_text(
            ESCORT_TOML.replace('module = "server/"\n', "") + '\n[requires]\nserver = ["voice>=1"]\n')
        e = self.entry()
        del e["module"]
        self.write_sources(features=[e])
        self.run_build()
        with zipfile.ZipFile(self.out / "features" / "files" / "example.escort-0.3.0.feature.zip") as z:
            self.assertFalse([n for n in z.namelist() if n.startswith("server/")])

    def test_bad_entries_stop_the_build(self):
        bad = [
            (self.entry(module={**self.module, "rev": "main"}), "module rev must be a full 40-character commit"),
            (self.entry(pack={**self.pack, "rev": "abc1234"}), "pack rev must be a full 40-character commit"),
            (self.entry(module={**self.module, "path": "../secrets"}), "is not a plain relative path"),
            (self.entry(module={**self.module, "path": "/etc"}), "is not a plain relative path"),
            (self.entry(pack={**self.pack, "path": "examples/../../x.zip"}), "is not a plain relative path"),
            (self.entry(folder="examples"), "folder must be a folder in this repository's features/"),
            (self.entry(folder="features/../sigs"), "is not a plain relative path"),
            (self.entry(repo="https://example.org/x"), "unknown key repo"),
            (self.entry(module={"repo": "https://github.com/subspace-foundation/oss-server", "rev": REV}), "module must be { repo, rev, path }"),
            (self.entry(pack={**self.pack, "repo": "http://github.com/subspace-foundation/oss-client"}), "pack repo must be a repository of https://github.com/subspace-foundation/"),
            (self.entry(module={**self.module, "repo": "https://github.com/someone-else/oss-server"}), "module repo must be a repository of https://github.com/subspace-foundation/"),
            (self.entry(module={**self.module, "repo": "https://github.com/subspace-foundation/oss-server/../x"}), "module repo must be a repository of"),
            (self.entry(pack={**self.pack, "repo": "https://example.org/subspace-foundation/oss-client"}), "pack repo must be a repository of"),
            (self.entry(module={**self.module, "path": "examples"}), "has no module.toml and main.lua"),
            (self.entry(pack={**self.pack, "path": "examples/none.zip"}), "no examples/none.zip in https://github.com/subspace-foundation/oss-client"),
        ]
        for e, said in bad:
            with self.subTest(said):
                self.write_sources(features=[e])
                with self.assertRaisesRegex(build.PackError, re.escape(said)):
                    self.run_build()

    def test_a_path_that_links_outside_its_source_stops_the_build(self):
        outside = self.d / "elsewhere"
        outside.mkdir()
        (outside / "module.toml").write_text(MODULE_TOML)
        (outside / "main.lua").write_text("")
        (self.src / "linked").symlink_to(outside)
        self.write_sources(features=[self.entry(module={**self.module, "path": "linked"})])
        with self.assertRaisesRegex(build.PackError, "linked leads outside its source"):
            self.run_build()

    def link_case(self, make):
        """A copy of the module folder with one link made by `make(folder, outside)`."""
        outside = self.d / "secret"
        outside.mkdir(exist_ok=True)
        (outside / "key.lua").write_text("-- not to be published\n")
        mod = self.src / "mod"
        if mod.exists():
            shutil.rmtree(mod)
        shutil.copytree(self.src / "features" / "tag-run", mod)
        make(mod, outside)
        self.write_sources(features=[self.entry(module={**self.module, "path": "mod"})])

    def test_a_link_anywhere_in_the_module_stops_the_build(self):
        def main_absolute(mod, outside):
            (mod / "main.lua").unlink()
            (mod / "main.lua").symlink_to(outside / "key.lua")
        def script_relative(mod, outside):
            (mod / "scripts").mkdir()
            (mod / "scripts" / "x.lua").symlink_to(Path("..") / ".." / ".." / "secret" / "key.lua")
        def linked_folder(mod, outside):
            (mod / "scripts").symlink_to(outside)
        for make, said in ((main_absolute, "main.lua is a symbolic link"),
                           (script_relative, "scripts/x.lua is a symbolic link"),
                           (linked_folder, "scripts is a symbolic link")):
            with self.subTest(make.__name__):
                self.link_case(make)
                with self.assertRaisesRegex(build.PackError, re.escape(said)):
                    self.run_build()
                self.assertFalse((self.out / "features" / "files" / "example.escort-0.3.0.feature.zip").exists())

    def test_a_link_in_its_own_folder_or_the_pack_stops_the_build_too(self):
        (self.d / "features" / "escort" / "README.md").unlink()
        (self.d / "features" / "escort" / "README.md").symlink_to(self.d / "check.log")
        self.write_sources(features=[self.entry()])
        with self.assertRaisesRegex(build.PackError, "README.md is a symbolic link"):
            self.run_build()

    def test_without_oss_pack_a_plain_build_skips_the_candidates_and_says_so(self):
        (self.sigs / "example.escort-0.3.0.feature.sig").unlink()
        self.write_sources(features=[], keys=[], candidates=[self.entry()])
        err = io.StringIO()
        with unittest.mock.patch("sys.stderr", err):
            self.run_build(oss_pack=NO_OSS_PACK)
        self.assertIn("1 feature candidate(s) not built or checked: no oss-pack", err.getvalue())
        self.assertEqual(self.catalogue()["features"], [], "the site is built as before")
        self.assertFalse(self.log.exists(), "nothing was checked")
        with self.assertRaisesRegex(build.PackError, "the feature bundles need oss-pack"):
            self.run_build(oss_pack=NO_OSS_PACK, require_oss_pack=True)

    def test_the_command_line_flag_requires_oss_pack(self):
        self.write_sources(features=[], keys=[], candidates=[self.entry()])
        seen = {}
        with unittest.mock.patch.object(build, "build", lambda *a, **kw: seen.update(kw) or []), \
                unittest.mock.patch("sys.stdout", io.StringIO()):
            build.main(["--out", str(self.out), "--require-oss-pack"])
        self.assertTrue(seen["require_oss_pack"])

    def test_the_one_repository_form_keeps_its_paths_inside_too(self):
        e = {"name": "x", "repo": "https://example.org/fixture", "rev": REV, "folder": "features/../features/tag-run"}
        self.write_sources(features=[e])
        with self.assertRaisesRegex(build.PackError, "is not a plain relative path"):
            self.run_build()

    def test_candidates_are_built_and_checked_but_published_only_unsigned(self):
        (self.sigs / "example.escort-0.3.0.feature.sig").unlink()
        self.write_sources(features=[], keys=[], candidates=[self.entry()])
        self.run_build()
        self.assertEqual(self.catalogue()["features"], [], "not published without a signature")
        self.assertFalse(list((self.out / "features" / "files").iterdir()))
        self.assertIn("check", self.log.read_text(), "but built and checked")
        self.assertNotIn("--sig", self.log.read_text())
        self.run_build(unsigned=True)
        self.assertEqual([f["id"] for f in self.catalogue()["features"]], ["example.escort"], "an --unsigned build, to sign it")

    def test_a_candidate_that_fails_its_check_stops_the_build(self):
        os.environ["FAKE_CHECK_FAILS"] = "1"
        self.write_sources(features=[], keys=[], candidates=[self.entry()])
        with self.assertRaisesRegex(build.PackError, "does not compile"):
            self.run_build()



class PackOnly(Fixture):
    """A published pack no listed feature carries is built as a pack-only candidate (feature-bundle 0.3.0)."""

    SIG = "test.hello-1.2.3.feature.sig"

    def no_features(self, **kw):
        self.write_sources(features=[], **kw)

    def bundle_text(self, name):
        with zipfile.ZipFile(self.out / "features/files" / name) as z:
            return {n: z.read(n) if n.endswith(".zip") else z.read(n).decode() for n in z.namelist()}

    def test_a_pack_no_feature_carries_is_built_and_checked_but_not_published_unsigned(self):
        self.no_features()
        self.run_build()
        self.assertIn("check " + str(self.d / "c" / "pack-only-candidates" / "test.hello-1.2.3.feature.zip"),
                      self.log.read_text(), "built and checked, like any candidate")
        self.assertEqual(self.catalogue()["features"], [], "no .sig: not published")
        pack = self.page("packs/test.hello/index.html")
        self.assertNotIn("data-add-feature", pack)
        self.assertIn("This pack is not in a signed bundle yet", pack)
        self.assertIn('href="/packs/files/', pack, "the zip download stays")

    def test_a_pack_a_feature_carries_gets_no_candidate(self):
        self.run_build()
        self.assertNotIn("test.hello-1.2.3.feature.zip", self.log.read_text())
        self.assertFalse((self.d / "c" / "pack-only-candidates").exists())
        self.assertEqual([e["id"] for e in self.catalogue()["features"]], ["example.tag-run"])

    def test_a_pack_a_candidate_carries_gets_no_pack_only_one(self):
        (self.sigs / "example.tag-run-0.3.0.feature.sig").unlink()
        self.write_sources(features=[], candidates=[
            {"name": "fixture features", "repo": "https://example.org/fixture", "rev": REV,
             "folder": "features/tag-run", "pack": "examples/hello.zip"}])
        self.run_build()
        self.assertNotIn("test.hello-1.2.3.feature.zip", self.log.read_text())

    def test_the_generated_bundle_is_the_pack_alone_from_its_manifest(self):
        self.no_features()
        self.run_build(unsigned=True)
        files = self.bundle_text("test.hello-1.2.3.feature.zip")
        self.assertEqual(sorted(files), ["README.md", "feature.toml", "pack/test.hello-1.2.3.zip"])
        ft = tomllib.loads(files["feature.toml"])
        self.assertEqual({k: ft[k] for k in ("id", "version", "name", "summary", "license", "authors")},
                         {"id": "test.hello", "version": "1.2.3", "name": "Hello", "summary": "Says hello.",
                          "license": "MIT", "authors": ["Someone"]})
        self.assertNotIn("module", ft)
        self.assertNotIn("requires", ft, "no module, so an empty [requires] server and no server_api")
        self.assertEqual(files["README.md"], "# Hello\n\nSays hello.\n", "the pack has no README of its own")
        [e] = self.catalogue()["features"]
        self.assertIsNone(e["module"])
        self.assertEqual(e["pack"]["id"], "test.hello")

    def test_the_pack_readme_is_the_bundle_readme(self):
        make_zip(self.src / "examples" / "hello.zip", {"README.md": b"# Hello\n\nIt says hello, loudly.\n"})
        self.no_features()
        self.run_build(unsigned=True)
        self.assertEqual(self.bundle_text("test.hello-1.2.3.feature.zip")["README.md"],
                         "# Hello\n\nIt says hello, loudly.\n")

    def test_two_builds_make_the_same_bytes(self):
        self.no_features()
        self.run_build(unsigned=True)
        first = (self.out / "features/files/test.hello-1.2.3.feature.zip").read_bytes()
        [e1] = self.catalogue()["features"]
        self.run_build(unsigned=True)
        self.assertEqual((self.out / "features/files/test.hello-1.2.3.feature.zip").read_bytes(), first)
        [e2] = self.catalogue()["features"]
        self.assertEqual(e1["sha256"], e2["sha256"])
        self.assertEqual(e1["sha256"], hashlib.sha256(first).hexdigest())

    def test_an_unsigned_build_publishes_it_so_sign_features_can_sign_it(self):
        self.no_features()
        self.run_build(unsigned=True)
        [e] = self.catalogue()["features"]
        self.assertEqual((e["id"], e["signature"]), ("test.hello", ""))

    def test_a_signed_candidate_is_published_and_its_pack_gets_add_to_my_zone(self):
        (self.sigs / self.SIG).write_text(sig_text())
        self.no_features()
        self.run_build()
        [e] = self.catalogue()["features"]
        self.assertEqual((e["id"], e["signature"], e["publisher_key"]), ("test.hello", sig_text(), KEY))
        self.assertIn(f"--sig {self.sigs / self.SIG} --trust {KEY}", self.log.read_text())
        self.assertEqual(self.page("features/files/" + self.SIG), sig_text())
        self.assertIn("data-add-feature", self.page("packs/test.hello/index.html"))
        self.assertIn("data-add-feature", self.page("bundles/test.hello/index.html"))

    def test_a_signature_by_another_key_stops_the_build(self):
        (self.sigs / self.SIG).write_text(sig_text(OTHER_KEY))
        self.no_features()
        with self.assertRaisesRegex(build.PackError, "signature_rejected"):
            self.run_build()

    def test_a_feature_with_the_pack_id_that_does_not_carry_it_stops_the_build(self):
        self.feature_toml.write_text(FEATURE_TOML.replace('id = "example.tag-run"', 'id = "test.hello"'))
        (self.sigs / "test.hello-0.3.0.feature.sig").write_text(sig_text())
        self.write_sources(features=[{"name": "fixture features", "repo": "https://example.org/fixture",
                                      "rev": REV, "folder": "features/tag-run"}])
        with self.assertRaisesRegex(build.PackError, "pack test.hello: no listed feature carries it, and its "
                                    "pack-only feature would take the id test.hello"):
            self.run_build()

    def test_a_manifest_that_cannot_make_a_feature_stops_the_build(self):
        make_zip(self.src / "examples" / "hello.zip", {}, man=manifest({}, name=json.dumps("N" * 65)))
        self.no_features()
        with self.assertRaisesRegex(build.PackError, "pack test.hello: its pack-only feature needs a name of 1 "
                                    "to 64 characters; the pack's is 65"):
            self.run_build()

    def test_a_long_description_makes_a_short_summary_and_stays_whole_in_the_readme(self):
        long = "Plays music. " + "Every arena gets its own tune, " * 8 + "and it fades."
        make_zip(self.src / "examples" / "hello.zip", {}, man=manifest({}, description=json.dumps(long)))
        self.no_features()
        self.run_build(unsigned=True)
        files = self.bundle_text("test.hello-1.2.3.feature.zip")
        self.assertEqual(tomllib.loads(files["feature.toml"])["summary"], "Plays music.")
        self.assertIn("and it fades.", files["README.md"])

    def test_one_line_summary(self):
        s = build.one_line_summary
        self.assertEqual(s("Short  and\n plain."), "Short and plain.")
        self.assertEqual(s("First. " + "y" * 300), "First.")
        cut = s("word " * 60)
        self.assertTrue(cut.endswith("word…") and len(cut) <= 200, cut)
        self.assertEqual(len(s("z" * 300)), 200)

    def test_without_oss_pack_it_says_so_and_builds(self):
        self.no_features(keys=[])
        err = io.StringIO()
        with unittest.mock.patch("sys.stderr", err):
            self.run_build(oss_pack=NO_OSS_PACK)
        self.assertIn("pack-only feature candidates were not built or checked: no oss-pack", err.getvalue())
        self.assertIn("add-zone-none", self.page("packs/test.hello/index.html"))

    def test_the_static_build_holds_nothing_about_a_person(self):
        (self.sigs / self.SIG).write_text(sig_text())
        self.no_features()
        self.run_build()
        page = self.page("packs/test.hello/index.html")
        for word in ("zone_name", "account", "@"):
            self.assertNotIn(word, re.sub(r"<script.*?</script>", "", page, flags=re.S).split("<main", 1)[-1]
                             .split("</main>")[0].replace("data-add-feature", ""))


class SamePackAsPublished(unittest.TestCase):
    """A bundle carrying a pack the site also publishes must carry that very pack."""

    def feature(self, version="1.0.0", sha="a" * 64, pack_id="foundation.voice-menu"):
        return types.SimpleNamespace(feature_id="foundation.voice-menu", version="1.0.0",
                                     pack={"id": pack_id, "version": version, "sha256": sha})

    def test_the_same_pack_passes(self):
        published = [types.SimpleNamespace(pack_id="foundation.voice-menu", version="1.0.0", sha256="a" * 64)]
        build.same_packs_as_published([self.feature()], published)
        build.same_packs_as_published([self.feature(pack_id="example.other", sha="b" * 64)], published)
        build.same_packs_as_published([types.SimpleNamespace(feature_id="x", version="1.0.0", pack=None)], published)

    def test_other_bytes_or_another_version_stop_the_build(self):
        published = [types.SimpleNamespace(pack_id="foundation.voice-menu", version="1.0.0", sha256="a" * 64)]
        for f in (self.feature(sha="b" * 64), self.feature(version="1.0.1")):
            with self.assertRaisesRegex(build.PackError, "is not the one the site publishes"):
                build.same_packs_as_published([f], published)

    def test_the_sources_pin_the_voice_menu_to_the_published_zip(self):
        conf = tomllib.loads((Path(build.__file__).parent / "sources.toml").read_text("utf-8"))
        [shipped] = [s for s in conf["pack_source"] if "voice-menu" in s.get("packs", [])]
        [entry] = [e for e in conf["features"]
                   if e["folder"] == "features/voice-menu"]
        self.assertEqual((entry["pack"]["repo"], entry["pack"]["rev"], entry["pack"]["path"]),
                         (shipped["repo"], shipped["rev"], f"{shipped['path']}/voice-menu.zip"))


class FeaturesList(unittest.TestCase):
    """/features/ (website#198): a preview per feature in place of its version, no sources list."""

    def feature(self, fid, pack_id=None):
        pack = {"id": pack_id, "version": "1.0.0", "sha256": "a" * 64, "cosmetic": False, "name": "P", "size": 2048,
                "api_version": 2} if pack_id else None
        return build.Feature(feature_id=fid, version="9.8.7", name=fid, summary="s", license="MIT", authors=[],
                             homepage="", zip_name=f"{fid}-9.8.7.feature.zip", size=1, sha256="0" * 64,
                             module={"id": "m", "version": "1.0.0", "api": 1}, pack=pack,
                             requires={"server_api": None, "client_api": None, "server": [], "features": []},
                             uses={"ledger": None, "store": "none", "scope": ["zone"]})

    def test_the_preview_is_the_pack_then_the_mode_picture_then_the_plain_one(self):
        carried = types.SimpleNamespace(pack_id="example.hud")
        old = build.preview_canvas
        build.preview_canvas = lambda p, cls="thumb", large=False: f'<canvas class="thumb" data-for="{p.pack_id}"></canvas>'
        try:
            packs = {"example.hud": carried}
            self.assertIn('data-for="example.hud"', build.feature_preview(self.feature("foundation.ctf", "example.hud"), packs))
            self.assertIn('src="/static/modes/ctf.svg"', build.feature_preview(self.feature("foundation.ctf", "example.unlisted"), packs))
            self.assertIn('src="/static/modes/duel.svg"', build.feature_preview(self.feature("foundation.duel"), packs))
            self.assertIn('src="/static/modes/mode.svg"', build.feature_preview(self.feature("example.shop"), packs))
        finally:
            build.preview_canvas = old
        for name in build.MODE_PICTURES.values():
            self.assertTrue((Path(build.__file__).parent / "static" / "modes" / f"{name}.svg").is_file(), name)

    def test_the_list_has_no_versions_and_no_sources(self):
        body = build.features_body([self.feature("foundation.duel"), self.feature("example.shop")], [])
        self.assertNotIn("9.8.7", body)
        self.assertNotIn("Version", body)
        self.assertNotIn("Built from", body)
        self.assertEqual(body.count('class="thumb'), 2)
        self.assertIn("signed by the Foundation", body)
        self.assertIn('href="/features/features.json"', body)

    def test_the_page_says_what_a_feature_is_and_drops_the_rail(self):
        page = (Path(build.__file__).parent / "templates" / "features.html").read_text("utf-8")
        self.assertIn("is what players download and see", page)
        self.assertIn("A bundle is a server module and its pack, signed and installed on a zone together", page)
        self.assertNotIn("How a feature gets listed", page)


if __name__ == "__main__":
    unittest.main()


class BundleWord(unittest.TestCase):
    """website#206: players and owners read "bundle" for a server module and its pack. "Feature" is left
    only in machine names the spec owns (features.json, feature.toml, install_feature, [Features]) and in
    its everyday sense, as on the Download page."""

    WORD = re.compile(r"(?<![\w.\-/=#\[:@$])[Ff]eatures?(?![\w\-/=\]:(])(?!\.\w)")
    EVERYDAY = ("gets their new features when you join",)

    def test_no_page_text_says_feature(self):
        for t in ("features.html", "feature.html", "home.html", "wormhole.html", "whats-new.html", "download.html"):
            text = re.sub(r"<[^>]+>", " ", (build.ROOT / "templates" / t).read_text("utf-8"))
            for ok in self.EVERYDAY:
                text = text.replace(ok, "")
            self.assertIsNone(self.WORD.search(text), f"{t}: {self.WORD.search(text) and text[max(0, self.WORD.search(text).start() - 60):self.WORD.search(text).end() + 20]}")

    @staticmethod
    def js_text(src: str):
        """The text of each string literal in `src`: '...', "..." and the literal parts of `...` (a
        template's ${...} is code, read as code). Comments and regex literals are skipped."""
        i, n, prev = 0, len(src), ""
        while i < n:
            c = src[i]
            if src.startswith("//", i):
                i = src.find("\n", i) % (n + 1) if src.find("\n", i) >= 0 else n
                continue
            if src.startswith("/*", i):
                j = src.find("*/", i + 2)
                i = n if j < 0 else j + 2
                continue
            if c == "/" and (prev in "(,=:[!&|?{};+-*%<>~^" or prev in ("", "return", "typeof", "case")):
                j, cls = i + 1, False
                while j < n and src[j] != "\n":
                    if src[j] == "\\":
                        j += 2
                        continue
                    if src[j] == "[":
                        cls = True
                    elif src[j] == "]":
                        cls = False
                    elif src[j] == "/" and not cls:
                        break
                    j += 1
                i, prev = j + 1, "/"
                continue
            if c in "'\"":
                j = i + 1
                while j < n and src[j] != c:
                    j += 2 if src[j] == "\\" else 1
                yield src[i + 1:j]
                i, prev = j + 1, c
                continue
            if c == "`":
                j, buf = i + 1, []
                while j < n and src[j] != "`":
                    if src[j] == "\\":
                        buf.append(src[j:j + 2])
                        j += 2
                        continue
                    if src.startswith("${", j):
                        depth, k = 1, j + 2
                        while k < n and depth:
                            if src[k] in "'\"`":
                                q, k = src[k], k + 1
                                while k < n and src[k] != q:
                                    k += 2 if src[k] == "\\" else 1
                            elif src[k] == "{":
                                depth += 1
                            elif src[k] == "}":
                                depth -= 1
                            k += 1
                        yield from BundleWord.js_text(src[j + 2:k - 1])
                        buf.append(" ")
                        j = k
                        continue
                    buf.append(src[j])
                    j += 1
                yield "".join(buf)
                i, prev = j + 1, "`"
                continue
            if c.isalnum() or c in "_$":
                m = re.match(r"[\w$]+", src[i:])
                prev = m.group(0) if m.group(0) in ("return", "typeof", "case") else "a"
                i += len(m.group(0))
                continue
            if not c.isspace():
                prev = c
            i += 1

    def test_no_script_message_says_feature(self):
        for js in ("zones.js", "zone-features.js", "zone-owner-features.js", "zone-arenas.js", "add-to-zone.js",
                   "mode-wizard.js", "zone-owner.js", "foundry.js", "armory.js", "armory-api.js", "arena-controls.js"):
            seen = 0
            for t in self.js_text((build.ROOT / "static" / js).read_text("utf-8")):
                seen += 1
                if not (" " in t or t[:1].isupper()) or re.search(r"""["']\s*:""", t):
                    continue
                self.assertIsNone(self.WORD.search(t), f"{js}: {t[:120]!r}")
            self.assertGreater(seen, 5, f"{js}: the strings were read")

    def test_the_script_check_would_catch_one(self):
        src = 'const a = /it\'s/; el("p", "hint", `Add a feature to ${x}`); // a feature here is fine'
        found = [t for t in self.js_text(src) if self.WORD.search(t)]
        self.assertEqual(found, ["Add a feature to  "])



class PackSignatureBeside(unittest.TestCase):
    """website#519: the pack's signature a bundle carries is published beside it, once per pack."""

    def feature(self, fid, text):
        f = FeaturesList.feature(self, fid, pack_id="example.hud")
        f.pack_signature = text
        return f

    def test_written_once_and_a_different_second_one_stops(self):
        with tempfile.TemporaryDirectory() as t:
            files = Path(t)
            build.publish_pack_signature(files, self.feature("example.a", "pack-signature one\n"))
            self.assertEqual((files / "example.hud-1.0.0.pack.sig").read_text(), "pack-signature one\n")
            build.publish_pack_signature(files, self.feature("example.b", "pack-signature one\n"))
            build.publish_pack_signature(files, self.feature("example.c", ""))
            with self.assertRaisesRegex(build.PackError, r"different pack signatures for example\.hud-1\.0\.0\.pack\.sig"):
                build.publish_pack_signature(files, self.feature("example.d", "pack-signature two\n"))
            self.assertEqual(sorted(p.name for p in files.iterdir()), ["example.hud-1.0.0.pack.sig"])


class OssPackErrors(unittest.TestCase):
    """website#562: an oss-pack failure is reported by its error line, the one ending with its [code]."""

    def fake(self, d: Path, said: str) -> str:
        tool = d / "oss-pack"
        tool.write_text("#!/bin/sh\ncat >&2 <<'EOF'\n" + said + "EOF\nexit 1\n")
        tool.chmod(0o755)
        return str(tool)

    def said(self, text: str) -> str:
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(build.PackError) as e:
                build.run_oss_pack(self.fake(Path(t), text), ["feature", "check", "x"], "x: oss-pack feature check")
        return str(e.exception)

    def test_the_coded_line_wins_over_a_hint_that_names_a_table(self):
        self.assertEqual(self.said("error: feature.toml: store \"x\" is not allowed. [bad_uses]\n"
                                   "  hint: see [uses] in the page; store takes [uses]\n"),
                         'x: oss-pack feature check: error: feature.toml: store "x" is not allowed. [bad_uses]')

    def test_without_a_coded_line_the_last_line(self):
        self.assertEqual(self.said("error: something went wrong\n  try again with [uses]\n"),
                         "x: oss-pack feature check: try again with [uses]")


class SignNotice(unittest.TestCase):
    """website#562: build.py --sign says the build it leaves is unsigned."""

    def test_it_says_to_build_again_before_deploying(self):
        out = io.StringIO()
        with mock.patch.object(build, "sign_bundles", return_value=["a-1.0.0.feature.sig"]), \
                contextlib.redirect_stdout(out):
            code = build.main(["--out", "built", "--sign", "k.key", "--sign-to", "sigs"])
        self.assertEqual(code, 0)
        self.assertIn("built is an --unsigned build, for signing only: build the site again "
                      "(python3 build.py) before deploying it", out.getvalue())
