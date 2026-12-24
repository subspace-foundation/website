// Ogg Vorbis files for tests, made by hand: real Ogg pages (CRC left 0, which the page never
// checks) carrying a Vorbis identification header and a last page that gives the length.

/** One Ogg page: the 27-byte header, a segment table for `packet`, then the packet. CRC left 0. */
export function oggPage(packet, { serial = 7, granule = 0, flags = 0, seq = 0 } = {}) {
  const segs = [];
  for (let n = packet.length; ; n -= 255) { segs.push(Math.min(n, 255)); if (n < 255) break; }
  const b = new Uint8Array(27 + segs.length + packet.length);
  const dv = new DataView(b.buffer);
  b.set([0x4f, 0x67, 0x67, 0x53], 0); // OggS
  b[5] = flags;
  dv.setUint32(6, granule % 2 ** 32, true);
  dv.setUint32(10, Math.floor(granule / 2 ** 32), true);
  dv.setUint32(14, serial, true);
  dv.setUint32(18, seq, true);
  b[26] = segs.length;
  b.set(segs, 27);
  b.set(packet, 27 + segs.length);
  return b;
}

/** An Ogg Vorbis file as far as its header and length go: the identification page, a page of
 * (made-up) audio, and the last page with the granule position. `head` replaces the header packet. */
export function ogg({ channels = 2, rate = 44100, samples = 441000, version = 0, head, serial = 7 } = {}) {
  const id = new Uint8Array(30);
  const dv = new DataView(id.buffer);
  id[0] = 1;
  id.set([...new TextEncoder().encode("vorbis")], 1);
  dv.setUint32(7, version, true);
  id[11] = channels;
  dv.setUint32(12, rate, true);
  id[28] = 0xb8; id[29] = 1;
  const pages = [oggPage(head ?? id, { serial, flags: 2 }), oggPage(new Uint8Array(300).fill(9), { serial, granule: samples / 2, seq: 1 }),
    oggPage(new Uint8Array(40).fill(3), { serial, granule: samples, flags: 4, seq: 2 })];
  const out = new Uint8Array(pages.reduce((n, pg) => n + pg.length, 0));
  let at = 0;
  for (const pg of pages) { out.set(pg, at); at += pg.length; }
  return out;
}
