import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readWave, waveChannels, describeWave, wavBytes, soundPath, isSound, TONES, TONE_RATE, checkSounds, toneSound,
  PACK_SOUND, packSoundProblem, packSoundNote, checkPackSounds, oggPath, isOgg, luaSoundCalls,
} from "../../static/create/sounds.js";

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

test("a pack's sound limits: what the client refuses, and what it only cuts off", () => {
  assert.deepEqual(PACK_SOUND, { channels: [1, 2], minRate: 8000, maxRate: 48000, bits: [8, 16], maxSeconds: 10 });
  const w = (o) => readWave(wav(o));
  assert.equal(packSoundProblem(w({ channels: 1, rate: 8000, bits: 8 })), null);
  assert.equal(packSoundProblem(w({ channels: 2, rate: 48000, bits: 16 })), null);
  // A sound outside these plays nothing, so it's refused: a client MUST (pack-format "Sound limits").
  assert.match(packSoundProblem(w({ channels: 3, data: new Uint8Array(30) })), /^A pack's sounds are mono or stereo: save this as 1 or 2 channels\.$/);
  assert.match(packSoundProblem(w({ rate: 7999 })), /8000 to 48000 Hz/);
  assert.match(packSoundProblem(w({ rate: 48001 })), /8000 to 48000 Hz/);
  // 24-bit and over ten seconds play, so they're a note, not a refusal.
  assert.equal(packSoundProblem(w({ bits: 24, data: new Uint8Array(30) })), null);
  assert.equal(packSoundProblem(w({ rate: 8000, data: new Uint8Array(88000) })), null);
  assert.equal(packSoundNote(w({ channels: 1, rate: 8000, bits: 8 })), null);
  assert.match(packSoundNote(w({ bits: 24, data: new Uint8Array(30) })), /24-bit samples are outside a pack's 8- or 16-bit/);
  assert.match(packSoundNote(w({ rate: 8000, data: new Uint8Array(88000) })), /at most 10 seconds and is cut off after that/);
  assert.equal(packSoundNote(w({ rate: 8000, data: new Uint8Array(80000) })), null, "ten seconds exactly is in");
});

test("checkPackSounds: refuses what the client refuses, adds and notes the rest, takes .ogg as it is", () => {
  const r = checkPackSounds([
    { name: "Ding.WAV", data: wav() },
    { name: "long.wav", data: wav({ rate: 8000, data: new Uint8Array(88000) }) },
    { name: "Theme Song.OGG", data: new TextEncoder().encode("OggS") },
    { name: "wide.wav", data: wav({ channels: 3, data: new Uint8Array(30) }) },
    { name: "notes.txt", data: new Uint8Array([1, 2, 3]) },
  ]);
  assert.deepEqual(r.added.map((a) => a.path), ["sounds/ding.wav", "sounds/long.wav", "sounds/theme-song.ogg"]);
  assert.deepEqual(r.added[2].data, new TextEncoder().encode("OggS"), "an .ogg is taken as it is");
  assert.deepEqual(r.refused.map((x) => x.split(":")[0]), ["wide.wav", "notes.txt"]);
  assert.equal(r.ok, false);
  assert.match(r.message, /^Added sounds\/ding\.wav, sounds\/long\.wav, sounds\/theme-song\.ogg\. /);
  assert.match(r.message, /long\.wav: A sound plays at most 10 seconds/);
  assert.match(r.message, / Not added: wide\.wav: A pack's sounds are mono or stereo/);
  // The notes come before what was refused, and a clean batch says only what it added.
  const good = checkPackSounds([{ name: "a.wav", data: wav() }, { name: "t.ogg", data: new Uint8Array(4) }]);
  assert.deepEqual([good.ok, good.refused, good.message], [true, [], "Added sounds/a.wav, sounds/t.ogg."]);
});

test("ogg paths and names", () => {
  assert.equal(oggPath("Theme Song.OGG"), "sounds/theme-song.ogg");
  assert.equal(oggPath("theme"), "sounds/theme.ogg");
  assert.equal(oggPath("!!!"), "sounds/file.ogg");
  assert.ok(isOgg("sounds/a.ogg"));
  assert.ok(!isOgg("sounds/a.wav") && !isOgg("assets/a.ogg") && !isOgg("sounds/a.txt"));
  assert.ok(!isSound("sounds/a.ogg"), "an .ogg is not a WAV: the page can't read or play it");
});

test("luaSoundCalls: the pack's own scripts' oss.sound and oss.music calls", () => {
  const src = [
    "local theme = 'sounds/theme.ogg'",
    "oss.music(theme, { loop = true })",
    "oss.sound('sounds/ding.wav')",
    "-- oss.sound('sounds/commented.wav')",
    "oss.music(nil, { fade = 2 })",
    "oss.sound(\"dq.wav\")",
  ].join("\n");
  assert.deepEqual(luaSoundCalls([
    { path: "scripts/main.lua", data: src },
    { path: "scripts/designer/runtime.lua", data: "oss.sound('sounds/designer.wav')" },
    { path: "scripts/sub/deep.lua", data: "oss.sound('sounds/deep.wav')" },
    { path: "scripts/main.txt", data: "oss.sound('sounds/notlua.wav')" },
  ]), [
    { path: "scripts/main.lua", line: 2, fn: "music", asset: null, arg: "theme" },
    { path: "scripts/main.lua", line: 3, fn: "sound", asset: "sounds/ding.wav", arg: "'sounds/ding.wav'" },
    { path: "scripts/main.lua", line: 5, fn: "music", asset: null, arg: "nil" },
    { path: "scripts/main.lua", line: 6, fn: "sound", asset: "dq.wav", arg: "\"dq.wav\"" },
  ]);
  // Bytes as well as text, and nothing at all from a script with no calls.
  assert.deepEqual(luaSoundCalls([{ path: "scripts/a.lua", data: new TextEncoder().encode("oss.sound('b.wav')") }]),
    [{ path: "scripts/a.lua", line: 1, fn: "sound", asset: "b.wav", arg: "'b.wav'" }]);
  assert.deepEqual(luaSoundCalls([{ path: "scripts/a.lua", data: "local x = 1\nreturn x" }, { path: "scripts/b.lua", data: "" }]), [], "a script with no calls");
  // Stopping the music is a call too, with no file to name.
  assert.deepEqual(luaSoundCalls([{ path: "scripts/a.lua", data: "oss.music(nil, { fade = 2 })" }]),
    [{ path: "scripts/a.lua", line: 1, fn: "music", asset: null, arg: "nil" }]);
  // In path, then line, order however the files came.
  assert.deepEqual(luaSoundCalls([
    { path: "scripts/z.lua", data: "oss.sound('z.wav')\noss.sound('y.wav')" },
    { path: "scripts/a.lua", data: "oss.sound('a.wav')" },
  ]).map((c) => `${c.path}:${c.line}`), ["scripts/a.lua:1", "scripts/z.lua:1", "scripts/z.lua:2"]);
});
