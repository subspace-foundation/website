"""The client's 8x12 font as a PNG for the site's pack demos.

    python3 tools/game_font.py <tallfont.bm2> static/game/tallfont.png

tallfont.bm2 (SubSpace/Continuum, as bundled in oss-client's assets/classic/graphics/) is a paletted
PNG: 384x192, eight colour rows of 96 glyphs, 48 a row. This writes the same pixels with black made
transparent, the way the game draws text. Nothing else changes.
"""
from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

from tools.wormhole_sprite import chunk, chunks, unfilter


def convert(src: bytes) -> bytes:
    got, idat = {}, b""
    for kind, body in chunks(src):
        if kind == b"IDAT":
            idat += body
        else:
            got.setdefault(kind, body)
    ihdr = got[b"IHDR"]
    w, h, depth, colour = struct.unpack(">IIBB", ihdr[:10])
    if colour != 3 or depth != 8 or b"PLTE" not in got:
        raise ValueError("expected an 8-bit paletted picture")
    plte = got[b"PLTE"]
    rows = unfilter(zlib.decompress(idat), w, h)
    trns = bytes(0 if plte[i:i + 3] == b"\0\0\0" else 255 for i in range(0, len(plte), 3))
    raw = b"".join(b"\0" + bytes(r) for r in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"PLTE", plte) + chunk(b"tRNS", trns)
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__.strip().splitlines()[2].strip(), file=sys.stderr)
        return 2
    Path(argv[1]).write_bytes(convert(Path(argv[0]).read_bytes()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
