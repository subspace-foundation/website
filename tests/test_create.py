"""The pack creator's zips, read by Python's zipfile and the site's own pack checks.

Needs node 22+ on PATH (CI installs it); skipped without it.
"""

import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

NODE = shutil.which("node")


@unittest.skipUnless(NODE, "node is not installed")
class CreatorZip(unittest.TestCase):
    def make(self, mode=""):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        out = Path(tmp.name) / "creator.fixture-1.2.3.zip"
        args = [NODE, str(ROOT / "tests/create/make_pack.mjs"), str(out)] + ([mode] if mode else [])
        sha = subprocess.run(args, check=True, capture_output=True, text=True).stdout.strip()
        return out, sha

    def check(self, out, sha):
        with zipfile.ZipFile(out) as z:
            self.assertIsNone(z.testzip())  # every CRC and size agrees
            names = z.namelist()
            self.assertEqual(names, sorted(names, key=lambda n: n.encode()))
            for info in z.infolist():
                self.assertIn(info.compress_type, (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))
            m = tomllib.loads(z.read("manifest.toml").decode())
        self.assertEqual(m["name"], 'Fixture "quoted" \\ pack')
        self.assertEqual(m["description"], "Made by the website's pack creator code.\nSecond line.")
        self.assertEqual(m["api_version"], 1)
        self.assertEqual(m["ship_sheet"], [{"id": 1, "asset": "assets/ship-1.png"}])
        p = build.read_pack(out)  # manifest fields and every [files] hash
        self.assertEqual(p.sha256, sha)
        self.assertEqual(p.download, out.name)
        self.assertEqual(p.scripts, ["scripts/main.lua"])
        self.assertEqual(p.sounds, ["sounds/tone.wav"])
        self.assertEqual(p.ship_sheets, 1)

    def test_deflated(self):
        out, sha = self.make()
        self.check(out, sha)
        with zipfile.ZipFile(out) as z:
            self.assertEqual(z.getinfo("scripts/main.lua").compress_type, zipfile.ZIP_DEFLATED)

    def test_stored(self):
        self.check(*self.make("stored"))



@unittest.skipUnless(NODE, "node is not installed")
class CreatorTones(unittest.TestCase):
    def test_python_wave_reads_every_tone(self):
        import base64
        import io
        import json
        import wave

        js = (
            "import { TONES, wavBytes } from './static/create/sounds.js';"
            "const out = {};"
            "for (const k of Object.keys(TONES)) out[k] = Buffer.from(wavBytes(TONES[k].make())).toString('base64');"
            "console.log(JSON.stringify(out));"
        )
        res = subprocess.run([NODE, "--input-type=module", "-e", js], cwd=ROOT, check=True,
                             capture_output=True, text=True)
        tones = json.loads(res.stdout)
        self.assertGreaterEqual(len(tones), 4)
        for name, b64 in tones.items():
            with wave.open(io.BytesIO(base64.b64decode(b64))) as w:
                self.assertEqual((w.getnchannels(), w.getsampwidth(), w.getframerate()), (1, 1, 22050), name)
                self.assertGreater(w.getnframes(), 1000, name)
                self.assertEqual(len(w.readframes(w.getnframes())), w.getnframes(), name)


class CreateToolStrip(unittest.TestCase):
    """website#253: /create/'s strip links every creator tool the home page shows, in order; Pack
    creator 2 (/create/2/) stays unlinked while it is built."""

    def test_the_strip_links_every_tool_in_order(self):
        import re
        html = (ROOT / "templates/create.html").read_text("utf-8")
        strip = html[html.index('aria-label="Creator tools"'):]
        strip = strip[:strip.index("</nav>")]
        self.assertEqual(re.findall(r'<a href="([^"]+)"><b>([^<]+)</b></a>', strip), [
            ("#build-arena", "Build an arena"), ("/my-arenas/", "Game mode"), ("/create/map/", "Map editor"),
            ("/create/tiles/", "Tileset"), ("/create/lvz/", "LVZ studio"), ("/create/lab/", "Ship Lab"),
            ("#pack", "Pack creator"),
            ("/armory/", "Armory and Foundry")])

    def test_pack_creator_2_stays_unlinked(self):
        html = (ROOT / "templates/create.html").read_text("utf-8")
        self.assertNotIn("/create/2/", html)


if __name__ == "__main__":
    unittest.main()
