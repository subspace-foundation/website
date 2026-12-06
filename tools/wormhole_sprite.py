"""Turn the game's wormhole art (over5.bm2) into the home page's sprite strip.

over5.bm2 is an 8-bit paletted PNG: 24 frames of 80x80 in a 4x6 grid, read row by row
(oss-client's Region::frame). The game keys pure black as transparent. This writes the
frames left to right in one 1920x80 strip, with black transparent, for a CSS steps()
animation, and optionally the first frame alone as the still. Standard library only.

    python3 tools/wormhole_sprite.py <oss-client>/assets/classic/graphics/over5.bm2 \
        static/art/wormhole.png static/art/wormhole-still.png
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

FRAME = 80


def chunks(data: bytes):
    pos = 8
    while pos < len(data):
        (n,) = struct.unpack(">I", data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        yield kind, data[pos + 8:pos + 8 + n]
        pos += 12 + n


def unfilter(raw: bytes, w: int, h: int) -> list[bytearray]:
    # 1 byte per pixel, so the filter's left neighbour is one byte back.
    rows, prev, pos = [], bytearray(w), 0
    for _ in range(h):
        f, line = raw[pos], bytearray(raw[pos + 1:pos + 1 + w])
        pos += 1 + w
        for i in range(w):
            a = line[i - 1] if i else 0
            b, c = prev[i], (prev[i - 1] if i else 0)
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
            elif f != 0:
                raise ValueError(f"bad filter {f}")
        rows.append(line)
        prev = line
    return rows


def chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def convert(src: bytes, frames: int | None = None) -> bytes:
    """The strip of every frame, or of the first `frames` frames (1 gives the still)."""
    if src[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG-format bm2")
    got = dict()
    idat = b""
    for kind, body in chunks(src):
        if kind == b"IDAT":
            idat += body
        else:
            got.setdefault(kind, body)
    w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", got[b"IHDR"])
    if (depth, ctype, interlace) != (8, 3, 0) or w % FRAME or h % FRAME:
        raise ValueError("expected an 8-bit paletted, non-interlaced sheet of 80x80 frames")
    rows = unfilter(zlib.decompress(idat), w, h)
    cols, n = w // FRAME, (w // FRAME) * (h // FRAME)
    n = min(n, frames or n)
    out = []
    for y in range(FRAME):
        line = bytearray()
        for k in range(n):
            fx, fy = (k % cols) * FRAME, (k // cols) * FRAME
            line += rows[fy + y][fx:fx + FRAME]
        out.append(b"\x00" + bytes(line))
    plte = got[b"PLTE"]
    trns = bytes(0 if plte[i:i + 3] == b"\x00\x00\x00" else 255 for i in range(0, len(plte), 3))
    ihdr = struct.pack(">IIBBBBB", n * FRAME, FRAME, 8, 3, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"PLTE", plte) + chunk(b"tRNS", trns)
            + chunk(b"IDAT", zlib.compress(b"".join(out), 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    src = Path(sys.argv[1]).read_bytes()
    Path(sys.argv[2]).write_bytes(convert(src))
    if len(sys.argv) > 3:
        Path(sys.argv[3]).write_bytes(convert(src, frames=1))
