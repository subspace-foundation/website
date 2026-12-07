// Reads a zip in the browser (or node 18+) the way the client's pack loader does: the central
// directory, then each entry checked against its local header, its declared size and its CRC.
// Deflated entries go through the platform's DecompressionStream, and inflating stops one byte
// past the declared size, so a zip that lies about its sizes can't fill memory. The checks on
// what may be in a pack are open.js's; this file only reads.

import { crc32 } from "./zip.js";

/**
 * The central directory: [{ name, flags, method, crc, compressed, size, external, local, dir }],
 * or null when the bytes aren't a zip this reader (and the client) can read.
 */
export function centralDirectory(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const u16 = (o) => (o + 2 <= u8.length ? dv.getUint16(o, true) : null);
  const u32 = (o) => (o + 4 <= u8.length ? dv.getUint32(o, true) : null);
  let eocd = -1;
  for (let o = u8.length - 22; o >= Math.max(0, u8.length - 65557); o--) {
    if (u32(o) === 0x06054b50) { eocd = o; break; }
  }
  if (eocd < 0) return null;
  const count = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOffset = u32(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff || cdOffset + cdSize > eocd) return null;
  const dec = new TextDecoder(); // as the client: a bad byte in a name becomes U+FFFD, and the path check refuses it
  const out = [];
  let at = cdOffset;
  for (let n = 0; n < count; n++) {
    if (u32(at) !== 0x02014b50 || at + 46 > u8.length) return null;
    const nameLen = u16(at + 28), extraLen = u16(at + 30), commentLen = u16(at + 32);
    if (at + 46 + nameLen > u8.length) return null;
    const raw = u8.subarray(at + 46, at + 46 + nameLen);
    const name = dec.decode(raw);
    out.push({
      name, raw, flags: u16(at + 8), method: u16(at + 10), crc: u32(at + 16), compressed: u32(at + 20),
      size: u32(at + 24), external: u32(at + 38), local: u32(at + 42), dir: name.endsWith("/"),
    });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

class Corrupt extends Error {}

/** At most `limit` bytes of a raw deflate stream (one past an entry's size is enough to tell). */
async function inflateAtMost(bytes, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      total += value.length;
      if (total >= limit) { reader.cancel().catch(() => {}); break; }
    }
  } catch {
    throw new Corrupt();
  }
  const out = new Uint8Array(Math.min(total, limit));
  let o = 0;
  for (const p of parts) {
    const n = Math.min(p.length, out.length - o);
    out.set(p.subarray(0, n), o);
    o += n;
    if (o >= out.length) break;
  }
  return out;
}

/**
 * An entry's contents, checked against its local header (the same name), its declared size and
 * its CRC-32; or null when they don't match (the client's "corrupt").
 */
export async function readEntry(u8, e) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const at = e.local;
  if (at + 30 > u8.length || dv.getUint32(at, true) !== 0x04034b50) return null;
  const nameLen = dv.getUint16(at + 26, true), extraLen = dv.getUint16(at + 28, true);
  if (at + 30 + nameLen > u8.length) return null;
  const local = u8.subarray(at + 30, at + 30 + nameLen);
  if (local.length !== e.raw.length || local.some((b, i) => b !== e.raw[i])) return null;
  const start = at + 30 + nameLen + extraLen;
  if (start + e.compressed > u8.length) return null;
  const data = u8.subarray(start, start + e.compressed);
  let out;
  if (e.method === 0) out = data.slice();
  else {
    try { out = await inflateAtMost(data, e.size + 1); }
    catch { return null; }
  }
  if (out.length !== e.size || crc32(out) !== e.crc) return null;
  return out;
}

/**
 * Every file in a zip, with no pack checks: { ok: true, files: [{ path, data }] } or
 * { ok: false, message }. Directory entries are left out.
 */
export async function readZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const entries = centralDirectory(u8);
  if (!entries) return { ok: false, message: "The pack is not a readable zip archive." };
  const files = [];
  for (const e of entries) {
    if (e.dir) continue;
    if (e.method !== 0 && e.method !== 8 || e.flags & 1)
      return { ok: false, message: `${e.name} is encrypted or uses a compression method other than stored or deflate.` };
    const data = await readEntry(u8, e);
    if (!data) return { ok: false, message: `${e.name} is damaged: its contents do not match the zip directory.` };
    files.push({ path: e.name, data });
  }
  return { ok: true, files };
}
