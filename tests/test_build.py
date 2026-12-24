"""Tests for build.py. Run: python3 -m unittest discover -s tests -v"""

import hashlib
import os
import struct
import json
import re
import sys
import tempfile
import textwrap
import unittest
from unittest import mock
from types import SimpleNamespace
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

SOURCE_TOML = """
[[pack_source]]
name = "fixture"
repo = "https://example.org/fixture"
rev = "0123456789abcdef0123456789abcdef01234567"
path = "examples"
readme = "examples/README.md"
"""

# build.build's oss_pack= wins over OSS_PACK and the PATH, so a build handed this path that does not
# exist finds no oss-pack whatever the environment holds, and skips the pack-only and candidate steps
# as it does when oss-pack is genuinely absent. The tests that want no oss-pack pass this, so they do
# not depend on the PATH or on OSS_PACK; the tests that want oss-pack pass its path or put it on PATH.
NO_OSS_PACK = "/nonexistent/oss-pack"


def manifest(files, **over):
    fields = {
        "pack_id": '"test.hello"',
        "version": '"1.2.3"',
        "api_version": "1",
        "name": '"Hello"',
        "description": '"Says hello."',
        "authors": '["Someone"]',
        "license": '"MIT"',
    }
    fields.update(over)
    lines = [f"{k} = {v}" for k, v in fields.items() if v is not None]
    if files is not None:
        lines.append("[files]")
        lines += [f'"{p}" = "{h}"' for p, h in files.items()]
    return "\n".join(lines) + "\n"


def make_zip(path, files, man=None, extra=None):
    """files: pack path -> bytes. The manifest lists them with correct hashes unless `man` is given."""
    if man is None:
        man = manifest({p: hashlib.sha256(b).hexdigest() for p, b in files.items()})
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("manifest.toml", man)
        for p, b in {**files, **(extra or {})}.items():
            z.writestr(p, b)


class ReadPack(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def zip(self, *a, **k):
        p = self.dir / "p.zip"
        make_zip(p, *a, **k)
        return p

    def test_good_pack(self):
        p = build.read_pack(self.zip({"scripts/main.lua": b"print(1)", "sounds/a.wav": b"RIFF",
                                      "assets/s.png": b"png"},
                                     man=None))
        self.assertEqual(p.pack_id, "test.hello")
        self.assertEqual(p.version, "1.2.3")
        self.assertEqual(p.scripts, ["scripts/main.lua"])
        self.assertEqual(p.sounds, ["sounds/a.wav"])
        self.assertEqual(p.assets, ["assets/s.png"])
        self.assertEqual(p.sha256, hashlib.sha256((self.dir / "p.zip").read_bytes()).hexdigest())
        self.assertEqual(p.download, "test.hello-1.2.3.zip")

    def test_hash_mismatch(self):
        man = manifest({"scripts/main.lua": "0" * 64})
        with self.assertRaisesRegex(build.PackError, "does not match its hash"):
            build.read_pack(self.zip({"scripts/main.lua": b"x"}, man=man))

    def test_file_not_listed(self):
        with self.assertRaisesRegex(build.PackError, "not listed in \\[files\\]"):
            build.read_pack(self.zip({"scripts/main.lua": b"x"}, extra={"sounds/b.wav": b"y"}))

    def test_file_missing(self):
        man = manifest({"scripts/main.lua": hashlib.sha256(b"x").hexdigest(),
                        "sounds/gone.wav": "1" * 64})
        with self.assertRaisesRegex(build.PackError, "missing"):
            build.read_pack(self.zip({"scripts/main.lua": b"x"}, man=man))

    def test_no_files_table(self):
        with self.assertRaisesRegex(build.PackError, "no \\[files\\]"):
            build.read_pack(self.zip({}, man=manifest(None)))

    def test_required_fields(self):
        for key in ("pack_id", "version", "api_version", "name"):
            with self.subTest(key=key):
                with self.assertRaisesRegex(build.PackError, f"no {key}"):
                    build.read_pack(self.zip({}, man=manifest({}, **{key: None})))

    def test_bad_values(self):
        cases = {"pack_id": '"Bad Id"', "version": '"1.0"', "api_version": '"1"', "authors": '"x"'}
        for key, val in cases.items():
            with self.subTest(key=key):
                with self.assertRaises(build.PackError):
                    build.read_pack(self.zip({}, man=manifest({}, **{key: val})))

    def test_not_a_zip(self):
        p = self.dir / "p.zip"
        p.write_bytes(b"nope")
        with self.assertRaisesRegex(build.PackError, "not a zip"):
            build.read_pack(p)


class Blurbs(unittest.TestCase):
    def test_bullets_and_continuations(self):
        text = "intro\n\n- **Hello**: says\n  hello `twice`.\n- **Other**: x\n\nAll packs are fine.\n"
        self.assertEqual(build.readme_blurbs(text), {"Hello": "says hello `twice`.", "Other": "x"})

    def test_inline_md_escapes(self):
        self.assertEqual(build.inline_md("a <b> `c<d>` [e](f.md)"),
                         "a &lt;b&gt; <code>c&lt;d&gt;</code> e")


class FeatureHistory(unittest.TestCase):
    def test_large_looks_are_dropped_oldest_first(self):
        found = []
        for i in range(build.MAX_OLDER_VERSIONS + 1):
            f = SimpleNamespace(feature_id="demo", name="Demo", version=f"1.0.{i}",
                                module=None, migrate=[], owner=None, pack_settings=None,
                                variant_images={}, look={"variants": [{"name": "x" * 8192}]})
            found.append((f, Path(f.version)))
        newest_look = f.look
        (newest, _), = build.newest_with_history(found)
        self.assertIs(newest.look, newest_look)
        self.assertEqual(len(newest.versions), build.MAX_OLDER_VERSIONS)
        self.assertLessEqual(len(json.dumps(newest.versions).encode()), build.MAX_VERSIONS_JSON)
        self.assertNotIn("look", newest.versions["1.0.0"])
        self.assertIn("look", newest.versions[found[-2][0].version])

    def test_variant_stills_refuse_dot_ids(self):
        with tempfile.TemporaryDirectory() as tmp:
            for fid in ("..", ".x"):
                images = {f"/static/shots/variants/{fid}/a.png": b""}
                f = SimpleNamespace(feature_id=fid, variant_images=images)
                with self.subTest(fid=fid), self.assertRaisesRegex(build.PackError, "starts with a dot"):
                    build.write_variant_stills(f, Path(tmp))


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.src = d / "src"
        ex = self.src / "examples"
        (ex / "hello").mkdir(parents=True)
        self.evil = '<script>alert(1)</script>'
        man = manifest({}, name=f'"Hello {self.evil}"', description='"Desc & \\"quotes\\""')
        make_zip(ex / "hello.zip", {}, man=man)
        (ex / "README.md").write_text(f"- **Hello {self.evil}**: does `x` <b>bold</b>.\n")
        self.sources = d / "sources.toml"
        self.sources.write_text(SOURCE_TOML)
        self.out = d / "dist"

    def tearDown(self):
        self.tmp.cleanup()

    def run_build(self):
        return build.build(self.out, local=self.src, sources_file=self.sources, cache=self.out.parent / "c",
                           releases={}, oss_pack=NO_OSS_PACK)

    def test_pages_and_download(self):
        packs = self.run_build()
        self.assertEqual([p.pack_id for p in packs], ["test.hello"])
        for page in ("index.html", "packs/index.html", "packs/test.hello/index.html", "docs/index.html",
                     "404.html", "create/index.html", "create/templates.json", "create/api.json",
                     "static/site.css", "static/site.js", "packs/files/test.hello-1.2.3.zip"):
            self.assertTrue((self.out / page).exists(), page)
        self.assertEqual((self.out / "packs/files/test.hello-1.2.3.zip").read_bytes(),
                         (self.src / "examples/hello.zip").read_bytes())
        data = json.loads((self.out / "packs/packs.json").read_text())
        self.assertEqual(data["packs"][0]["download"], "/packs/files/test.hello-1.2.3.zip")
        self.assertTrue(data["packs"][0]["source"].endswith("/tree/" + "0123456789abcdef0123456789abcdef01234567"
                                                            + "/examples/hello"))

    def test_text_is_escaped(self):
        self.run_build()
        # home shows only the packs it picks (test_home_leads_with_the_creator...), so not test.hello
        for name in ("packs/index.html", "packs/test.hello/index.html"):
            with self.subTest(page=name):
                page = (self.out / name).read_text()
                self.assertNotIn(self.evil, page)
                self.assertNotIn("<b>bold</b>", page)
                self.assertIn("&lt;script&gt;", page)
                self.assertIn("Desc &amp; &quot;quotes&quot;", page)
        # the README blurb (with its `code`) is shown on the pack's own page
        self.assertIn("<code>x</code>", (self.out / "packs/test.hello/index.html").read_text())

    def test_pack_page_and_rows(self):
        self.run_build()
        page = (self.out / "packs/test.hello/index.html").read_text()
        self.assertIn('href="/packs/files/test.hello-1.2.3.zip" download', page)
        self.assertIn('href="/packs/test.hello/"', (self.out / "packs/index.html").read_text())
        self.assertIn('aria-current="page"', page)

    def test_home_features_wormhole_once(self):
        # Its links come from the one constant, so the move to its own domain is a one-line change:
        # the hero's "Play in Wormhole" (website#137) and the door's Play button.
        self.run_build()
        home = (self.out / "index.html").read_text()
        self.assertEqual(home.count(f'href="{build.WORMHOLE_URL}"'), 2)
        self.assertIn("Create an arena on Wormhole", home)
        self.assertIn(f"wormhole.<wbr>subspacefoundation.<wbr>com:{build.WORMHOLE_PORT}</code>", home)
        self.assertIn(f'data-copy="wormhole.subspacefoundation.com:{build.WORMHOLE_PORT}"', home)
        self.assertEqual((build.ROOT / "templates/home.html").read_text().count("wormhole.subspace"), 0)
        self.assertTrue((self.out / "static/art/wormhole.png").is_file())
        self.assertIn("graphics belong to their authors", home)

    def test_create_page_lists_the_tools_as_equals(self):
        # The zone-neutral creator tools, titles only; the pack creator is one of them, below the row.
        # The arena tools are the picker's: no /arena/me tile sits under the generic tools.
        self.run_build()
        create = (self.out / "create/index.html").read_text()
        at = create.index('class="board create-tools"')
        row = create[at:create.index("</nav>", at)]
        for href, title in (("#pack", "Pack creator"), ("/create/map/", "Map editor"), ("/create/tiles/", "Tileset")):
            self.assertIn(f'<a href="{href}"><b>{title}</b>', row, title)
        self.assertNotIn("/arena/me", row)
        self.assertNotIn("<small>", row)
        self.assertNotIn("Sign in</span>", row)
        self.assertIn('<h1 class="h1">Create</h1>', create)
        self.assertIn('id="pack"', create)
        self.assertLess(at + len(row), create.index("<h2 class=\"h2\">Pack creator</h2>"))
        self.assertIn('<a class="home-h-link" href="/create/">Creator suite</a>', (self.out / "index.html").read_text())

    def test_create_build_an_arena_picks_the_zone(self):
        # "Build an arena" sits near the top, above the tools and the pack creator, and offers each zone
        # with one plain line of what you can do there.
        self.run_build()
        create = (self.out / "create/index.html").read_text()
        at = create.index('id="build-arena"')
        sec = create[at:create.index("</section>", at)]
        self.assertLess(create.index('<h1 class="h1">Create</h1>'), at)
        self.assertLess(at, create.index('class="board create-tools"'))
        self.assertLess(at, create.index('id="pack"'))
        self.assertIn(">Build an arena</h2>", sec)
        choices = re.findall(r'<a class="zone-choice-link" href="([^"]+)" data-zone="(\w+)"[^>]*>(.*?)</a>', sec, re.S)
        self.assertEqual([(h, z) for h, z, _ in choices],
                         [("/my-arenas/#zone-name=Wormhole", "wormhole"), ("/arena/me#overview", "dare")])
        wormhole, dare = choices[0][2], choices[1][2]
        self.assertIn("signed bundle catalogue", wormhole)
        self.assertIn("own game-mode creator", dare)
        for _, _, body in choices:
            self.assertEqual(body.count('class="zone-choice-what"'), 1)
        self.assertIn(f'href="{build.WORMHOLE_PAGE}">About Wormhole</a>', sec)
        self.assertEqual(sec.count("Sign in</span>"), 1)
        # Only the picker names zones: the rest of the page stays zone-neutral.
        rest = create[:at] + create[create.index("</section>", at):]
        for zone in ("Wormhole", "Dare"):
            self.assertNotIn(zone, rest)

    def test_picker_asks_my_zones_for_wormhole_by_name(self):
        # The zone id lives only in the site service, so the link names the zone and My zones finds it.
        self.run_build()
        create = (self.out / "create/index.html").read_text()
        self.assertIn('href="/my-arenas/#zone-name=Wormhole" data-zone="wormhole" data-your-arena="Wormhole"', create)
        # signed in with an open arena there, the choice turns to "Edit your arena" (zone-page.js markPicker)
        site = (self.out / "static/site.js").read_text()
        self.assertIn('if (pilot && $("[data-your-arena]"))', site)
        self.assertIn("m.markPicker(document)", site)
        page = (self.out / "zones/wormhole/index.html").read_text()
        self.assertIn('href="/my-arenas/#zone-name=Wormhole">Build an arena here</a>', page)
        self.assertEqual((build.ROOT / "build.py").read_text().count('"Wormhole"'), 1, "one constant")

    def test_wormhole_page(self):
        # What the zone is, its open arenas, its rules for arenas, and how to join.
        self.run_build()
        page = (self.out / "zones/wormhole/index.html").read_text()
        self.assertIn("<title>Wormhole · Foundation</title>", page)
        self.assertIn('class="wormhole-logo zone-logo"', page)
        self.assertIn("The Foundation's open zone", page)
        # its open arenas: the arena directory, filtered to the zone, read in the browser
        self.assertIn('data-zone-page data-zone-name="Wormhole"', page)
        self.assertIn('id="zp-list"', page)
        # your own arena first, for a signed-in player; hidden (the page as it was) when signed out
        self.assertIn('<section class="set-sec zone-sec zone-yours" id="zp-yours" aria-labelledby="zone-yours-h" hidden>', page)
        self.assertLess(page.index('id="zp-yours"'), page.index('id="zp-list"'))
        self.assertIn('data-owned="/my-arenas/#zone-name=Wormhole"', page)
        self.assertIn('import("/static/zone-page.js")', (self.out / "static/site.js").read_text())
        self.assertIn('href="/arenas/">Arena directory', page)
        self.assertTrue((self.out / "static/zone-page.js").is_file())
        # the rules and limits
        for rule in ("One arena per player.", "Approved automatically.", "Staff can suspend."):
            self.assertIn(f"<b>{rule}</b>", page)
        # how to join: in the browser, or download a client and connect to the address
        self.assertGreaterEqual(page.count(f'href="{build.WORMHOLE_URL}"'), 2)
        self.assertIn('href="/download/">Download</a>', page)
        self.assertIn(f'data-copy="wormhole.subspacefoundation.com:{build.WORMHOLE_PORT}"', page)
        # Not an account page: the Sign in key is not marked as the current page here.
        self.assertNotIn('acct-key" href="/sign-in/" aria-current', page)

    def test_home_links_the_featured_zone_to_its_page(self):
        self.run_build()
        home = (self.out / "index.html").read_text()
        self.assertEqual(home.count(f'href="{build.WORMHOLE_PAGE}"'), 1)
        self.assertIn(f'<a class="arrow-link" href="{build.WORMHOLE_PAGE}">About Wormhole', home)

    def test_wormhole_links_only_packs_listed_here(self):
        old = build.WORMHOLE_PACKS
        build.WORMHOLE_PACKS = ["hello", "lighting"]
        try:
            self.run_build()
        finally:
            build.WORMHOLE_PACKS = old
        home = (self.out / "index.html").read_text()
        self.assertIn('<dd><a class="link" href="/packs/test.hello/">', home)
        self.assertIn(", Lighting <span class=\"sub\">(no page here yet)</span></dd>", home)
        self.assertNotIn("/packs/lighting/", home)

    def test_no_check_claims_the_build_does_not_make(self):
        # The build checks the manifest and file hashes only, so no page shows the Verified mark.
        self.run_build()
        for page in self.out.rglob("*.html"):
            text = page.read_text()
            self.assertNotIn("Verified", text, page.name)
            self.assertNotIn("vblip", text, page.name)

    def test_ship_sheet_preview_is_the_packs_own_picture(self):
        png = b"\x89PNG fake"
        man = manifest({"assets/s.png": hashlib.sha256(png).hexdigest()}, pack_id='"test.ship"', name='"Ship"')
        man = man.replace("[files]", '[[ship_sheet]]\nid = 1\nasset = "assets/s.png"\n\n[files]')
        make_zip(self.src / "examples/ship.zip", {"assets/s.png": png}, man=man)
        self.run_build()
        self.assertEqual((self.out / "packs/test.ship/sheet.png").read_bytes(), png)
        self.assertIn('data-sheet="/packs/test.ship/sheet.png"', (self.out / "packs/test.ship/index.html").read_text())
        self.assertNotIn("data-sheet", (self.out / "packs/test.hello/index.html").read_text())

    def test_hero_is_the_recording(self):
        # Muted, looping, started by the script (so reduced motion and no-script keep the poster),
        # WebM first with an MP4 fallback, all the site's own files and small enough for a hero.
        self.run_build()
        home = (self.out / "index.html").read_text()
        video = re.search(r"<video[^>]*>", home).group(0)
        for attr in ("muted", "loop", "playsinline", 'preload="none"', 'poster="/static/hero/wormhole.jpg"'):
            self.assertIn(attr, video)
        self.assertNotIn("autoplay", video)
        self.assertLess(home.index("wormhole.webm"), home.index("wormhole.mp4"))
        for name, cap in (("wormhole.webm", 1_600_000), ("wormhole.mp4", 2_000_000), ("wormhole.jpg", 120_000)):
            f = self.out / "static/hero" / name
            self.assertTrue(f.is_file(), name)
            self.assertLess(f.stat().st_size, cap, name)
        self.assertNotIn('id="radar"', home)
        # the sections after the hero are one opaque layer that scrolls over it
        self.assertEqual(home.count('<div class="over-hero">'), 1)
        self.assertLess(home.index("</section>"), home.index('<div class="over-hero">'))
        css = (self.out / "static/site.css").read_text()
        self.assertRegex(css, r"\.hero-media \{[^}]*position: fixed")
        self.assertRegex(css, r"prefers-reduced-motion: reduce\) \{ \.hero-video \{ display: none")

    def test_hero_has_no_note_under_it(self):
        # the lead: no "Recorded in a copy of Wormhole" line; the recording stays as it is
        self.run_build()
        home = (self.out / "index.html").read_text()
        self.assertNotIn("sim-note", home)
        self.assertNotIn("Recorded in a copy", home)

    def test_hero_does_not_show_big_ship(self):
        self.assertNotIn("big-ship", build.HERO_PACKS)
        cuts = (build.ROOT / "tools/hero/make-hero.sh").read_text().split("CUTS=(", 1)[1].split(")", 1)[0]
        self.assertNotIn("bg2", cuts)

    def test_csp_allows_the_hero_video(self):
        snippet = (build.ROOT / "deploy/Caddyfile.snippet").read_text()
        csp = re.search(r'Content-Security-Policy "([^"]+)"', snippet).group(1)
        self.assertIn("media-src 'self'", csp)

    def test_create_csp_adds_wasm_unsafe_eval_and_nothing_else(self):
        snippet = (build.ROOT / "deploy/Caddyfile.snippet").read_text()
        site = re.search(r'header @site Content-Security-Policy "([^"]+)"', snippet).group(1)
        create = re.search(r'header @create Content-Security-Policy "([^"]+)"', snippet).group(1)
        self.assertIn("@site not path /create/*", snippet)
        self.assertIn("@create path /create/*", snippet)
        self.assertNotIn("wasm-unsafe-eval", site)
        self.assertEqual(create, site.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"))
        self.assertEqual(snippet.count("Content-Security-Policy"), 2)  # no third, broader one

    def test_client_web_is_copied_for_the_live_stage(self):
        d = Path(self.tmp.name)
        web = d / "web"
        (web / "pkg").mkdir(parents=True)
        (web / "pkg/oss_client.js").write_text('import { makeWasi } from "../wasi.mjs";\n')
        (web / "pkg/oss_client_bg.wasm").write_bytes(b"\0asm\1\0\0\0")
        for f in ("wasi.mjs", "LICENSE.txt", "ASSETS.md", "index.html", "play.mjs", "config.json"):
            (web / f).write_text(f)
        info = {"client": "oss-client", "commit": "a" * 40, "modified": False, "scripts": True}
        (web / "build.json").write_text(json.dumps(info))
        out = d / "client"
        self.assertEqual(build.copy_client_web(web, out)["commit"], "a" * 40)
        self.assertEqual(sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()),
                         ["ASSETS.md", "LICENSE.txt", "build.json", "pkg/oss_client.js", "pkg/oss_client_bg.wasm", "wasi.mjs"])
        for bad, msg in (({"scripts": False}, "--no-scripts"), ({"modified": True}, "clean commit"), ({"commit": "x"}, "clean commit")):
            (web / "build.json").write_text(json.dumps({**info, **bad}))
            with self.assertRaisesRegex(build.PackError, msg):
                build.copy_client_web(web, d / "c2")
        (web / "build.json").write_text(json.dumps(info))
        (web / "wasi.mjs").unlink()
        with self.assertRaisesRegex(build.PackError, "no wasi.mjs"):
            build.copy_client_web(web, d / "c3")

    def test_shot_preview_replaces_the_sketch(self):
        man = manifest({}, pack_id='"example.kill-streak"', name='"Kill Streak"')
        make_zip(self.src / "examples/ks.zip", {}, man=man)
        self.run_build()
        page = (self.out / "packs/example.kill-streak/index.html").read_text()
        self.assertIn('<img class="thumb shot" src="/static/shots/kill-streak.jpg"', page)
        self.assertIn("The banner for a third kill in a row", page)
        self.assertNotIn("Recorded in game", page)   # website#281: no such caption
        self.assertNotIn("A sketch drawn in the page", page)
        self.assertIn('src="/static/shots/kill-streak-thumb.jpg"', (self.out / "packs/index.html").read_text())

    def test_voice_menu_lists_the_full_pack_with_its_demo_clips(self):
        # the shipped pack (packs/), its clips in sounds/voice1/: only the two its demo plays are
        # copied next to its page, and its About comes from that folder's README bullet
        self.assertNotIn("foundation.voice-menu", build.SHOTS)
        wav = {c: b"RIFF0000WAVE" + c.encode() for c in ("gh", "db", "gy")}
        files = {f"sounds/voice1/{c}.wav": b for c, b in wav.items()}
        files["assets/voice/phrases.txt"] = b"voice\t1\tVet Pilot\n"
        man = manifest({k: hashlib.sha256(v).hexdigest() for k, v in files.items()},
                       pack_id='"foundation.voice-menu"', name='"Voice Menu"')
        (self.src / "packs").mkdir()
        make_zip(self.src / "packs/voice-menu.zip", files, man=man)
        (self.src / "packs/README.md").write_text(
            "- **Voice Menu**: quick voice lines.\n  Voice generated with ElevenLabs.\n")
        self.sources.write_text(SOURCE_TOML + SOURCE_TOML.replace('"fixture"', '"shipped"')
                                .replace('"examples"', '"packs"').replace("examples/README", "packs/README"))
        packs = self.run_build()
        self.assertEqual(sorted(p.pack_id for p in packs), ["foundation.voice-menu", "test.hello"])
        page = (self.out / "packs/foundation.voice-menu/index.html").read_text()
        self.assertIn('data-demo="voicemenu"', page)
        self.assertIn('<ol class="keysteps">', page)
        self.assertIn("Voice generated with ElevenLabs.", page)
        sounds = self.out / "packs/foundation.voice-menu/sounds"
        self.assertEqual(sorted(f.name for f in sounds.iterdir()), ["db.wav", "gh.wav"])
        self.assertEqual((sounds / "gh.wav").read_bytes(), wav["gh"])
        self.assertIn("/packs/foundation.voice-menu/sounds/gh.wav", page)
        self.assertIn("/packs/foundation.voice-menu/sounds/db.wav", page)
        # its demo can make sound, so its own stage carries its own key, starting off, and the page loads
        # the script that wires it (website#229); the side panel has none
        stage = page.split('<div class="pk-stage">', 1)[1].split('<div class="tl"', 1)[0]
        self.assertIn('<button type="button" class="pv-sound" aria-pressed="false" aria-label="Sound for Voice Menu" data-motion>',
                      stage)
        self.assertEqual(page.count('class="pv-sound"'), 1)
        self.assertIn('<script type="module" src="/static/preview-sound.js"></script>', page)
        self.assertNotIn("sound-key", page)
        self.assertNotIn("Sound off", page)
        # the lists' thumbnails stay silent: no key there
        self.assertNotIn("pv-sound", (self.out / "packs/index.html").read_text())

    def test_sources_list_the_full_voice_menu_not_the_example(self):
        srcs = build.tomllib.loads((build.ROOT / "sources.toml").read_text())["pack_source"]
        self.assertNotIn("voice-menu", next(s for s in srcs if s["path"] == "examples")["packs"])
        shipped = next(s for s in srcs if s["path"] == "packs")
        self.assertEqual((shipped["packs"], shipped["readme"]), (["voice-menu"], "packs/README.md"))
        self.assertNotIn("example.voice-menu", {**build.DEMOS, **build.PREVIEWS, **build.SHORT_LINES})
        self.assertIn("foundation.voice-menu", build.FEATURED)

    def test_source_lists_only_the_packs_it_names(self):
        make_zip(self.src / "examples/other.zip", {}, man=manifest({}, pack_id='"test.other"', name='"Other"'))
        self.sources.write_text(SOURCE_TOML + 'packs = ["hello"]\n')
        packs = self.run_build()
        self.assertEqual([p.pack_id for p in packs], ["test.hello"])
        self.assertFalse((self.out / "packs/test.other").exists())

    def test_source_naming_a_missing_pack_stops_build(self):
        self.sources.write_text(SOURCE_TOML + 'packs = ["hello", "gone"]\n')
        with self.assertRaisesRegex(build.PackError, "no zip for gone"):
            self.run_build()

    def test_real_sources_list_what_wormhole_serves_and_the_api2_demos(self):
        # sources.toml lists the packs on Wormhole's featured band, the Pack API 2 demos and home's
        # showcase (the name flames, website#163), no more (from every source: the examples, and the
        # full Voice Menu from oss-client's packs/).
        import tomllib
        srcs = tomllib.loads((build.ROOT / "sources.toml").read_text())["pack_source"]
        listed = [p for src in srcs for p in src["packs"]]
        self.assertEqual(sorted(listed), sorted(build.WORMHOLE_PACKS + build.API2_DEMOS + build.SHOWCASE_PACKS))
        # the flames are Name Effects 1.4.1 as merged (oss-client#403, merged as ed0548b; website#281)
        [fx] = [src for src in srcs if "name-fx" in src["packs"]]
        self.assertEqual((fx["path"], fx["packs"]), ("examples", ["name-fx"]))
        self.assertEqual(fx["rev"], "ed0548b575f44d7d3831e11fcc3a8deb9938bea7")
        # the other examples keep the rev their pack-only features were signed at
        [examples] = [src for src in srcs if src["path"] == "examples" and src is not fx]
        self.assertEqual(examples["rev"], "86556fcabbcb35e2cd696f3d18db92e184dfe57c")
        for src in srcs:
            self.assertRegex(src["rev"], r"^[0-9a-f]{40}$")

    def test_api2_demo_pages_play_their_clip_on_request(self):
        man = manifest({}, pack_id='"foundation.fireworks"', name='"Fireworks"')
        make_zip(self.src / "examples/fireworks.zip", {}, man=man)
        self.run_build()
        page = (self.out / "packs/foundation.fireworks/index.html").read_text()
        video = re.search(r"<video [^>]*>", page).group(0)
        self.assertIn('src="/static/shots/fireworks.mp4"', video)
        self.assertIn('poster="/static/shots/fireworks.jpg"', video)
        self.assertIn("controls", video)
        self.assertIn('preload="none"', video)
        self.assertNotIn("autoplay", video)
        self.assertIn(f'<p class="api2-note">{build.API2_NOTE}</p>', page)
        self.assertIn("SubSpace Foundation Client", build.API2_NOTE)
        # the recording leads the page (one template, website#107); the demo drawn in the page is
        # further down, under "Try it here"
        self.assertLess(page.index("<video"), page.index('<h2 class="h2 pk-demo-title">Try it here</h2>'))
        self.assertLess(page.index("Try it here"), page.index('class="pk-demo"'))
        self.assertIn('<figcaption class="stage-cap">The preview show, with its sounds</figcaption>', page)
        listing = (self.out / "packs/index.html").read_text()
        self.assertIn('<span class="tag">API 2 demo</span>', listing)
        # the list draws its demo, as it does the older packs', and loads no picture for it
        self.assertIn('<canvas class="thumb" data-demo="fireworks"', listing)
        self.assertNotIn("fireworks-thumb.jpg", listing)
        self.assertNotIn("<video", listing)
        # other packs get neither
        hello = (self.out / "packs/test.hello/index.html").read_text()
        self.assertNotIn("api2-note", hello)

    def test_packs_page_lists_featured_packs_first_then_the_rest_by_name(self):
        for pid, name in (("foundation.round-hud", "Round HUD"), ("foundation.fireworks", "Fireworks"),
                          ("example.chimes", "Chimes"), ("zz.apple", "Apple")):
            make_zip(self.src / f"examples/{pid}.zip", {}, man=manifest({}, pack_id=f'"{pid}"', name=f'"{name}"'))
        self.run_build()
        listing = (self.out / "packs/index.html").read_text()
        ids = re.findall(r'<span class="pid">([^<]+)</span>', listing)
        listed = [i for i in build.FEATURED if i in ids]
        self.assertEqual(ids[:len(listed)], listed)
        self.assertEqual(ids[:3], ["foundation.fireworks", "foundation.round-hud", "example.chimes"])
        rest = ids[len(listed):]
        self.assertIn("zz.apple", rest)
        names = [re.search(r'data-name="([^"]*)"[^>]*data-rank="%d"' % (len(listed) + k), listing).group(1)
                 for k in range(len(rest))]
        self.assertEqual(names, sorted(names))
        # the ranks follow the page's order, and Featured is the Sort menu's first (default) choice
        ranks = [int(r) for r in re.findall(r'data-rank="(\d+)"', listing)]
        self.assertEqual(ranks, list(range(len(ids))))
        options = re.findall(r'<option value="(\w+)">', listing)
        self.assertEqual(options, ["featured", "name", "size"])

    def test_featured_order_covers_every_listed_pack(self):
        import tomllib
        srcs = tomllib.loads((build.ROOT / "sources.toml").read_text())["pack_source"]
        listed = [p for src in srcs for p in src["packs"]]
        self.assertEqual(sorted(i.split(".", 1)[1] for i in build.FEATURED), sorted(listed))
        self.assertEqual(len(set(build.FEATURED)), len(build.FEATURED))
        self.assertEqual(build.FEATURED[:5], [f"foundation.{s}" for s in
                                              ("fireworks", "round-hud", "arena-board", "soundtrack", "control-deck")])

    def test_each_api2_demo_has_a_scene_and_says_how_it_plays(self):
        js = (build.ROOT / "static/site.js").read_text()
        scenes = js.split("const SCENES = {", 1)[1].split("\n  };\n", 1)[0]
        for slug in build.API2_DEMOS:
            pid = f"foundation.{slug}"
            scene, label = build.DEMOS[pid]
            self.assertIn(f"\n    {scene}: {{", scenes, scene)
            self.assertTrue(label.startswith("Drawn from the pack's script"), pid)
            side = build.demo_side(SimpleNamespace(pack_id=pid))
            self.assertRegex(side, r'class="(timing|keysteps)"', pid)
            self.assertGreaterEqual(side.count("<li"), 6, pid)
            self.assertIn("F9", side, pid)
        # the side panel has no sound key any more: a demo's key is on its own stage (website#229)
        for slug in build.API2_DEMOS:
            self.assertNotIn("sound", build.demo_side(SimpleNamespace(pack_id=f"foundation.{slug}")).split("<h2", 1)[0])
            self.assertNotIn("pv-sound", build.demo_side(SimpleNamespace(pack_id=f"foundation.{slug}")))

    def test_api2_demo_clips_exist_and_stay_small(self):
        total = 0
        for slug in build.API2_DEMOS:
            pid = f"foundation.{slug}"
            self.assertEqual(build.CLIPS[pid], slug)
            self.assertIn(pid, build.SHOTS)
            self.assertIn(pid, build.SHORT_LINES)
            clip = build.ROOT / "static/shots" / f"{slug}.mp4"
            self.assertTrue(clip.is_file(), clip)
            self.assertLess(clip.stat().st_size, 1_000_000, clip)
            total += clip.stat().st_size
        self.assertLess(total, 3_000_000)

    def test_name_flames_page_plays_its_recording_and_is_no_api2_demo(self):
        # website#163: Name Effects has a clip recorded in game, like the API 2 demos, but is not one
        man = manifest({}, pack_id='"foundation.name-fx"', name='"Name Effects"')
        make_zip(self.src / "examples/name-fx.zip", {}, man=man)
        self.run_build()
        page = (self.out / "packs/foundation.name-fx/index.html").read_text()
        video = re.search(r"<video [^>]*>", page).group(0)
        self.assertIn('src="/static/shots/name-fx.mp4"', video)
        self.assertIn('poster="/static/shots/name-fx.jpg"', video)
        self.assertNotIn("autoplay", video)
        self.assertIn("One name wearing each of the six effects in turn", page)
        self.assertNotIn("api2-note", page)
        listing = (self.out / "packs/index.html").read_text()
        self.assertNotIn('<span class="tag">API 2 demo</span>', listing)
        self.assertIn('src="/static/shots/name-fx-thumb.jpg"', listing)
        self.assertIn(build.esc(build.SHORT_LINES["foundation.name-fx"]), listing)

    def test_name_flames_recording_exists_at_the_games_size_and_stays_small(self):
        shots = build.ROOT / "static/shots"
        clip, webm = shots / "name-fx.mp4", shots / "name-fx.webm"
        poster, thumb = shots / "name-fx.jpg", shots / "name-fx-thumb.jpg"
        for f in (clip, webm, poster, thumb):
            self.assertTrue(f.is_file(), f)
        self.assertLess(clip.stat().st_size, 1_000_000)
        self.assertLess(webm.stat().st_size, 1_000_000)
        # 1280x720: the game's 640x360, each pixel doubled (JPEG's frame header holds height, width)
        def jpeg_size(path):
            b = path.read_bytes()
            i = 2
            while i < len(b):
                marker, length = b[i + 1], int.from_bytes(b[i + 2:i + 4], "big")
                if marker in (0xC0, 0xC2):
                    return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
                i += 2 + length
        self.assertEqual(jpeg_size(poster), (1280, 720))
        self.assertEqual(jpeg_size(thumb), (160, 90))

    def test_readme_bullet_with_a_note_after_the_name(self):
        text = "- **Fireworks** (graphics): fireworks where\n  ships die.\n"
        self.assertEqual(build.readme_blurbs(text), {"Fireworks": "fireworks where ships die."})

    def test_home_names_our_builds_in_full_and_sends_no_one_elsewhere(self):
        # "Let these land silently": no new links off the site; Wormhole's own address is the one there was
        self.run_build()
        home = (self.out / "index.html").read_text()
        self.assertIn("SubSpace&nbsp;Foundation&nbsp;Server", home)
        outside = set(re.findall(r'href="(https?://[^"]+)"', home))
        self.assertTrue(outside <= {build.WORMHOLE_URL, build.ORG} | {u for u in outside if u.startswith(build.ORG + "/")}, outside)
        self.assertNotRegex(home, r"twitter|discord|facebook|analytics|gtag|plausible")

    def test_home_hero_says_whats_new_and_plays_wormhole(self):
        # website#137: the subtitle says what's new; one action, Wormhole's, with its mark
        self.run_build()
        home = (self.out / "index.html").read_text()
        self.assertIn('id="hero-title">Now servers can change the client.</h1>', home)
        self.assertIn("An all-in-one SubSpace creator suite", home)
        self.assertIn("no client to patch", home)
        self.assertNotIn("Start creating", home)
        self.assertNotIn("Zones send their own maps", home)
        hero = home.split('<div class="hero-actions">', 1)[1].split("</div>", 1)[0]
        self.assertEqual(hero.count("<a "), 1)
        self.assertIn(f'<a class="btn btn-primary hero-play" href="{build.WORMHOLE_URL}"><span class="wormhole-mark" aria-hidden="true"></span>'
                      "Play in Wormhole to see it now</a>", hero)
        self.assertIn('class="hero-video"', home)

    def test_the_play_in_wormhole_key_is_black_in_every_state(self):
        # website#183: the Wormhole logo is drawn for a dark ground, so this key stays dark when
        # hovered, pressed or focused, with ink text
        css = (build.ROOT / "static" / "site.css").read_text("utf-8")
        rules = dict(re.findall(r"^\.btn-primary\.hero-play(:[a-z-]+)? \{([^}]*)\}", css, re.M))
        self.assertEqual(sorted(rules), ["", ":active", ":focus-visible", ":hover"])
        self.assertIn("background: #000;", rules[""])
        self.assertIn("color: var(--ink);", rules[""])
        self.assertIn("background: #0B0E16;", rules[":hover"])
        self.assertIn("background: #000;", rules[":active"])
        self.assertNotIn("background", rules[":focus-visible"])

    def test_recorded_shots_exist_for_each_pack_that_names_one(self):
        for pack_id, (name, caption) in build.SHOTS.items():
            for f in (f"{name}.jpg",) + (() if pack_id in build.CLIPS else (f"{name}-thumb.jpg",)):
                self.assertTrue((build.ROOT / "static/shots" / f).is_file(), f)
            # website#281: the caption says what it shows, without "Recorded in game"
            self.assertFalse(caption.startswith("Recorded in game"), pack_id)
            self.assertTrue(caption[:1].isupper(), pack_id)

    def test_big_ship_demo_turns_its_own_sheet(self):
        png = b"\x89PNG fake"
        man = manifest({"assets/s.png": hashlib.sha256(png).hexdigest()}, pack_id='"example.big-ship"', name='"Big Ship"')
        man = man.replace("[files]", '[[ship_sheet]]\nid = 1\nasset = "assets/s.png"\n\n[files]')
        make_zip(self.src / "examples/big-ship.zip", {"assets/s.png": png}, man=man)
        self.run_build()
        page = (self.out / "packs/example.big-ship/index.html").read_text()
        self.assertIn('data-demo="bigship"', page)
        self.assertIn('data-sheet="/packs/example.big-ship/sheet.png"', page)
        self.assertEqual((self.out / "packs/example.big-ship/sheet.png").read_bytes(), png)
        self.assertNotIn("example.big-ship", build.SHOTS)

    def test_home_shows_packs_one_at_a_time_then_the_creator_suite_and_the_door(self):
        # website#137: the pack system one example at a time (Voice Menu, then Kill Streak), the creator
        # suite, the door, the rest
        for pid, name in (("foundation.voice-menu", "Voice Menu"), ("foundation.fireworks", "Fireworks"),
                          ("example.kill-streak", "Kill Streak"), ("foundation.name-fx", "Name Effects"),
                          ("zz.apple", "Apple")):
            make_zip(self.src / f"examples/{pid}.zip", {}, man=manifest({}, pack_id=f'"{pid}"', name=f'"{name}"'))
        self.run_build()
        home = (self.out / "index.html").read_text()
        order = ['id="home-packs"', 'id="home-create"', 'id="home-door"',
                 "Create an arena on Wormhole", "Create a zone with Foundation", 'class="board home-also"']
        at = [home.index(x) for x in order]
        self.assertEqual(at, sorted(at), "in the order the maintainer asked for")
        self.assertIn('<a class="home-h-link" href="/create/">Creator suite</a> for anything for your arena or zone</h2>', home)
        self.assertIn("Everything you need to build and run a zone.", home)
        self.assertNotIn("Update everything", home, "the suite isn't finished")
        # the packs: Voice Menu, then Kill Streak, as #137 had them, then Name Effects (website#176),
        # each with its note; a sound key on each stage that can make sound (website#229); nothing cycles
        step = home.split('id="home-packs"', 1)[1].split("</section>", 1)[0]
        shows = step.split('<li class="hs">')[1:]
        self.assertEqual([re.findall(r'href="/packs/([^/]+)/"', x) for x in shows],
                         [["foundation.voice-menu"], ["example.kill-streak"], ["foundation.name-fx"]])
        self.assertIn('data-demo="voicemenu"', shows[0])
        # the fixture's packs carry no sounds, so no stage here has a key (website#229) and home doesn't load
        # the keys' script; test_voice_menu_lists_the_full_pack_with_its_demo_clips covers a stage with sounds
        self.assertNotIn("pv-sound", step)
        self.assertIn('data-demo="killstreak"', shows[1])
        # website#200: each card is a short headline naming a big feature and two or three big features under
        # it, built to be scanned; the home page says only what we do, never what Continuum can't
        for show, head, points in zip(shows, ("Every zone, its own game", "Play anywhere, play faster",
                                              "Built on solid ground"),
                                      ("skins and name effects", "faster position updates", "asss compatible")):
            self.assertIn(f'<h3 class="h3">{head}</h3>', show)
            items = re.findall(r"<li>(.*?)</li>", show.split('class="hs-points"')[1].split("</ul>")[0])
            self.assertIn(len(items), (2, 3))
            self.assertTrue(all(len(x) <= 45 for x in items), items)
            self.assertIn(points, " ".join(items).lower())
        self.assertNotIn("Continuum", "".join(shows))
        self.assertNotIn("home-lead", step.split('class="hs"')[0])
        for pack_head in ("Talk to your team in one key", "Make a moment of every streak", "Make a name stand out"):
            self.assertNotIn(pack_head, step)
        # the "Rebuilt from scratch" section is gone: card 3 says it, and the footer links the repos
        self.assertNotIn('id="home-built"', home)
        for repo in ("oss-server", "oss-client"):
            self.assertIn(f'href="{build.ORG}/{repo}"', home.split('class="site-footer"')[1])
        clip = re.search(r"<video [^>]*>.*?</video>", shows[2]).group(0)
        self.assertIn('class="hs-clip"', clip)
        self.assertEqual(re.findall(r'<source src="([^"]+)" type="([^"]+)">', clip),
                         [("/static/shots/name-fx.webm", "video/webm"), ("/static/shots/name-fx.mp4", "video/mp4")])
        self.assertIn('width="640" height="360"', clip, "the game's own size")
        self.assertIn("muted", clip)
        self.assertNotIn("autoplay", clip, "home-clip.js starts it, and never under reduced motion")
        self.assertNotIn("controls", clip.split(">", 1)[0], "the script adds them under reduced motion")
        self.assertNotIn("zz.apple", step)
        self.assertNotIn("foundation.fireworks", step)
        self.assertIn('href="/packs/">All 6 packs', step)  # with the fixture's test.hello
        # nothing cycles between packs: no cycle, no controls, no script for one
        for gone in ("data-cycle", "hs-controls", "hs-dot", "hs-pause", "home-cycle.js"):
            self.assertNotIn(gone, home)
        self.assertIn('<script type="module" src="/static/home-clip.js"></script>', home)
        # no features published in this build: that step is left out, not shown empty
        self.assertNotIn('id="home-features"', home)

    def test_home_creator_suite_tiles_are_labelled_and_not_links(self):
        # website#147: each tile says what's different about its tool; no Sounds tile yet
        self.run_build()
        home = (self.out / "index.html").read_text()
        grid = home.split('<ul class="ct-grid">', 1)[1].split("</ul>", 1)[0]
        names = re.findall(r"<b>([^<]+)</b>", grid)
        self.assertEqual(names, ["Map editor", "Tileset", "Game mode creator", "Bots", "Shipset and graphics generator",
                                 "Packs and scripts", "Armory and Foundry"])
        self.assertNotIn("Sounds", grid)
        lines = {n: l for n, l, _r, _p in build.CREATOR_TOOLS}
        self.assertIn("Generates", lines["Map editor"])
        self.assertIn("snap", lines["Map editor"])
        self.assertIn("snaps", lines["Tileset"])
        self.assertIn("wizard", lines["Game mode creator"])
        self.assertIn("in your browser", lines["Game mode creator"])
        self.assertIn("from inside your zone", lines["Bots"])
        self.assertIn("not a pick of pre-made ones", lines["Shipset and graphics generator"])
        self.assertIn("save to your collection", lines["Armory and Foundry"])
        self.assertIn("other players share", lines["Armory and Foundry"])
        coming = [n for n, _l, r, _p in build.CREATOR_TOOLS if not r]
        # the Ship Lab generates ships, ship sets and weapon graphics (website#222), the Tileset tool is
        # built, and the Armory and Foundry are open (website#253)
        self.assertEqual(coming, [])
        self.assertEqual(grid.count("ct-ready"), 7)
        self.assertEqual(grid.count("ct-soon"), 0)
        # seven tiles, three across: Armory and Foundry, where the rest is kept, takes the last row
        self.assertEqual(grid.count('class="ct-wide-li"'), 1)
        self.assertRegex(grid, r'<li class="ct-wide-li"><a class="ct ct-wide ct-link" href="/armory/">.*<b>Armory and Foundry</b>')
        # each tile with a part of the creator suite links to it; the rest stay plain
        links = dict((n, h) for h, n in re.findall(r'<a class="ct[^"]*" href="([^"]+)">.*?<b>([^<]+)</b>', grid))
        self.assertEqual(links, {"Map editor": "/create/map/", "Tileset": "/create/tiles/", "Game mode creator": "/my-arenas/",
                                 "Shipset and graphics generator": "/create/lab/", "Packs and scripts": "/create/#pack",
                                 "Armory and Foundry": "/armory/"})
        create = (self.out / "create" / "index.html").read_text()
        for anchor in ("build-arena", "ships", "pack"):
            self.assertIn(f'id="{anchor}"', create)
        self.assertTrue((self.out / "create" / "map" / "index.html").is_file())
        self.assertTrue((self.out / "create" / "tiles" / "index.html").is_file())
        lab = (self.out / "create" / "lab" / "index.html").read_text()
        self.assertIn("<title>Ship Lab · Create · Foundation</title>", lab)
        self.assertIn('<script type="module" src="/static/create/lab/page.js"></script>', lab)
        self.assertTrue((self.out / "static" / "create" / "lab" / "procgen.js").is_file())
        # the game mode creator's picture is a screenshot of the wizard's menu, drawn smooth
        self.assertIn('<img class="ct-shot" src="/static/home/game-modes.png"', grid)
        png = (build.ROOT / "static/home/game-modes.png").read_bytes()
        self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
        w, h = struct.unpack(">II", png[16:24])
        self.assertEqual(round(w / h, 2), round(4 / 3, 2))
        self.assertLess(len(png), 300_000)
        # the map and tile pictures are fresh 4:3 captures from the map editor, so no strip or band shows
        for name in ("maps", "tiles"):
            png = (build.ROOT / f"static/home/{name}.png").read_bytes()
            w, h = struct.unpack(">II", png[16:24])
            self.assertEqual(round(w / h, 2), round(4 / 3, 2), name)
        for _n, _l, _r, pic in build.CREATOR_TOOLS:
            if pic in build.CREATOR_ART:
                self.assertIn("<svg", build.CREATOR_ART[pic])
            else:
                self.assertTrue((build.ROOT / pic.lstrip("/")).is_file(), pic)

    def test_home_features_step_shows_the_two_best_in_plain_words(self):
        feats = [SimpleNamespace(feature_id=i, name=n, summary="Its <b>summary</b>.", pack=None)
                 for i, n in (("foundation.arena-board", "Arena Board"), ("foundation.round-hud", "Round HUD"),
                              ("foundation.control-deck", "Control Deck"))]
        body = build.home_body([], feats)
        step = body.split('id="home-features"', 1)[1].split("</section>", 1)[0]
        self.assertEqual(re.findall(r'href="/bundles/([^/]+)/"', step), ["foundation.round-hud", "foundation.arena-board"])
        for i in build.HOME_FEATURES:
            self.assertIn(build.HOME_FEATURE_LINES[i], step)
        self.assertIn("safe to run", step)
        self.assertIn('href="/bundles/">All bundles', step)
        self.assertNotIn("<b>summary</b>", body)
        self.assertNotIn('id="home-packs"', body, "no packs: no packs step")

    def test_short_lines_and_the_manifest_sentence(self):
        # lists and the pack page lead with one plain line; the manifest's sentence stays in Checks
        man = manifest({}, pack_id='"example.big-ship"', name='"Big Ship"', description='"SHIP_VISUAL: id 1"')
        make_zip(self.src / "examples/big.zip", {}, man=man)
        self.run_build()
        page = (self.out / "packs/example.big-ship/index.html").read_text()
        self.assertIn(f'<p class="pack-line">{build.LISTINGS["example.big-ship"][0]}</p>', page)
        self.assertIn("<tr><td>description</td><td>SHIP_VISUAL: id 1</td></tr>", page)
        line = build.SHORT_LINES["example.big-ship"]
        self.assertIn(f'<p class="line">{line}</p>', (self.out / "packs/index.html").read_text())
        # a pack with no line of its own leads with its short line or manifest sentence
        hello = (self.out / "packs/test.hello/index.html").read_text()
        self.assertRegex(hello, r'<p class="pack-line">[^<]+</p>')

    def test_kill_streak_demo_is_todays_banner(self):
        man = manifest({}, pack_id='"example.kill-streak"', name='"Kill Streak"')
        make_zip(self.src / "examples/ks.zip", {}, man=man)
        self.run_build()
        page = (self.out / "packs/example.kill-streak/index.html").read_text()
        self.assertIn('data-demo="killstreak"', page)
        self.assertIn("Pops in, no fade", page)
        self.assertIn("Cuts out, no fade", page)
        self.assertNotIn("Proposed", page)
        js = (build.ROOT / "static/site.js").read_text()
        self.assertNotIn("killstreakNew", js)

    def test_game_font_is_local(self):
        font = build.ROOT / "static/game/tallfont.png"
        data = font.read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II", data[16:24]), (384, 192))
        self.assertIn("/static/game/tallfont.png", (build.ROOT / "static/site.js").read_text())
        self.assertTrue((build.ROOT / "static/game/README.md").is_file())

    def test_reserved_pack_id_stops_build(self):
        make_zip(self.src / "examples/files.zip", {}, man=manifest({}, pack_id='"files"'))
        with self.assertRaisesRegex(build.PackError, "uses for its own files"):
            self.run_build()

    def test_no_external_assets(self):
        self.run_build()
        for page in self.out.rglob("*.html"):
            text = page.read_text()
            if 'http-equiv="refresh"' in text:  # an old address that moved (website#206): no assets at all
                self.assertNotIn("<script", text, page.name)
                continue
            self.assertNotRegex(text, r'(?:src|href)="https?://[^"]*\.(?:css|js|woff2?)"', page.name)
            self.assertNotRegex(text, r"<script(?![^>]*\ssrc=)", page.name)  # no inline script
            self.assertNotIn(" style=", text, page.name)  # no inline style (the CSP forbids both)
            srcs = __import__("re").findall(r'<script[^>]*src="([^"]+)"', text)
            want = ["/static/site.js"] + (["/static/create/page.js"] if page.parent.name == "create" else []) \
                + (["/static/download.js"] if page.parent.name == "download" else []) \
                + (["/static/map/page.js"] if page.parent.name == "map" else []) \
                + (["/static/tiles/page.js"] if page.parent.name == "tiles" else []) \
                + (["/static/lvz/page.js"] if page.parent.relative_to(self.out).as_posix() == "create/lvz" else []) \
                + (["/static/create/lab/page.js"] if page.parent.relative_to(self.out).as_posix() == "create/lab" else []) \
                + (["/static/create/start.js"] if page.parent.relative_to(self.out).as_posix() == "create/2" else []) \
                + (["/static/preview-sound.js"] if 'class="pv-sound"' in text else []) \
                + (["/static/home-clip.js"] if page == self.out / "index.html" else []) \
                + (["/static/reel.js"] if page.parent.name == "whats-new" else []) \
                + (["/static/manual-search.js"] if "docs/manual" in page.parent.relative_to(self.out).as_posix() else []) \
                + ([f"/static/armory/{f}.js" for f in ("api", "boot", "dropdown", "armory-kit", "armory-sets",
                                                       "armory-icons", "armory")]
                   if page.parent.relative_to(self.out).as_posix() == "armory" else [])  # the ported Dare page (#333)
            self.assertEqual(srcs, want, page.name)

    def test_pack_creator_2_is_built_but_not_linked(self):
        # Built at /create/2/ while it is made; it replaces /create/ when the designer is ready.
        self.run_build()
        page = (self.out / "create/2/index.html").read_text()
        self.assertIn('id="start"', page)
        self.assertIn("needs JavaScript", page)
        for other in self.out.rglob("*.html"):
            if other.parent.relative_to(self.out).as_posix() != "create/2":
                self.assertNotIn('href="/create/2/', other.read_text(), other)

    def test_css_assets_are_local_and_present(self):
        # fonts and pictures named in the stylesheet are the site's own files (CSP font-src/img-src 'self')
        self.run_build()
        css = (self.out / "static/site.css").read_text()
        urls = __import__("re").findall(r'url\("([^"]+)"\)', css)
        self.assertIn("/static/fonts/archivo-latin-wght-normal.woff2", urls)
        for u in urls:
            self.assertTrue(u.startswith("/static/"), u)
            self.assertTrue((self.out / u.lstrip("/")).exists(), u)
        for font in ("archivo", "inter-tight", "jetbrains-mono"):
            self.assertTrue((self.out / f"static/fonts/{font}-OFL.txt").exists(), font)

    def test_bad_pack_stops_build(self):
        z = self.src / "examples/bad.zip"
        make_zip(z, {"scripts/main.lua": b"x"}, man=manifest({"scripts/main.lua": "0" * 64}, pack_id='"test.bad"'))
        with self.assertRaises(build.PackError):
            self.run_build()

    def test_refuses_to_replace_a_foreign_folder(self):
        self.out.mkdir()
        (self.out / "keep.txt").write_text("not a build")
        with self.assertRaisesRegex(SystemExit, "not an earlier build"):
            self.run_build()
        self.assertTrue((self.out / "keep.txt").exists())

    def test_rebuild_replaces_an_earlier_build(self):
        self.run_build()
        (self.out / "stale.txt").write_text("old")
        self.run_build()
        self.assertFalse((self.out / "stale.txt").exists())

    def test_a_named_pack_with_no_readme_bullet_stops_the_build(self):
        # the pinned packs/README.md had headings but no bullets at all: the page would have had no About
        self.sources.write_text(SOURCE_TOML + 'packs = ["hello"]\n')
        (self.src / "examples/README.md").write_text("# Packs\n\n## hello (`test.hello`)\n\nSays hello.\n")
        with self.assertRaisesRegex(build.PackError, r'has no "- \*\*Hello .*\*\*: \.\.\." bullet for hello.zip'):
            self.run_build()
        (self.src / "examples/README.md").write_text("- **Other**: not this one.\n")
        with self.assertRaisesRegex(build.PackError, "bullet for hello.zip"):
            self.run_build()
        (self.src / "examples/README.md").unlink()
        with self.assertRaisesRegex(build.PackError, "no examples/README.md at its rev"):
            self.run_build()

    def test_a_folder_source_only_warns_for_a_pack_with_no_bullet(self):
        import contextlib, io
        (self.src / "examples/README.md").write_text("# Packs\n\nNo bullets here.\n")
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            packs = self.run_build()
        self.assertEqual([p.pack_id for p in packs], ["test.hello"])
        self.assertIn("has no bullet for", err.getvalue())

    def test_duplicate_pack_id_stops_build(self):
        make_zip(self.src / "examples/again.zip", {})
        with self.assertRaisesRegex(build.PackError, "offered twice"):
            self.run_build()

    def test_build_finds_and_uses_an_oss_pack_on_the_path(self):
        # A catalogue origin is set so the pack-only candidate step is allowed to run, and a stand-in
        # oss-pack is put on the PATH. OSS_PACK is cleared inside the patch so the PATH is what resolves
        # the tool, and the stand-in records each call, so the test proves the build found it on the PATH
        # and handed it the feature rather than skipping the step or bundling the feature itself.
        self.sources.write_text(SOURCE_TOML + '\n[feature_catalogue]\norigin = "https://example.org"\n')
        bin_dir = self.out.parent / "bin"
        bin_dir.mkdir()
        oss_pack = bin_dir / "oss-pack"
        oss_pack.write_text(f"#!{sys.executable}\n" + textwrap.dedent('''\
            import os, sys, tomllib, zipfile
            from pathlib import Path
            a = sys.argv[1:]
            with open(os.environ["FAKE_LOG"], "a") as f:
                f.write(" ".join(a) + "\\n")
            if a[:2] == ["feature", "build"]:
                work, out = Path(a[2]), Path(a[a.index("-o") + 1])
                out.mkdir(parents=True, exist_ok=True)
                ft = tomllib.loads((work / "feature.toml").read_text())
                with zipfile.ZipFile(out / (ft["id"] + "-" + ft["version"] + ".feature.zip"), "w") as z:
                    for p in sorted(work.rglob("*")):
                        if p.is_file():
                            z.writestr(p.relative_to(work).as_posix(), p.read_bytes())
            elif a[:2] != ["feature", "check"]:
                sys.exit(2)
        '''))
        oss_pack.chmod(0o755)
        log = self.out.parent / "oss-pack.log"
        env = {"PATH": str(bin_dir) + os.pathsep + os.environ.get("PATH", ""), "OSS_PACK": "", "FAKE_LOG": str(log)}
        with mock.patch.dict(os.environ, env):
            packs = build.build(self.out, local=self.src, sources_file=self.sources,
                                cache=self.out.parent / "c", releases={})
        self.assertEqual([p.pack_id for p in packs], ["test.hello"])
        self.assertTrue(log.exists(), "the build never called the oss-pack it should have found on the PATH")
        calls = log.read_text().splitlines()
        self.assertTrue(any(c.startswith("feature build ") for c in calls), calls)
        self.assertTrue(any(c.startswith("feature check ") for c in calls), calls)


if __name__ == "__main__":
    unittest.main()
