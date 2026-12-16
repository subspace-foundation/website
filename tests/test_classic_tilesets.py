"""The Classic community tilesets in the build (static/tiles/classic.js, docs/classic-tilesets.md):
copied to dist/ only from the pinned private repository (or a local copy of its folder), never kept in
this repository, skipped with a warning when it can't be had, and the two pickers told whether the build
has them. Uses the synthetic sheet tests/tiles/classic-fixture.mjs writes, made into a collection by
tools/classic_tilesets.mjs. Run: python3 -m unittest discover -s tests -v"""
import json
import tomllib
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

ROOT = Path(build.ROOT)
NODE = shutil.which("node")


def make_site(d: Path, **kw) -> Path:
    src = d / "src"
    (src / "examples").mkdir(parents=True, exist_ok=True)
    make_zip(src / "examples" / "hello.zip", {}, man=manifest({}))
    sources = d / "sources.toml"
    sources.write_text(kw.pop("toml", SOURCE_TOML))
    out = d / "dist"
    kw.setdefault("oss_pack", NO_OSS_PACK)  # hermetic unless a caller names one
    build.build(out, local=src, sources_file=sources, cache=d / "c", releases={}, **kw)
    return out


@unittest.skipUnless(NODE, "node is needed")
class ClassicTilesets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        sheets = d / "sheets"
        cls.made = d / "made"
        subprocess.run([NODE, str(ROOT / "tests" / "tiles" / "classic-fixture.mjs"), str(sheets)], check=True)
        subprocess.run([NODE, str(ROOT / "tools" / "classic_tilesets.mjs"), str(sheets), str(cls.made),
                        str(sheets / "styles.json")], check=True, stdout=subprocess.DEVNULL)
        cls.with_ = make_site(d / "with", classic_tilesets=cls.made)
        cls.without = make_site(d / "without")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_written_to_dist_with_an_index_and_the_pages_marked(self):
        folder = self.with_ / "create" / "tiles" / "classic"
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["fixture.bmp", "fixture.json", "index.json"])
        idx = json.loads((folder / "index.json").read_text("utf-8"))
        self.assertEqual(idx["collection"], "Classic community tilesets (rights unverified)")
        self.assertEqual(idx["sheets"][0]["sources"], [{"file": "Fixture0001.bmp", "year": "2003", "text": "Fixture Zone"}])
        self.assertEqual([s["id"] for s in idx["sheets"]], ["fixture"])
        lay = json.loads((folder / "fixture.json").read_text("utf-8"))
        self.assertNotIn("licence", lay)
        self.assertIn("not CC0", lay["notice"])
        self.assertIn("Rights unverified, no licence granted", lay["credit"])
        self.assertEqual((folder / "fixture.bmp").read_bytes(), (self.made / "fixture.bmp").read_bytes())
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

    def test_a_pin_that_cant_be_fetched_is_skipped_with_a_warning(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            out = make_site(d, toml=SOURCE_TOML + '\n[classic_tilesets]\nrepo = "file:///nonexistent/classic-tilesets"\n'
                                                  'rev = "' + "a" * 40 + '"\npath = "made"\n')
            self.assertFalse((out / "create" / "tiles" / "classic").exists())
            self.assertIn('data-classic=""', (out / "create" / "tiles" / "index.html").read_text("utf-8"))

    def test_required_but_missing_stops_the_build(self):
        # The Hub's deploy passes --require-classic-tilesets, so a pin it can't fetch, or no source at
        # all, stops the deploy rather than quietly dropping the sheets from the live site.
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            with self.assertRaisesRegex(build.PackError, "couldn't be fetched"):
                make_site(d / "a", require_classic_tilesets=True,
                          toml=SOURCE_TOML + '\n[classic_tilesets]\nrepo = "file:///nonexistent/classic-tilesets"\n'
                                              'rev = "' + "a" * 40 + '"\npath = "made"\n')
            with self.assertRaisesRegex(build.PackError, "no source"):
                make_site(d / "b", require_classic_tilesets=True)
            out = make_site(d / "c", require_classic_tilesets=True, classic_tilesets=self.made)
            self.assertTrue((out / "create" / "tiles" / "classic" / "index.json").is_file())

    def test_a_malformed_folder_or_config_stops_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            with self.assertRaisesRegex(build.PackError, "needs rev"):
                make_site(d / "a", toml=SOURCE_TOML + '\n[classic_tilesets]\nrepo = "https://example.invalid/x"\npath = "s"\n')
            with self.assertRaisesRegex(build.PackError, "no folder"):
                make_site(d / "b", classic_tilesets=d / "missing")
            broken = d / "broken"
            shutil.copytree(self.made, broken)
            (broken / "fixture.bmp").unlink()
            with self.assertRaisesRegex(build.PackError, "fixture.bmp or fixture.json is missing"):
                make_site(d / "c", classic_tilesets=broken)
            shutil.copy(self.made / "fixture.bmp", broken / "fixture.bmp")
            lay = json.loads((broken / "fixture.json").read_text("utf-8"))
            lay["licence"] = "CC0-1.0"
            (broken / "fixture.json").write_text(json.dumps(lay))
            with self.assertRaisesRegex(build.PackError, "has a licence"):
                make_site(d / "d", classic_tilesets=broken)


class NothingKeptHere(unittest.TestCase):
    def test_no_classic_sheet_is_in_the_repository(self):
        # The classic sheets and anything built from them stay out of the repository (website#255):
        # only the style list (file names, checksums, block positions) and the tool are kept. The build
        # takes the made sheets from the private repository, at the pin (website#273).
        files = subprocess.run(["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True, check=True).stdout.split()
        self.assertEqual([f for f in files if "classic" in f.lower() and f.lower().endswith((".bmp", ".bm2", ".png"))], [])
        self.assertEqual([f for f in files if Path(f).name.startswith("File0")], [])
        pin = tomllib.loads((ROOT / "sources.toml").read_text("utf-8"))["classic_tilesets"]
        self.assertEqual(pin["repo"], "https://github.com/subspace-foundation/classic-tilesets")
        self.assertRegex(pin["rev"], r"^[0-9a-f]{40}$")
        # the folder of made sheets only: the build never fetches the originals
        self.assertEqual(pin["path"], "sheets")
        self.assertEqual(set(pin), {"repo", "rev", "path"})
        spec = json.loads((ROOT / "tools" / "classic-styles.json").read_text("utf-8"))
        for s in spec["sheets"]:
            for st in s["styles"]:
                self.assertNotIn("/", st["source"])


if __name__ == "__main__":
    unittest.main()
