"""The Classic community tilesets in the build (static/tiles/classic.js, tools/classic_tilesets.mjs):
written to dist/ only when a folder of their source sheets is given, never kept in the repository, and
the two pickers told whether the build has them. Uses the synthetic sheet tests/tiles/classic-fixture.mjs
writes. Run: python3 -m unittest discover -s tests -v"""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest  # noqa: E402

ROOT = Path(build.ROOT)
NODE = shutil.which("node")


def make_site(d: Path, **kw) -> Path:
    src = d / "src"
    (src / "examples").mkdir(parents=True, exist_ok=True)
    make_zip(src / "examples" / "hello.zip", {}, man=manifest({}))
    sources = d / "sources.toml"
    sources.write_text(kw.pop("toml", SOURCE_TOML))
    out = d / "dist"
    build.build(out, local=src, sources_file=sources, cache=d / "c", releases={}, **kw)
    return out


@unittest.skipUnless(NODE, "node is needed")
class ClassicTilesets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        cls.sheets = d / "sheets"
        subprocess.run([NODE, str(ROOT / "tests" / "tiles" / "classic-fixture.mjs"), str(cls.sheets)], check=True)
        cls.with_ = make_site(d / "with", classic_tilesets=cls.sheets, classic_styles=cls.sheets / "styles.json")
        cls.without = make_site(d / "without")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_written_to_dist_with_an_index_and_the_pages_marked(self):
        folder = self.with_ / "create" / "tiles" / "classic"
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["fixture.bmp", "fixture.json", "index.json"])
        idx = json.loads((folder / "index.json").read_text("utf-8"))
        self.assertEqual(idx["collection"], "Classic community tilesets: rights unverified")
        self.assertEqual([s["id"] for s in idx["sheets"]], ["fixture"])
        lay = json.loads((folder / "fixture.json").read_text("utf-8"))
        self.assertNotIn("licence", lay)
        self.assertIn("not CC0", lay["notice"])
        self.assertEqual((folder / "fixture.bmp").read_bytes()[:2], b"BM")
        tiles = (self.with_ / "create" / "tiles" / "index.html").read_text("utf-8")
        self.assertIn('id="classicgroup" data-classic="1" hidden', tiles)
        editor = (self.with_ / "create" / "map" / "index.html").read_text("utf-8")
        self.assertIn('id="tilesetpick" aria-label="Tileset the map shows and keeps" data-classic="1"', editor)

    def test_without_a_source_the_build_has_none(self):
        self.assertFalse((self.without / "create" / "tiles" / "classic").exists())
        tiles = (self.without / "create" / "tiles" / "index.html").read_text("utf-8")
        self.assertIn('id="classicgroup" data-classic="" hidden', tiles)
        editor = (self.without / "create" / "map" / "index.html").read_text("utf-8")
        self.assertIn('data-classic=""', editor)
        self.assertFalse((self.without / "static" / "tiles" / "classic").exists())

    def test_a_wrong_sheet_or_config_stops_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            styles = json.loads((self.sheets / "styles.json").read_text("utf-8"))
            styles["sheets"][0]["styles"][0]["sha256"] = "0" * 64
            (d / "styles.json").write_text(json.dumps(styles))
            with self.assertRaisesRegex(build.PackError, "is not the sheet classic-styles.json names"):
                make_site(d / "a", classic_tilesets=self.sheets, classic_styles=d / "styles.json")
            with self.assertRaisesRegex(build.PackError, "needs rev"):
                make_site(d / "b", toml=SOURCE_TOML + '\n[classic_tilesets]\nrepo = "https://example.invalid/x"\npath = "s"\n')
            with self.assertRaisesRegex(build.PackError, "no folder"):
                make_site(d / "c", classic_tilesets=d / "missing")


class NothingKeptHere(unittest.TestCase):
    def test_no_classic_sheet_is_in_the_repository(self):
        # The classic sheets and anything built from them stay out of the repository (website#255):
        # only the style list (file names, checksums, block positions) and the tool are kept.
        files = subprocess.run(["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True, check=True).stdout.split()
        self.assertEqual([f for f in files if "classic" in f.lower() and f.lower().endswith((".bmp", ".bm2", ".png"))], [])
        self.assertEqual([f for f in files if Path(f).name.startswith("File0")], [])
        self.assertNotIn("classic_tilesets", "".join(
            line for line in (ROOT / "sources.toml").read_text("utf-8").splitlines(True) if not line.lstrip().startswith("#")))
        spec = json.loads((ROOT / "tools" / "classic-styles.json").read_text("utf-8"))
        for s in spec["sheets"]:
            for st in s["styles"]:
                self.assertNotIn("/", st["source"])


if __name__ == "__main__":
    unittest.main()
