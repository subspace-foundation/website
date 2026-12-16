"""My Armory's Default pictures (website#333): the game's own graphics, copied by the build from the
classic tiles' folder of the client source into dist/create/classic/graphics/ only, never kept in this
repository (ASSET_POLICY.md). static/armory/api.js reads index.json to find each sheet's file.
Run: python3 -m unittest discover -s tests -v"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

TILES = "assets/classic/graphics/tiles.bm2"
PNG = b"\x89PNG\r\n\x1a\n" + bytes(40)
BMP = b"BM" + bytes(60)
OUT = Path("create") / "classic" / "graphics"


class ArmoryClassicGraphics(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.src = d / "src"
        (self.src / "examples").mkdir(parents=True)
        make_zip(self.src / "examples" / "hello.zip", {}, man=manifest({}))
        self.sources = d / "sources.toml"
        self.out = d / "dist"
        self.folder = (self.src / TILES).parent
        self.folder.mkdir(parents=True)
        (self.src / TILES).write_bytes(BMP)

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, toml=SOURCE_TOML + f'classic_tiles = "{TILES}"\n'):
        self.sources.write_text(toml)
        build.build(self.out, local=self.src, sources_file=self.sources, cache=self.out.parent / "c",
                    releases={}, oss_pack=NO_OSS_PACK)

    def test_each_sheet_by_what_it_holds_with_an_index(self):
        (self.folder / "bombs.bm2").write_bytes(PNG)
        (self.folder / "ships.bm2").write_bytes(BMP)
        (self.folder / "Icons.bm2").write_bytes(PNG)  # the client's own spelling: matched without case
        (self.folder / "mines.bm2").write_bytes(b"neither")  # not a picture: left out
        (self.folder / "notasheet.bm2").write_bytes(PNG)  # not one the Armory shows: left out
        self.build()
        out = self.out / OUT
        self.assertEqual(sorted(p.name for p in out.iterdir()), ["bombs.png", "icons.png", "index.json", "ships.bmp"])
        self.assertEqual((out / "bombs.png").read_bytes(), PNG)
        self.assertEqual((out / "ships.bmp").read_bytes(), BMP)
        index = json.loads((out / "index.json").read_text("utf-8"))
        self.assertEqual(index["sheets"], {"bombs": "bombs.png", "icons": "icons.png", "ships": "ships.bmp"})

    def test_the_list_is_the_armory_kinds_and_ships(self):
        api = (Path(build.ROOT) / "static" / "armory" / "api.js").read_text("utf-8")
        kinds = {k for k in build.CLASSIC_GRAPHICS if f'K("{k}",' in api}
        self.assertEqual(set(build.CLASSIC_GRAPHICS) - kinds, {"ships"})

    def test_no_source_no_folder(self):
        self.build(SOURCE_TOML)
        self.assertFalse((self.out / OUT).exists())


if __name__ == "__main__":
    unittest.main()
