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
from test_build import SOURCE_TOML, make_zip, manifest  # noqa: E402

TILES = "assets/classic/graphics/tiles.bm2"
FAKE_BMP = b"BM" + bytes(60)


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
                           releases={})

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

    def test_no_third_party_tileset_in_the_repo(self):
        root = Path(build.ROOT)
        for f in (root / "static").rglob("*"):
            self.assertNotIn(f.suffix.lower(), {".bm2", ".lvl"}, f)
            self.assertNotEqual(f.name.lower(), "tiles.bmp", f)


if __name__ == "__main__":
    unittest.main()
