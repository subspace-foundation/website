"""The pack creator's zips put to oss-pack's own validator, the client's pack checks.

Packs come from make_packs.mjs (the creator's modules, run in node). Every good pack must pass
`oss-pack validate`; every broken one must fail it with the same message the creator gives.
Set OSS_PACK to the oss-pack binary (CI builds it from oss-client at the pinned revision):

    OSS_PACK=path/to/oss-pack python3 -m unittest discover -s tests/create-e2e -v
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

NODE = shutil.which("node")
OSS_PACK = os.environ.get("OSS_PACK")


@unittest.skipUnless(NODE and OSS_PACK, "needs node and OSS_PACK (the oss-pack binary)")
class OssPackAcceptsCreatorPacks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name)
        res = subprocess.run([NODE, str(HERE / "make_packs.mjs"), str(cls.out)], cwd=ROOT,
                             check=True, capture_output=True, text=True)
        cls.summary = json.loads(res.stdout)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def validate(self, path):
        return subprocess.run([OSS_PACK, "validate", str(path)], capture_output=True, text=True)

    def test_every_kind_is_made(self):
        self.assertEqual(set(self.summary["good"]), {"blank", "script", "sound", "sheet", "everything", "lab-ship", "lab-set", "ogg"})
        self.assertGreaterEqual(len(self.summary["bad"]), 7)
        self.assertEqual(self.summary["bad"]["ogg-api-1"]["code"], "needs_api_2")

    def test_good_packs_pass(self):
        for name, info in self.summary["good"].items():
            with self.subTest(pack=name):
                path = self.out / "good" / f"{name}.zip"
                res = self.validate(path)
                self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
                self.assertIn(f"valid pack e2e.{name} 1.0.0", res.stdout)
                self.assertIn(f"{info['files']} file(s)", res.stdout)
                self.assertIn(info["sha256"], res.stdout)  # oss-pack's identity is the creator's
                self.assertEqual(build.read_pack(path).sha256, info["sha256"])

    def test_sheet_is_read(self):
        res = self.validate(self.out / "good" / "sheet.zip")
        self.assertIn("ship sheet id 7", res.stdout + res.stderr)

    def test_ship_lab_sheets_are_read(self):
        res = self.validate(self.out / "good" / "lab-ship.zip")
        self.assertIn("ship sheet id 2", res.stdout + res.stderr)
        res = self.validate(self.out / "good" / "lab-set.zip")
        for n in range(1, 9):
            self.assertIn(f"ship sheet id {n}", res.stdout + res.stderr)

    def test_broken_packs_fail_with_the_creators_message(self):
        for name, info in self.summary["bad"].items():
            with self.subTest(pack=name):
                res = self.validate(self.out / "bad" / f"{name}.zip")
                self.assertNotEqual(res.returncode, 0, f"oss-pack accepted {name}: {res.stdout}")
                if info["message"]:
                    self.assertIn(info["message"], res.stderr)

    def test_look_written_by_the_creator_reads_back(self):
        # An opened pack saved with a setting of every type: oss-pack accepts it, and the spec's
        # load_look (pack-format 0.5.0) reads every setting and both variants, with no problems.
        path = self.out / "good" / "look.zip"
        res = self.validate(path)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("valid pack e2e.look 1.0.0", res.stdout)
        self.assertIn(self.summary["look"]["sha256"], res.stdout)
        with zipfile.ZipFile(path) as z:
            manifest = tomllib.loads(z.read("manifest.toml").decode("utf-8"))
        look = build.load_look(manifest.get("setting"), manifest.get("variant"), manifest["files"])
        self.assertEqual(look["problems"], [])
        self.assertEqual([s["key"] for s in look["settings"]], self.summary["look"]["settings"])
        self.assertEqual(len(look["variants"]), self.summary["look"]["variants"])
        self.assertEqual(build.read_pack(path).sha256, self.summary["look"]["sha256"])

    def test_variants_made_in_the_creator_read_back(self):
        # The look pack with a new set and a variant copied from its default (one file replaced,
        # one gone back to the default's), as the Look tab's panel makes them: oss-pack accepts
        # it, and the spec's load_look reads every variant, and the setting that picks from the
        # new set, with no problems.
        path = self.out / "good" / "variants.zip"
        res = self.validate(path)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn(self.summary["variants"]["sha256"], res.stdout)
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            manifest = tomllib.loads(z.read("manifest.toml").decode("utf-8"))
        look = build.load_look(manifest.get("setting"), manifest.get("variant"), manifest["files"])
        self.assertEqual(look["problems"], [])
        self.assertEqual([f'{v["set"]}/{v["id"]}' for v in look["variants"]], self.summary["variants"]["variants"])
        self.assertEqual([s["key"] for s in look["settings"]], self.summary["variants"]["settings"])
        copy = self.summary["variants"]["copy"]
        self.assertIn(f"{copy}/wide.png", names)
        self.assertNotIn(f"{copy}/edge.png", names, "gone back to the default's")
        self.assertIn("assets/banner/default/edge.png", names)
        self.assertEqual(manifest["variant"][-1]["preview"], self.summary["variants"]["preview"])

    def test_skins_made_in_the_creator_are_drawn(self):
        # The Skins tab's sheets and roll image (spec page ship-visual, "Skins", "Roll images"):
        # oss-pack reads both skins with their names and ships, draws the hull's roll image made
        # from its art, keeps the pack's own sheet, and the pack is cosmetic. The thin skin's made
        # roll frames fail the rules, so the creator writes it without one.
        path = self.out / "good" / "skins.zip"
        res = self.validate(path)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn(self.summary["skins"]["sha256"], res.stdout)
        self.assertIn("ship sheet id 7: assets/ship-7.png, 40 frames of 32x32", res.stdout)
        self.assertIn('ship sheet id 1 "Ember": assets/skins/skin1.png, 40 frames of 36x36, a skin for Warbird, Javelin,'
                      " roll image assets/skins/skin1-roll.png\n", res.stdout)
        self.assertIn('ship sheet id 2 "Thin, the second": assets/skins/skin2.png, 40 frames of 36x36, a skin for Shark\n',
                      res.stdout)
        self.assertNotIn("won't be drawn", res.stdout + res.stderr)
        self.assertIn("off centre", self.summary["skins"]["second_roll"])
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            manifest = tomllib.loads(z.read("manifest.toml").decode("utf-8"))
        self.assertIs(manifest["cosmetic"], True)
        self.assertEqual([s["id"] for s in manifest["ship_sheet"]], [7, *self.summary["skins"]["ids"]])
        self.assertNotIn("assets/skins/skin2-roll.png", names)
        self.assertEqual(build.read_pack(path).sha256, self.summary["skins"]["sha256"])

    def test_a_cosmetic_start_is_a_pack_the_client_takes(self):
        # "Start a cosmetic pack": the pack "Make the pack" makes passes as it is, at script API 2
        # with the designer's files; the editor's first save, on the Skins tab, adds the first
        # skin's sheet and made roll image, which oss-pack draws, and the pack is cosmetic.
        made = self.out / "good" / "cosmetic-made.zip"
        res = self.validate(made)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn(self.summary["cosmetic-made"]["sha256"], res.stdout)
        with zipfile.ZipFile(made) as z:
            names = set(z.namelist())
            manifest = tomllib.loads(z.read("manifest.toml").decode("utf-8"))
        self.assertEqual(manifest["api_version"], 2)
        self.assertTrue({"scripts/designer/design.lua", "scripts/designer/runtime.lua", "scripts/main.lua"} <= names)

        path = self.out / "good" / "cosmetic-start.zip"
        res = self.validate(path)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn(self.summary["cosmetic-start"]["sha256"], res.stdout)
        sid, name = self.summary["cosmetic-start"]["id"], self.summary["cosmetic-start"]["skin"]
        self.assertIn(f'ship sheet id {sid} "{name}": assets/skins/skin{sid}.png, 40 frames of 36x36, a skin for Warbird,'
                      f" roll image assets/skins/skin{sid}-roll.png\n", res.stdout)
        self.assertNotIn("won't be drawn", res.stdout + res.stderr)
        with zipfile.ZipFile(path) as z:
            manifest = tomllib.loads(z.read("manifest.toml").decode("utf-8"))
            design = z.read("scripts/designer/design.lua").decode("utf-8")
        self.assertIs(manifest["cosmetic"], True)
        self.assertEqual([s["id"] for s in manifest["ship_sheet"]], [sid])
        self.assertIn("skins = {", design)
        self.assertEqual(build.read_pack(path).sha256, self.summary["cosmetic-start"]["sha256"])

    def test_a_skin_removed_after_reopening_goes_with_its_sheet(self):
        # The skins pack opened again and its first skin removed: its row and its sheet go
        # together, so every sheet left is drawn and the creator reads its own pack back.
        path = self.out / "good" / "skins-removed.zip"
        res = self.validate(path)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn(self.summary["skins-removed"]["sha256"], res.stdout)
        self.assertNotIn("won't be drawn", res.stdout + res.stderr)
        first, second = self.summary["skins"]["ids"]
        self.assertEqual(self.summary["skins-removed"]["ids"], [7, second])
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
        self.assertNotIn(f"assets/skins/skin{first}.png", names)
        self.assertNotIn(f"assets/skins/skin{first}-roll.png", names)
        self.assertIn(f"assets/skins/skin{second}.png", names)

    def test_a_skin_the_creator_refuses_is_not_drawn(self):
        # 144 solid pixels a frame: the Skins tab says why, and oss-pack won't draw it.
        res = self.validate(self.out / "good" / "thin-skin.zip")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("ship sheet 1 is invalid and won't be drawn", res.stdout)
        self.assertIn("at least 200 opaque pixels", res.stdout)
        self.assertEqual(self.summary["thin-skin"]["message"],
                         "Frame 0 has 144 solid pixels; a skin needs at least 200 in every frame.")

    def test_bad_hash_fails_everywhere(self):
        # The creator hashes what it zips, so it can't write this pack; the site's own reader
        # (what the Packs page uses) and oss-pack both refuse it.
        path = self.out / "bad" / "bad-hash.zip"
        self.assertIn("does not match its hash in [files]", self.validate(path).stderr)
        with self.assertRaises(build.PackError):
            build.read_pack(path)


if __name__ == "__main__":
    unittest.main()
