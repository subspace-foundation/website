"""tools/wormhole_sprite.py: the game's 4x6 frame grid becomes one strip, black transparent."""

import struct
import sys
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tools import wormhole_sprite as ws  # noqa: E402


def paletted_png(w, h, rows, filt=0):
    raw = b"".join(bytes([filt]) + bytes(r) for r in rows)
    plte = bytes([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
    return (b"\x89PNG\r\n\x1a\n" + ws.chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0))
            + ws.chunk(b"PLTE", plte) + ws.chunk(b"IDAT", zlib.compress(raw)) + ws.chunk(b"IEND", b""))


def read(png):
    got, idat = {}, b""
    for kind, body in ws.chunks(png):
        if kind == b"IDAT":
            idat += body
        else:
            got[kind] = body
    w, h = struct.unpack(">II", got[b"IHDR"][:8])
    return w, h, got, ws.unfilter(zlib.decompress(idat), w, h)


class Sprite(unittest.TestCase):
    def test_grid_becomes_row_major_strip(self):
        F = ws.FRAME
        # 2x2 grid of frames; frame k is filled with palette index k (0 = black).
        rows = [[(y // F) * 2 + (x // F) for x in range(2 * F)] for y in range(2 * F)]
        w, h, got, out = read(ws.convert(paletted_png(2 * F, 2 * F, rows)))
        self.assertEqual((w, h), (4 * F, F))
        self.assertEqual([out[0][k * F] for k in range(4)], [0, 1, 2, 3])
        self.assertEqual(got[b"tRNS"], bytes([0, 255, 255, 255]))  # only black is see-through

    def test_still_is_the_first_frame(self):
        F = ws.FRAME
        rows = [[(y // F) * 2 + (x // F) for x in range(2 * F)] for y in range(2 * F)]
        w, h, _, out = read(ws.convert(paletted_png(2 * F, 2 * F, rows), frames=1))
        self.assertEqual((w, h), (F, F))
        self.assertEqual(set(out[0]), {0})

    def test_mark_is_self_contained(self):
        # Other pages copy static/art/ as is: the stylesheet may only point beside itself.
        art = Path(__file__).resolve().parent.parent / "static/art"
        css = (art / "wormhole.css").read_text()
        import re
        urls = re.findall(r'url\("?([^")]+)"?\)', css)
        self.assertEqual(urls, ["wormhole.png"])
        self.assertEqual(set(re.findall(r"var\((--[a-z-]+)", css)),
                         {"--wormhole-size", "--wormhole-font", "--wormhole-ink"})  # its own knobs only
        self.assertIn(".wormhole-logo", css)
        self.assertNotIn("SubSpace", css.split("*/", 1)[1])  # the lead: no kicker in the logo
        self.assertIn("prefers-reduced-motion", css)
        for f in ("wormhole.png", "wormhole-still.png"):
            self.assertTrue((art / f).is_file(), f)

    def test_filtered_rows_decode(self):
        F = ws.FRAME
        rows = [[1] * F for _ in range(F)]
        sub = [[1] + [0] * (F - 1) for _ in range(F)]  # Sub filter: every pixel equals the first
        a = read(ws.convert(paletted_png(F, F, rows)))[3]
        b = read(ws.convert(paletted_png(F, F, sub, filt=1)))[3]
        self.assertEqual(a, b)

    def test_refuses_odd_sizes(self):
        with self.assertRaises(ValueError):
            ws.convert(paletted_png(81, 80, [[0] * 81] * 80))
        with self.assertRaises(ValueError):
            ws.convert(b"BM not a png")


if __name__ == "__main__":
    unittest.main()
