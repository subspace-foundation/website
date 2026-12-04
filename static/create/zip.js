// Zip writer for packs, in the browser or in node. It writes what oss-pack's own writer
// writes: entries in byte order of their paths, every entry dated 1980-01-01 00:00, no extra
// fields, no attributes, no comment, each entry deflated or stored when deflating does not
// make it smaller. The pack format allows only those two methods.

const enc = new TextEncoder();

let CRC_TABLE = null;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Raw deflate (no zlib header), or null where the platform cannot do it. */
export async function deflateRaw(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null; // an engine without "deflate-raw": store instead
  }
}

/** Compare two strings by their UTF-8 bytes, as oss-pack orders entries. */
export function byteOrder(a, b) {
  const x = enc.encode(a), y = enc.encode(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

const DOS_DATE = (1 << 5) | 1; // 1980-01-01

/**
 * A zip of `files` ([{ path, data: Uint8Array }]). `deflate` may be passed to replace the
 * compressor (tests use it to force stored entries).
 */
export async function writeZip(files, { deflate = deflateRaw } = {}) {
  const sorted = [...files].sort((a, b) => byteOrder(a.path, b.path));
  const parts = [], central = [];
  let offset = 0;
  for (const { path, data } of sorted) {
    const name = enc.encode(path);
    const packed = await deflate(data);
    const [method, body] = packed && packed.length < data.length ? [8, packed] : [0, data];
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    common(local, 4, method, crc, body.length, data.length, name.length);
    local.setUint16(28, 0, true); // extra length
    parts.push(new Uint8Array(local.buffer), name, body);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true); // made by: 2.0, MS-DOS
    common(cen, 6, method, crc, body.length, data.length, name.length);
    // extra, comment, disk, internal and external attributes stay 0
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);

    offset += 30 + name.length + body.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, sorted.length, true);
  end.setUint16(10, sorted.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

// The fields a local header and a central entry share, from "version needed" to the name length.
function common(v, at, method, crc, packed, size, nameLen) {
  v.setUint16(at, 20, true); // version needed: 2.0
  v.setUint16(at + 2, 0, true); // flags
  v.setUint16(at + 4, method, true);
  v.setUint16(at + 6, 0, true); // time 00:00
  v.setUint16(at + 8, DOS_DATE, true);
  v.setUint32(at + 10, crc, true);
  v.setUint32(at + 14, packed, true);
  v.setUint32(at + 18, size, true);
  v.setUint16(at + 22, nameLen, true);
}
