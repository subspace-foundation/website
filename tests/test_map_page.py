"""The map editor's page in the build: /create/map/, its scripts, and the classic tileset copied from a
source (never kept in this repository). Run: python3 -m unittest discover -s tests -v"""
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

TILES = "assets/classic/graphics/tiles.bm2"
FAKE_BMP = b"BM" + bytes(60)
PNG = b"\x89PNG\r\n\x1a\n" + bytes(40)


class MapPage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.src = d / "src"
        (self.src / "examples").mkdir(parents=True)
        make_zip(self.src / "examples" / "hello.zip", {}, man=manifest({}))
        self.sources = d / "sources.toml"
        self.out = d / "dist"

    def tearDown(self):
        self.tmp.cleanup()

    def run_build(self, toml):
        self.sources.write_text(toml)
        return build.build(self.out, local=self.src, sources_file=self.sources, cache=self.out.parent / "c",
                           releases={}, oss_pack=NO_OSS_PACK)

    def test_page_and_tileset(self):
        (self.src / TILES).parent.mkdir(parents=True)
        (self.src / TILES).write_bytes(FAKE_BMP)
        self.run_build(SOURCE_TOML + f'classic_tiles = "{TILES}"\n')
        page = (self.out / "create" / "map" / "index.html").read_text("utf-8")
        self.assertIn("<title>Map editor · Create · Foundation</title>", page)
        self.assertIn('src="/static/map/page.js"', page)
        self.assertIn('href="/static/map/map.css"', page)
        self.assertEqual((self.out / "create" / "map" / "tiles.bm2").read_bytes(), FAKE_BMP)

    def test_no_tileset_still_builds(self):
        self.run_build(SOURCE_TOML)
        self.assertTrue((self.out / "create" / "map" / "index.html").exists())
        self.assertFalse((self.out / "create" / "map" / "tiles.bm2").exists())

    def test_named_but_missing_tileset_warns_and_builds(self):
        self.run_build(SOURCE_TOML + f'classic_tiles = "{TILES}"\n')
        self.assertFalse((self.out / "create" / "map" / "tiles.bm2").exists())

    def test_not_a_bmp_stops_the_build(self):
        (self.src / TILES).parent.mkdir(parents=True)
        (self.src / TILES).write_bytes(b"not a bitmap")
        with self.assertRaises(build.PackError):
            self.run_build(SOURCE_TOML + f'classic_tiles = "{TILES}"\n')

    def put_objects(self, names, data=PNG):
        (self.src / TILES).parent.mkdir(parents=True, exist_ok=True)
        (self.src / TILES).write_bytes(FAKE_BMP)
        for n in names:
            (self.src / TILES).with_name(f"{n}.bm2").write_bytes(data)

    def test_classic_object_sprites_are_copied_as_png(self):
        # website#237: over1-5.bm2 (PNG inside) from the classic tiles' folder, served as .png
        self.put_objects(build.CLASSIC_OBJECTS)
        self.run_build(SOURCE_TOML + f'classic_tiles = "{TILES}"\n')
        for n in build.CLASSIC_OBJECTS:
            self.assertEqual((self.out / "create" / "map" / f"{n}.png").read_bytes(), PNG)
            self.assertFalse((self.out / "create" / "map" / f"{n}.bm2").exists())

    def test_missing_or_not_png_object_sprites_are_left_to_the_fallback(self):
        self.put_objects(["over1", "over2"])
        (self.src / TILES).with_name("over3.bm2").write_bytes(FAKE_BMP)  # not a PNG
        self.run_build(SOURCE_TOML + f'classic_tiles = "{TILES}"\n')
        made = sorted(p.name for p in (self.out / "create" / "map").glob("over*"))
        self.assertEqual(made, ["over1.png", "over2.png"])

    def test_no_source_no_object_sprites(self):
        self.run_build(SOURCE_TOML)
        self.assertEqual(list((self.out / "create" / "map").glob("over*")), [])

    def test_the_fallback_sprites_need_no_csp_change(self):
        # the editor's own sprites are drawn into a canvas, the classic ones are same-origin files
        snippet = (Path(build.ROOT) / "deploy" / "Caddyfile.snippet").read_text()
        create = re.search(r'header @create Content-Security-Policy "([^"]+)"', snippet).group(1)
        self.assertIn("img-src 'self';", create)
        self.assertNotIn("blob:", create)
        self.assertNotIn("data:", create)
        page = (Path(build.ROOT) / "static" / "map" / "objects.js").read_text("utf-8")
        self.assertNotIn("toDataURL", page)
        self.assertNotIn("createObjectURL", page)

    def test_ids_the_script_needs_are_on_the_page(self):
        root = Path(build.ROOT)
        html = (root / "templates" / "map.html").read_text("utf-8")
        ids = set(re.findall(r'id="([^"]+)"', html))
        used = set()
        for f in ("page.js", "drawtools.js"):
            used |= set(re.findall(r'\$\("([A-Za-z]+)"\)', (root / "static" / "map" / f).read_text("utf-8")))
        self.assertEqual(sorted(used - ids), [])

    def test_publish_uploads_through_uploads_js_only(self):
        root = Path(build.ROOT)
        js = (root / "static" / "map" / "page.js").read_text("utf-8")
        self.assertIn('import { upload, uploadWords, SITE_MAX } from "../uploads.js"', js)
        self.assertNotRegex(js, r'[`"]/api/', "the endpoints are uploads.js's and armory-api.js's")
        self.assertIn('import { armory, armoryMessage } from "../armory-api.js"', js, "?armory= reads through armory-api.js")
        self.assertIn('id="publish"', (root / "templates" / "map.html").read_text("utf-8"))

    def test_lvz_layer_keeps_files_through_the_site(self):
        # website#337: the zone's LVZ layer, with its server's routes replaced by the site's: Your LVZ in
        # the Armory, the arena's files named by arena_content, put on through add_arena_file.
        root = Path(build.ROOT)
        js = (root / "static" / "map" / "lvz-layer.js").read_text("utf-8")
        self.assertNotRegex(js, r"[`\"']/arena/", "no Dare server routes")
        self.assertNotRegex(js, r'[`"]/api/', "the endpoints are armory-api.js's")
        self.assertEqual(sorted(set(re.findall(r'"(arena_content|add_arena_file|[a-z_]+_arena[a-z_]*)"', js))), ["add_arena_file", "arena_content"])
        self.assertEqual(re.findall(r"\bfetch\(", js), [], "stock art through the page's fetchImpl; the rest through the helpers")
        self.assertNotIn("innerHTML", re.sub(r"panel\.innerHTML = `[^`]*`", "", js), "text goes in with textContent")
        page = (root / "static" / "map" / "page.js").read_text("utf-8")
        self.assertIn('import("./lvz-layer.js")', page, "loaded on its own: a failure leaves the map editor working")
        self.assertNotIn('from "./lvz-layer.js"', page)
        self.assertIn("lvzLayer.publish(a)", page, "Put on puts the waiting .lvz files on the arena too")
        self.assertIn('id="lvzpanel"', (root / "templates" / "map.html").read_text("utf-8"))

    def test_toolbar_has_arena_name_save_and_put_on(self):
        # website#324: the Arena picker, the Name field, Save to my maps and Put on, and Your maps.
        root = Path(build.ROOT)
        html = (root / "templates" / "map.html").read_text("utf-8")
        bar = html[html.index('class="mapbar"'):html.index('id="filesnote"')]
        self.assertRegex(bar, r'<select id="arenapick">\s*<option value="">None: just a map</option>')
        self.assertRegex(bar, r'<input type="text" id="mapname"[^>]*value="map.lvl"')
        self.assertRegex(bar, r'<button type="button" id="libsave" disabled[^>]*>Save to my maps</button>')
        self.assertRegex(bar, r'<button[^>]*id="publish" disabled[^>]*>Put on an arena</button>')
        self.assertNotIn("Publish to my arena", html)
        side = html[html.index('class="mapside"'):]
        self.assertLess(side.index('id="libmaps"'), side.index("Random map"), "Your maps is at the top of the side panel")
        self.assertIn('id="libfile" accept=".lvl"', side)
        self.assertIn("Download keeps a copy here too.", side)

    def test_no_third_party_tileset_in_the_repo(self):
        root = Path(build.ROOT)
        for f in (root / "static").rglob("*"):
            self.assertNotIn(f.suffix.lower(), {".bm2", ".lvl"}, f)
            self.assertNotEqual(f.name.lower(), "tiles.bmp", f)


if __name__ == "__main__":
    unittest.main()
