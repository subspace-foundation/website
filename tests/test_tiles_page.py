"""The Tileset tool's page in the build: /create/tiles/, its scripts, the hub tile and the creator list,
and the map editor's "Auto tile" wording. Run: python3 -m unittest discover -s tests -v"""
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

ROOT = Path(build.ROOT)


class TilesPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        src = d / "src"
        (src / "examples").mkdir(parents=True)
        make_zip(src / "examples" / "hello.zip", {}, man=manifest({}))
        sources = d / "sources.toml"
        sources.write_text(SOURCE_TOML)
        cls.out = d / "dist"
        build.build(cls.out, local=src, sources_file=sources, cache=d / "c", releases={}, oss_pack=NO_OSS_PACK)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_page_is_built(self):
        page = (self.out / "create" / "tiles" / "index.html").read_text("utf-8")
        self.assertIn("<title>Tileset · Create · Foundation</title>", page)
        self.assertIn('<script type="module" src="/static/tiles/page.js"></script>', page)
        self.assertIn('href="/static/tiles/tiles.css"', page)
        self.assertIn('<a class="link" href="/create/">Create</a>', page)
        for f in ("page.js", "tileset-file.js", "tilegen.js", "tiles.css", "themes/foundry.bmp", "themes/foundry.json",
                  "studio.js", "studio-data.js", "studio.css", "tile-layout.json"):
            self.assertTrue((self.out / "static" / "tiles" / f).is_file(), f)
        self.assertIn('href="/static/tiles/studio.css"', page)
        self.assertIn('<div class="tileapp studio" data-studio></div>', page)
        self.assertIn('<h2 class="h2" id="studio-h">Tile Studio</h2>', page)

    def test_hub_tile_is_ready_and_links_here(self):
        home = (self.out / "index.html").read_text("utf-8")
        grid = home.split('<ul class="ct-grid">', 1)[1].split("</ul>", 1)[0]
        tile = re.search(r'<a class="ct ct-link" href="/create/tiles/">(.*?)</a>', grid)
        self.assertIsNotNone(tile, "the Tileset tile links to /create/tiles/")
        self.assertIn("ct-ready", tile.group(1))
        self.assertIn("<b>Tileset</b>", tile.group(1))

    def test_creator_list_has_the_tool(self):
        create = (self.out / "create" / "index.html").read_text("utf-8")
        self.assertIn('<a href="/create/tiles/"><b>Tileset</b></a>', create)

    def test_ids_the_script_needs_are_on_the_page(self):
        html = (ROOT / "templates" / "tiles.html").read_text("utf-8")
        ids = set(re.findall(r'id="([^"]+)"', html))
        used = set(re.findall(r'\$\("([A-Za-z0-9-]+)"\)', (ROOT / "static" / "tiles" / "page.js").read_text("utf-8")))
        self.assertEqual(sorted(used - ids), [])
        for ref in re.findall(r'aria-controls="([^"]+)"', html):
            self.assertIn(ref, ids)

    def test_no_requests_and_ai_switched_off(self):
        # Nothing on the page sends anything: no XHR, no absolute URLs, and its only fetches read this
        # site's own Classic community tilesets (static/tiles/classic.js), from addresses under
        # /create/tiles/classic/. The AI tab is shown but off, and its controls are disabled.
        for f in ("page.js", "tileset-file.js", "tilegen.js", "classic.js"):
            js = (ROOT / "static" / "tiles" / f).read_text("utf-8")
            # the one address on the page is the asset policy's, shown as text in the classic notice
            js = js.replace('"https://github.com/subspace-foundation/website/blob/main/ASSET_POLICY.md"', '""')
            self.assertNotRegex(js, r"XMLHttpRequest|WebSocket|sendBeacon|https?://", f)
        fetches = {f: re.findall(r"\bfetch(?:Fn)?\(([^)]*)\)", (ROOT / "static" / "tiles" / f).read_text("utf-8"))
                   for f in ("page.js", "tileset-file.js", "tilegen.js", "classic.js")}
        self.assertEqual(fetches, {"page.js": ["c.bmp", "c.layout"], "tileset-file.js": [], "tilegen.js": [],
                                   "classic.js": ["CLASSIC.index"]})
        classic = (ROOT / "static" / "tiles" / "classic.js").read_text("utf-8")
        self.assertIn('dir: "/create/tiles/classic/"', classic)
        self.assertIn("bmp: `${CLASSIC.dir}${s.id}.bmp`", classic)
        self.assertIn("layout: `${CLASSIC.dir}${s.id}.json`", classic)
        html = (ROOT / "templates" / "tiles.html").read_text("utf-8")
        self.assertNotRegex(html, r"https?://")
        ai = html.split('id="p-ai"', 1)[1].split("</div>\n      </div>", 1)[0]
        self.assertIn("Paid, not switched on.", ai)
        self.assertEqual(len(re.findall(r"<(?:button|textarea)\b", ai)), len(re.findall(r"\bdisabled\b", ai)))

    def test_studio_classes_it_needs_are_in_its_markup(self):
        # Tile Studio (static/tiles/studio.js) finds its parts by class inside its own markup
        js = (ROOT / "static" / "tiles" / "studio.js").read_text("utf-8")
        markup = js.split("const TEMPLATE = `", 1)[1].split("`;", 1)[0]
        used = set(re.findall(r'q\("(st-[a-z0-9]+)"\)', js))
        self.assertTrue(used)
        have = set(c for attr in re.findall(r'class="([^"]+)"', markup) for c in attr.split())
        self.assertEqual(sorted(used - have), [])
        self.assertIn('id="tostudio"', (ROOT / "templates" / "tiles.html").read_text("utf-8"))

    def test_studio_requests_stay_on_the_site(self):
        # Tile Studio reads the standard layout, the built-in sheets and the Classic community sheets
        # from this site, and the account's Armory through armory-api.js; nothing goes elsewhere.
        for f in ("studio.js", "studio-data.js"):
            js = (ROOT / "static" / "tiles" / f).read_text("utf-8")
            self.assertNotRegex(js, r"XMLHttpRequest|WebSocket|sendBeacon|https?://", f)
        js = (ROOT / "static" / "tiles" / "studio.js").read_text("utf-8")
        self.assertEqual(re.findall(r"\bfetch\(([^,)]*)", js), ["url", "url", "LAYOUT_URL"])
        self.assertEqual(sorted(set(re.findall(r"fetchBytes\(([^)]*)\)", js))), ["STANDARD_TILESET", "s.bmp", "themeBmp(id", "url"])
        self.assertIn('const STANDARD_TILESET = "/create/map/tiles.bm2"', js)
        self.assertIn('const LAYOUT_URL = "/static/tiles/tile-layout.json"', js)
        self.assertIn("const client = armory();", js)
        data = (ROOT / "static" / "tiles" / "studio-data.js").read_text("utf-8")
        self.assertIn("export const themeBmp = (id) => `/static/tiles/themes/${id}.bmp`;", data)

    def test_pack_and_foundry_are_off_with_reasons(self):
        html = (ROOT / "templates" / "tiles.html").read_text("utf-8")
        self.assertRegex(html, r'<button type="button" disabled>Make a pack<small>tilesets travel inside the map for now</small>')
        self.assertRegex(html, r'<button type="button" disabled>Share in the Foundry<small>comes with accounts</small>')
        self.assertIn("CC0", html)
        self.assertIn("What you make here is yours", html)

    def test_hand_off_key_matches_the_map_editor(self):
        key = re.compile(r'HANDOFF_KEY = "([^"]+)"')
        a = key.search((ROOT / "static" / "tiles" / "tileset-file.js").read_text("utf-8")).group(1)
        b = key.search((ROOT / "static" / "map" / "tilesets.js").read_text("utf-8")).group(1)
        self.assertEqual(a, b)
        self.assertIn('"/create/map/?tileset=handoff"', (ROOT / "static" / "tiles" / "page.js").read_text("utf-8"))


class AutoTileWording(unittest.TestCase):
    """The map editor's tool that gives walls the piece that fits is called Auto tile everywhere."""

    FILES = ["templates/map.html", "static/map/page.js", "static/map/drawtools.js", "docs/tile-layout.md", "README.md"]

    def test_a_classic_sheet_of_another_set_count_says_so(self):
        # a Classic sheet that isn't three styles (one from before website#359) gets a plain reason,
        # not "Try again in a moment" (website#366)
        js = (ROOT / "static" / "tiles" / "page.js").read_text("utf-8")
        self.assertIn("if (layout.sets.length !== SETS) { say(`${c.name} has ${layout.sets.length} wall styles; the Tileset tool takes sheets of ${SETS}.", js)
        self.assertNotIn("layout.sets.length !== SETS) throw", js)

    def test_no_old_names(self):
        for f in self.FILES:
            text = (ROOT / f).read_text("utf-8")
            for old in ("Fit pieces", "fit pieces", "Join walls up as you draw"):
                self.assertNotIn(old, text, f)

    def test_auto_tile_shows_the_mirror_control(self):
        # the Auto tile tool applies Mirror to its box (website#611), so the control shows with it
        html = (ROOT / "templates" / "map.html").read_text("utf-8")
        tools = re.search(r'<label class="opt" data-tools="([^"]*)">Mirror\s*<select id="dtMirror"', html)
        self.assertIsNotNone(tools)
        self.assertIn("tidy", tools.group(1).split())
        # and drawtools.js shows an option by the words in its data-tools (spacing and quotes may vary)
        js = (ROOT / "static" / "map" / "drawtools.js").read_text("utf-8")
        self.assertRegex(js, r"""\.hidden\s*=\s*!\s*\w+\.dataset\.tools\.split\(\s*(["'`])\s\1\s*\)\.includes\(\s*\w+\s*\)""")

    def test_auto_tile_names(self):
        html = (ROOT / "templates" / "map.html").read_text("utf-8")
        self.assertIn('<input type="checkbox" id="dtAuto" checked> Auto tile as you draw</label>', html)
        self.assertRegex(html, r'id="dtTidySel"[^>]*>Auto tile</button>')
        self.assertIn('["tidy", "Auto tile", "t", "Auto tile: ', (ROOT / "static" / "map" / "drawtools.js").read_text("utf-8"))


if __name__ == "__main__":
    unittest.main()
