import hashlib
import io
import json
import struct
import tempfile
import unittest
import zipfile
import zlib
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import patch

import build


class Look(unittest.TestCase):
    def test_vectors(self):
        for name, reader in (("look", build.load_look), ("look-values", build.read_look_value)):
            path = Path(__file__).parent / "vectors" / "look" / (name + ".json")
            for case in json.loads(path.read_text())["cases"]:
                with self.subTest(case=case["id"]):
                    result = reader(**case["input"])
                    if name == "look-values":
                        result = {"value": result}
                    self.assertEqual(result, case["expect"]["ok"])


def png(w, h):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes((w + 1) * h))) + chunk(b"IEND", b""))


VARIANT = """
[[variant]]
set = "sky"
id = "blue"
name = "Blue"
dir = "art"
preview = "art/day.png"
"""


class Catalogue(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.url = "/static/shots/variants/demo/sky/blue.png"

    def bundle(self, look="", files=None, size=None, version="1.0.0", cosmetic=False):
        files = dict(files or {})
        files["art/pad"] = b""
        meta = f'id="demo"\nversion="{version}"\nname="Demo"\n'
        flag = str(cosmetic).lower()

        def pack():
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                manifest = "pack_" + meta + f'api_version=2\ncosmetic={flag}\n' + look + "\n[files]\n"
                for name, data in files.items():
                    z.writestr(name, data)
                    manifest += f'"{name}"="{hashlib.sha256(data).hexdigest()}"\n'
                z.writestr("manifest.toml", manifest)
            return buf.getvalue()

        if size:
            files["art/pad"] = bytes(size - len(pack()))
        body = pack()
        path = self.root / f"demo-{version}.feature.zip"
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("feature.toml", meta + 'summary="Test"\nlicense="MIT"\n[pack]\n' + meta
                       + f'cosmetic={flag}\nsha256="{hashlib.sha256(body).hexdigest()}"')
            z.writestr(f"pack/demo-{version}.zip", body)
        with redirect_stderr(io.StringIO()) as err, patch.object(build, "ROOT", self.root):
            feature = build.read_bundle(path)
        self.errors = err.getvalue()
        return feature

    def test_catalogue(self):
        self.assertNotIn("look", self.bundle().to_json(""))
        types = dict(color='default="#aaBBcc"', text='default=""', int="default=1", number="default=1.5",
                     bool="", choice='choices=[{id="a",name="A"}]', variant='from="sky"',
                     anchor='default={anchor="tl"}', scale="", volume="")
        settings = "".join(f'[[setting]]\nkey="{t}"\nname="{t}"\ntype="{t}"\n{extra}\n' for t, extra in types.items())
        files = {"art/day.png": png(1280, 720), "art/day-thumb.png": png(320, 180)}
        old = self.bundle(VARIANT, files)
        f = self.bundle(VARIANT + settings, files, version="2.0.0")
        self.assertEqual(self.errors, "")
        build.newest_with_history([(old, None), (f, None)])
        build.write_variant_stills(f, self.root)
        entry = json.loads(json.dumps(f.to_json("")))
        self.assertEqual([s["type"] for s in entry["look"]["settings"]], list(types))
        v = entry["look"]["variants"][0]
        self.assertEqual(v["preview"], self.url)
        for key, name in (("preview", "art/day.png"), ("thumb", "art/day-thumb.png")):
            self.assertEqual((self.root / v[key][1:]).read_bytes(), files[name])
        url = entry["versions"]["1.0.0"]["look"]["variants"][0]["preview"]
        self.assertNotEqual(url, self.url)
        self.assertEqual((self.root / url[1:]).read_bytes(), files["art/day.png"])

    def test_fallback(self):
        f = self.bundle(VARIANT.split("preview")[0])
        self.assertIsNone(f.look["variants"][0]["preview"])
        self.assertEqual(f.look["variants"][0]["name"], "Blue")
        still = self.root / self.url[1:]
        still.parent.mkdir(parents=True)
        still.write_bytes(png(1280, 720))
        f = self.bundle(VARIANT, {"art/day.png": png(640, 360)})
        self.assertIn("1280x720", self.errors)
        self.assertEqual(f.look["variants"][0]["preview"], self.url)
        self.assertFalse(f.variant_images)

    def test_optional_thumbnail(self):
        files = {"art/day.png": png(1280, 720)}
        f = self.bundle(VARIANT, files)
        self.assertEqual(f.variant_images, {self.url: files["art/day.png"]})
        self.assertNotIn("thumb", f.look["variants"][0])
        files["art/day-thumb.png"] = png(128, 72)
        f = self.bundle(VARIANT, files)
        self.assertIn("320x180", self.errors)
        self.assertIsNone(f.look["variants"][0]["preview"])
        self.assertFalse(f.variant_images)

    def test_bad_look(self):
        f = self.bundle('[[setting]]\nkey="BAD"\n')
        self.assertIn("setting_key", self.errors)
        self.assertNotIn("look", f.to_json(""))

    def test_warning(self):
        for size in (2621440, 2621441):
            self.bundle(size=size)
            self.assertEqual("2.5 MiB" in self.errors, size > 2621440)
        self.bundle(size=2621441, cosmetic=True)
        self.assertEqual(self.errors, "")
        self.bundle("game_hud=1\n", size=2621441, cosmetic=True)
        self.assertIn("2.5 MiB", self.errors)
