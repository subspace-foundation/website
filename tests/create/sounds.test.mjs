import { test } from "node:test";
import assert from "node:assert/strict";
import { readWave, waveChannels, describeWave, wavBytes, soundPath, isSound, TONES, TONE_RATE, checkSounds, toneSound } from "../../static/create/sounds.js";

// A WAV with the fields given; `extra` chunks go before "data".
function wav({ tag = 1, channels = 1, rate = 8000, bits = 8, data = new Uint8Array(100).fill(128), extra = [], fmtLen = 16, ext } = {}) {
  const chunks = [];
  const fmt = new Uint8Array(fmtLen);
  const f = new DataView(fmt.buffer);
  f.setUint16(0, tag, true); f.setUint16(2, channels, true); f.setUint32(4, rate, true);
  f.setUint32(8, rate * channels * bits / 8, true); f.setUint16(12, channels * bits / 8, true); if (fmtLen >= 16) f.setUint16(14, bits, true);
  if (ext !== undefined) f.setUint16(24, ext, true);
  chunks.push(["fmt ", fmt], ...extra, ["data", data]);
  const size = 12 + chunks.reduce((n, [, b]) => n + 8 + b.length + (b.length & 1), 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const put = (at, s) => { for (let k = 0; k < 4; k++) out[at + k] = s.charCodeAt(k); };
  put(0, "RIFF"); v.setUint32(4, size - 8, true); put(8, "WAVE");
  let at = 12;
  for (const [id, b] of chunks) { put(at, id); v.setUint32(at + 4, b.length, true); out.set(b, at + 8); at += 8 + b.length + (b.length & 1); }
  return out;
}

test("reads 8-bit mono", () => {
  const w = readWave(wav());
  assert.equal(w.ok, true);
  assert.deepEqual([w.sampleRate, w.channels, w.bits, w.frames], [8000, 1, 8, 100]);
  assert.equal(describeWave(w), "0.01 s, 8000 Hz, 8-bit mono");
});

test("reads 16-bit stereo and 24-bit, skipping other chunks (odd lengths padded)", () => {
  const d16 = new Uint8Array(400);
  new DataView(d16.buffer).setInt16(0, -32768, true);
  new DataView(d16.buffer).setInt16(2, 16384, true);
  const w = readWave(wav({ channels: 2, bits: 16, rate: 44100, data: d16, extra: [["LIST", new Uint8Array(5)]] }));
  assert.equal(w.ok, true);
  assert.equal(w.frames, 100);
  assert.equal(describeWave(w), `${(100 / 44100).toFixed(2)} s, 44100 Hz, 16-bit stereo`);
  const [l, r] = waveChannels(w);
  assert.equal(l[0], -1);
  assert.equal(r[0], 0.5);
  const w24 = readWave(wav({ bits: 24, data: new Uint8Array(30) }));
  assert.equal(w24.ok, true);
  assert.equal(w24.frames, 10);
});

test("8-bit samples map to -1..1 the way the client does", () => {
  const w = readWave(wav({ data: Uint8Array.of(0, 128, 255, 64) }));
  assert.deepEqual([...waveChannels(w)[0]], [-1, 0, 127 / 128, -0.5]);
});

test("extensible PCM is PCM", () => {
  assert.equal(readWave(wav({ tag: 0xfffe, fmtLen: 40, ext: 1, bits: 16, data: new Uint8Array(8) })).ok, true);
  assert.match(readWave(wav({ tag: 0xfffe, fmtLen: 40, ext: 3, bits: 16, data: new Uint8Array(8) })).message, /compressed/);
});

test("a data chunk longer than the file is cut, as the client does", () => {
  const b = wav();
  new DataView(b.buffer).setUint32(40, 100000, true);
  const w = readWave(b);
  assert.equal(w.ok, true);
  assert.equal(w.frames, 100);
});

test("refuses what the client can't play, with plain messages", () => {
  const cases = [
    [new TextEncoder().encode("ID3 this is an mp3"), /not a WAV file/],
    [new TextEncoder().encode("RIFF\0\0\0\0WAVX"), /not a WAV file/],
    [wav({ tag: 2 }), /compressed/],
    [wav({ channels: 9, data: new Uint8Array(18) }), /9 channels/],
    [wav({ rate: 500000 }), /500000 Hz/],
    [wav({ bits: 32, data: new Uint8Array(8) }), /32-bit/],
    [wav({ fmtLen: 14 }), /cut short/],
    [wav({ data: new Uint8Array(0) }), /no sound/],
  ];
  for (const [bytes, re] of cases) {
    const w = readWave(bytes);
    assert.equal(w.ok, false);
    assert.match(w.message, re);
  }
  // No data chunk at all.
  const b = wav();
  b.set(new TextEncoder().encode("junk"), 36);
  assert.match(readWave(b).message, /no sound data/);
  // No fmt chunk.
  const c = wav();
  c.set(new TextEncoder().encode("junk"), 12);
  assert.match(readWave(c).message, /no format chunk/);
});

test("generated tones are valid 8-bit mono WAVs at 22050 Hz", () => {
  for (const [key, t] of Object.entries(TONES)) {
    const samples = t.make();
    assert.ok(samples.every((s) => s >= -1 && s <= 1), key);
    const w = readWave(wavBytes(samples));
    assert.equal(w.ok, true, key);
    assert.deepEqual([w.sampleRate, w.channels, w.bits, w.frames], [TONE_RATE, 1, 8, samples.length], key);
    assert.ok(w.seconds > 0.05 && w.seconds < 2, key);
  }
  // Same bytes every time, so a pack's identity doesn't change on rebuild.
  assert.deepEqual(wavBytes(TONES.chime.make()), wavBytes(TONES.chime.make()));
  // Odd sample counts get the pad byte the format needs.
  assert.equal(wavBytes(new Float32Array(3)).length, 48);
});

test("sound paths", () => {
  assert.equal(soundPath("Laser Shot.WAV"), "sounds/laser-shot.wav");
  assert.equal(soundPath("old.wa2"), "sounds/old.wa2");
  assert.equal(soundPath("beep"), "sounds/beep.wav");
  assert.equal(soundPath("beep.mp3"), "sounds/beep.wav");
  assert.equal(soundPath("!!!"), "sounds/file.wav");
  assert.ok(isSound("sounds/a.wav") && isSound("sounds/a.wa2"));
  assert.ok(!isSound("assets/a.wav") && !isSound("sounds/a.txt"));
});

test("checkSounds: the designer adds sounds with v1's checks and messages", () => {
  const r = checkSounds([{ name: "Double Kill.WAV", data: wav() }, { name: "voice.wa2", data: wav({ channels: 2, bits: 16 }) },
    { name: "notes.txt", data: new Uint8Array([1, 2, 3]) }]);
  assert.deepEqual(r.added.map((a) => a.path), [soundPath("Double Kill.WAV"), "sounds/voice.wa2"]);
  assert.ok(r.added.every((a) => isSound(a.path)));
  assert.equal(r.ok, false);
  assert.match(r.message, /^Added sounds\/.+\.wav, sounds\/voice\.wa2\. Not added: notes\.txt: /);
  assert.equal(r.message.split("notes.txt: ")[1], readWave(new Uint8Array([1, 2, 3])).message);
  const one = checkSounds([{ name: "a.wav", data: wav() }]);
  assert.deepEqual([one.ok, one.message], [true, "Added sounds/a.wav."]);
});

test("toneSound: a tone as a named pack sound", () => {
  for (const kind of Object.keys(TONES)) {
    const t = toneSound(kind);
    assert.equal(t.path, `sounds/${kind}.wav`);
    assert.equal(readWave(t.data).ok, true);
    assert.equal(readWave(t.data).sampleRate, TONE_RATE);
  }
  assert.equal(toneSound("chime", "  Kill Ding ").path, soundPath("Kill Ding"));
});
