// Reads a zip in the browser (or node 18+): stored and deflated entries, through the platform's
// DecompressionStream. It reads the central directory, as the client's pack loader does, and
// checks each entry's CRC. Returns { ok: true, files: [{ path, data }] } or { ok: false, message }.
// Directory entries are skipped; anything a pack zip never needs (encryption, zip64, other
// compression methods) is refused in words.

import { crc32 } from "./zip.js";

const MAX_ENTRIES = 1024; // far over the 256 a pack may hold; it bounds the work before the checks run
const MAX_ENTRY = 16 * 1024 * 1024; // a pack unpacks to at most 16 MiB in all

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(bytes) {
  const fail = (message) => ({ ok: false, message });
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const u16 = (o) => dv.getUint16(o, true);
  const u32 = (o) => dv.getUint32(o, true);

  // The end of central directory record: within the last 65557 bytes (22 + a comment).
  let eocd = -1;
  for (let o = u8.length - 22; o >= Math.max(0, u8.length - 65557); o--) {
    if (u32(o) === 0x06054b50) { eocd = o; break; }
  }
  if (eocd < 0) return fail("This file is not a zip.");
  const count = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOffset = u32(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) return fail("This zip uses zip64, which packs never need.");
  if (u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0) return fail("This zip is split across several files.");
  if (count > MAX_ENTRIES) return fail(`This zip has ${count} entries; a pack has at most 256 files.`);
  if (cdOffset + cdSize > eocd) return fail("This zip is damaged: its directory runs past its end.");

  const dec = new TextDecoder("utf-8", { fatal: true });
  const files = [];
  let o = cdOffset;
  for (let n = 0; n < count; n++) {
    if (o + 46 > u8.length || u32(o) !== 0x02014b50) return fail("This zip is damaged: its directory is cut short.");
    const flags = u16(o + 8);
    const method = u16(o + 10);
    const crc = u32(o + 16);
    const packed = u32(o + 20);
    const size = u32(o + 24);
    const nameLen = u16(o + 28);
    const extraLen = u16(o + 30);
    const commentLen = u16(o + 32);
    const local = u32(o + 42);
    let path;
    try { path = dec.decode(u8.subarray(o + 46, o + 46 + nameLen)); }
    catch { return fail("A file name in this zip is not UTF-8."); }
    o += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/")) continue;
    if (flags & 1) return fail(`${path} is encrypted; packs can't be.`);
    if (method !== 0 && method !== 8) return fail(`${path} is compressed in a way packs don't use (method ${method}).`);
    if (size > MAX_ENTRY || packed > MAX_ENTRY) return fail(`${path} is too large for a pack.`);
    if (local + 30 > u8.length || u32(local) !== 0x04034b50) return fail(`This zip is damaged at ${path}.`);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + packed > u8.length) return fail(`This zip is damaged at ${path}: it is cut short.`);
    const raw = u8.subarray(start, start + packed);
    let data;
    if (method === 0) {
      data = raw.slice();
    } else {
      try { data = await inflateRaw(raw); }
      catch { return fail(`${path} does not unpack: the zip is damaged.`); }
    }
    if (data.length !== size || crc32(data) !== crc) return fail(`${path} does not unpack to what the zip says: the zip is damaged.`);
    files.push({ path, data });
  }
  return { ok: true, files };
}
