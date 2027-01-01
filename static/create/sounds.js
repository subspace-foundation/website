// Sounds for the pack creator: add WAV files, check the client can play them, hear them in the
// page, and make simple tones so a pack can have sound without recorded audio.
//
// The check follows the client's decoder (oss-assets' decode_wave): RIFF/WAVE, a "fmt " and a
// "data" chunk, PCM (or extensible PCM), 1 to 8 channels, a rate up to 384000 Hz, 8, 16 or 24
// bits. Sound files play from sounds/ (.wav or .wa2; .wa2 is the same format).
//
// A pack's own sounds are held to less than that (pack-format "Sound limits"): mono or stereo,
// 8000 to 48000 Hz, 8- or 16-bit, and 10 seconds for a sound played as a sound. checkSounds is what
// the client's decoder takes; checkPackSounds refuses what the client would refuse (channels, rate)
// and only notes what plays but is outside the format (24-bit, over 10 seconds). Music is a track of
// any length, and Ogg Vorbis is the format for it: readOgg reads its channels and sample rate from
// the Vorbis identification header, as the client does before decoding, and its length from the
// last page, so an .ogg is held to the same limits. The page doesn't play one back.
//
// Everything down to the DOM section is pure, for node tests.

import { safeName } from "./manifest.js";

const PCM = 1;
const EXTENSIBLE = 0xfffe;
const MAX_RATE = 384000;
const MAX_SAMPLES = 32 * 1024 * 1024;
export const TONE_RATE = 22050;

/**
 * Reads a WAV file the way the client does. Returns
 * `{ ok: true, sampleRate, channels, bits, frames, seconds, pcm }` (pcm is the data chunk) or
 * `{ ok: false, message }` with a message to show as is.
 */
export function readWave(bytes) {
  const no = (message) => ({ ok: false, message });
  const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    return no("This is not a WAV file: it must start with RIFF ... WAVE. Save it as WAV (PCM) and try again.");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fmt = null, pcm = null;
  let i = 12;
  while (i + 8 <= bytes.length) {
    const id = tag(i);
    const len = dv.getUint32(i + 4, true);
    const start = i + 8;
    // Like the client, a chunk whose length runs past the end is cut at the end.
    const body = bytes.subarray(start, Math.min(start + len, bytes.length));
    if (id === "fmt ") {
      if (body.length < 16) return no("The WAV file's format chunk is cut short.");
      const b = new DataView(body.buffer, body.byteOffset, body.byteLength);
      let t = b.getUint16(0, true);
      if (t === EXTENSIBLE && body.length >= 26) t = b.getUint16(24, true);
      fmt = { tag: t, channels: b.getUint16(2, true), rate: b.getUint32(4, true), bits: b.getUint16(14, true) };
    } else if (id === "data") {
      pcm = body;
    }
    if (start + len >= bytes.length) break;
    i = start + len + (len & 1);
  }
  if (!fmt) return no("The WAV file has no format chunk.");
  if (!pcm) return no("The WAV file has no sound data.");
  if (fmt.tag !== PCM) return no("The WAV file is compressed. The game plays only plain PCM: save it as WAV PCM (8 or 16 bit).");
  if (fmt.channels < 1 || fmt.channels > 8) return no(`The WAV file has ${fmt.channels} channels; the game plays 1 to 8.`);
  if (fmt.rate < 1 || fmt.rate > MAX_RATE) return no(`The WAV file's sample rate is ${fmt.rate} Hz; the game plays up to ${MAX_RATE} Hz.`);
  if (![8, 16, 24].includes(fmt.bits)) return no(`The WAV file has ${fmt.bits}-bit samples; the game plays 8, 16 or 24 bit.`);
  const size = fmt.bits / 8;
  const samples = Math.floor(pcm.length / size);
  if (samples > MAX_SAMPLES) return no("The WAV file is too long for the game to load.");
  const frames = Math.floor(samples / fmt.channels);
  if (!frames) return no("The WAV file has no sound in it.");
  return {
    ok: true,
    sampleRate: fmt.rate,
    channels: fmt.channels,
    bits: fmt.bits,
    frames,
    seconds: frames / fmt.rate,
    pcm,
  };
}

/**
 * Reads an Ogg Vorbis file's identification header, as the client reads it before decoding any of
 * it (pack-format "Sound limits"). Returns `{ ok: true, channels, sampleRate, seconds }` (seconds
 * from the last page's granule position, or null when the file doesn't say) or
 * `{ ok: false, message }` with a message to show as is. The header is the first packet of the
 * first page: "\x01vorbis", a version of 0, channels (1 byte) and the sample rate (4 bytes, little
 * endian). Anything else in an Ogg file (Opus, FLAC, Speex) is not Vorbis, and plays nothing.
 */
export function readOgg(bytes) {
  const no = (message) => ({ ok: false, message });
  const str = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  if (bytes.length < 27 || str(0, 4) !== "OggS") {
    return no("This is not an Ogg file: it must start with OggS. Export it as Ogg Vorbis and try again.");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const segments = bytes[26];
  const at = 27 + segments;
  if (bytes.length < at + 30) return no("The Ogg file's first page is cut short.");
  if (bytes[at] !== 1 || str(at + 1, 6) !== "vorbis") {
    const what = str(at, 8) === "OpusHead" ? "Ogg Opus" : str(at + 1, 4) === "FLAC" ? "Ogg FLAC" : "not Ogg Vorbis";
    return no(`This is ${what}. Sounds and music play Ogg Vorbis: export it as Ogg Vorbis and try again.`);
  }
  if (dv.getUint32(at + 7, true) !== 0) return no("The Ogg file's Vorbis version isn't 0. Export it again as Ogg Vorbis.");
  const channels = bytes[at + 11];
  const sampleRate = dv.getUint32(at + 12, true);
  if (!channels || !sampleRate) return no("The Ogg file's Vorbis header has no channels or no sample rate.");
  // The length: the granule position (samples per channel) of the stream's last page.
  const serial = dv.getUint32(14, true);
  let seconds = null;
  for (let i = bytes.length - 27; i >= at && i >= bytes.length - 65536 - 27; i--) {
    if (bytes[i] !== 0x4f || str(i, 4) !== "OggS" || bytes[i + 4] !== 0 || dv.getUint32(i + 14, true) !== serial) continue;
    const lo = dv.getUint32(i + 6, true), hi = dv.getUint32(i + 10, true);
    if (hi === 0xffffffff && lo === 0xffffffff) continue; // a page where no packet ends
    if (hi < 0x200000) seconds = (hi * 2 ** 32 + lo) / sampleRate;
    break;
  }
  return { ok: true, channels, sampleRate, seconds };
}

/** A one-line description of an Ogg Vorbis file, such as "Ogg Vorbis, 62.50 s, 44100 Hz, stereo". */
export function describeOgg(o) {
  const ch = o.channels === 1 ? "mono" : o.channels === 2 ? "stereo" : `${o.channels} channels`;
  return `Ogg Vorbis, ${o.seconds === null ? "length not given" : `${o.seconds.toFixed(2)} s`}, ${o.sampleRate} Hz, ${ch}`;
}

/** The sound as one Float32Array per channel, -1 to 1, for Web Audio. */
export function waveChannels(w) {
  const out = Array.from({ length: w.channels }, () => new Float32Array(w.frames));
  const dv = new DataView(w.pcm.buffer, w.pcm.byteOffset, w.pcm.byteLength);
  const size = w.bits / 8;
  for (let f = 0; f < w.frames; f++) {
    for (let c = 0; c < w.channels; c++) {
      const at = (f * w.channels + c) * size;
      // As the client does: keep the top 16 bits.
      const v = w.bits === 8 ? (w.pcm[at] - 128) * 256 : w.bits === 16 ? dv.getInt16(at, true) : dv.getInt16(at + 1, true);
      out[c][f] = v / 32768;
    }
  }
  return out;
}

/** A one-line description, such as "0.54 s, 22050 Hz, 8-bit mono". */
export function describeWave(w) {
  const ch = w.channels === 1 ? "mono" : w.channels === 2 ? "stereo" : `${w.channels} channels`;
  return `${w.seconds.toFixed(2)} s, ${w.sampleRate} Hz, ${w.bits}-bit ${ch}`;
}

/**
 * What a pack's sounds may be, as the client reads them (pack-format "Sound limits"): mono or
 * stereo, 8000 to 48000 Hz, 8- or 16-bit PCM, and 10 seconds for a sound played as a sound. Music
 * is decoded as it plays, so a track has no length limit; the limits are for the sounds a pack holds.
 */
export const PACK_SOUND = { channels: [1, 2], minRate: 8000, maxRate: 48000, bits: [8, 16], maxSeconds: 10 };

/**
 * What the client refuses outright, from a readWave result that was ok: a sentence to show after the
 * file's name, saying what to do about it, or null. A sound outside the pack's channels or sample
 * rate plays nothing — a client MUST refuse it (pack-format "Sound limits") — so there's no point
 * putting it in the pack. checkSounds is looser on purpose: it takes what the client's decoder takes.
 */
export function packSoundProblem(w) {
  if (!PACK_SOUND.channels.includes(w.channels)) return "A pack's sounds are mono or stereo: save this as 1 or 2 channels.";
  if (w.sampleRate < PACK_SOUND.minRate || w.sampleRate > PACK_SOUND.maxRate)
    return `A pack's sounds play at ${PACK_SOUND.minRate} to ${PACK_SOUND.maxRate} Hz: save this at a rate in that range.`;
  return null;
}

/**
 * What's outside the pack format but still plays, or null: the client takes 24-bit samples though a
 * pack's are 8- or 16-bit, and cuts a sound at 10 seconds though a music track may be any length.
 * The page adds the file and says, since the author may well mean a long one as music.
 */
export function packSoundNote(w) {
  if (w.bits !== undefined && !PACK_SOUND.bits.includes(w.bits)) return `${w.bits}-bit samples are outside a pack's 8- or 16-bit, though the client plays them.`;
  if (w.seconds > PACK_SOUND.maxSeconds) return `A sound plays at most ${PACK_SOUND.maxSeconds} seconds and is cut off after that; music plays a track of any length.`;
  return null;
}

/** One sine note with a 5 ms attack and an exponential fade, like the example packs' tones. */
export function note(freq, secs, volume = 0.5, decay = 6) {
  const n = Math.floor(TONE_RATE * secs);
  const attack = Math.floor(TONE_RATE * 0.005);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / TONE_RATE;
    const env = Math.min(1, i / attack) * Math.exp(-decay * t);
    const s = Math.sin(2 * Math.PI * freq * t) + 0.3 * Math.sin(4 * Math.PI * freq * t);
    out[i] = (volume * env * s) / 1.3;
  }
  return out;
}

/** A rising or falling sine sweep from `f0` to `f1` Hz. */
export function sweep(f0, f1, secs, volume = 0.4) {
  const n = Math.floor(TONE_RATE * secs);
  const out = new Float32Array(n);
  let phase = 0;
  const fade = Math.floor(TONE_RATE * 0.01);
  for (let i = 0; i < n; i++) {
    const f = f0 + ((f1 - f0) * i) / n;
    phase += (2 * Math.PI * f) / TONE_RATE;
    const env = Math.min(1, i / fade, (n - i) / fade);
    out[i] = volume * env * Math.sin(phase);
  }
  return out;
}

const join = (...parts) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/** The tones on offer: a name for the file, a label, and the samples. */
export const TONES = {
  chime: { label: "Chime: three rising notes", make: () => join(note(523.25, 0.12), note(659.25, 0.12), note(783.99, 0.3)) },
  ding: { label: "Ding: one bell note", make: () => note(880, 0.5, 0.5, 5) },
  blip: { label: "Blip: a short high blip", make: () => note(1760, 0.08, 0.3, 30) },
  up: { label: "Up: a rising sweep", make: () => sweep(300, 1200, 0.35) },
  down: { label: "Down: a falling sweep", make: () => sweep(1200, 300, 0.35) },
  alarm: { label: "Alarm: two-tone, three times", make: () => join(...Array(3).fill(0).flatMap(() => [sweep(880, 880, 0.12), sweep(660, 660, 0.12)])) },
};

/** 8-bit unsigned mono PCM WAV at 22050 Hz (the example packs' format) from -1..1 samples. */
export function wavBytes(samples, rate = TONE_RATE) {
  const out = new Uint8Array(44 + samples.length + (samples.length & 1));
  const dv = new DataView(out.buffer);
  const put = (at, s) => { for (let k = 0; k < 4; k++) out[at + k] = s.charCodeAt(k); };
  put(0, "RIFF");
  dv.setUint32(4, out.length - 8, true);
  put(8, "WAVE");
  put(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, PCM, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate, true);
  dv.setUint16(32, 1, true);
  dv.setUint16(34, 8, true);
  put(36, "data");
  dv.setUint32(40, samples.length, true);
  for (let i = 0; i < samples.length; i++) out[44 + i] = Math.max(0, Math.min(255, Math.round(128 + 127 * samples[i])));
  return out;
}

/** `sounds/<name>.wav` (or .wa2 when the name has it) from what the user typed or the file's name. */
export function soundPath(name) {
  let s = safeName(name);
  if (!/\.(wav|wa2)$/.test(s)) s = s.replace(/\.[^.]*$/, "") + ".wav";
  if (s === ".wav") s = "sound.wav";
  return `sounds/${s}`;
}

/** `sounds/<name>.ogg` from what the user typed or the file's name, for a Vorbis file. */
export function oggPath(name) {
  let s = safeName(name);
  if (!/\.ogg$/.test(s)) s = s.replace(/\.[^.]*$/, "") + ".ogg";
  if (s === ".ogg") s = "sound.ogg";
  return `sounds/${s}`;
}

/** Whether a pack path is a sound the client plays. */
export const isSound = (path) => /^sounds\/.+\.(wav|wa2)$/.test(path);

/**
 * Whether a pack path is an Ogg Vorbis sound: the format music plays in, and one a pack needs
 * api_version 2 for (lua-client-api "Sound and music"). Played as music it's decoded as it plays, so
 * it has no ten-second limit; its channels and sample rate are read from the header and refused
 * outside the limits, as for a WAV (readOgg).
 */
export const isOgg = (path) => /^sounds\/.+\.ogg$/.test(path);

/**
 * Sound files to add, checked as the client checks them: `files` are { name, data }. Returns the
 * sounds to put in the pack ({ path, data }, a same-named one replacing the old) and the message
 * to show, with `ok` false when any file was refused.
 */
export function checkSounds(files) {
  const bad = [], added = [];
  for (const f of files) {
    const w = readWave(f.data);
    if (!w.ok) { bad.push(`${f.name}: ${w.message}`); continue; }
    added.push({ path: soundPath(f.name), data: f.data });
  }
  const parts = [];
  if (added.length) parts.push(`Added ${added.map((a) => a.path).join(", ")}.`);
  if (bad.length) parts.push(`Not added: ${bad.join(" ")}`);
  return { added, message: parts.join(" "), ok: !bad.length };
}

/**
 * Sound files to add, as checkSounds, but held to what a pack's sounds may be (PACK_SOUND) as well
 * as to what the client's decoder takes. A file the client would refuse outright (packSoundProblem)
 * is not added; one that plays but is outside the pack format (packSoundNote) is added, with its note
 * in the message. `files` are { name, data }; an .ogg is read with readOgg and held to the same
 * limits. Returns { added, refused, message, ok }, `ok` false when any file was refused.
 */
export function checkPackSounds(files) {
  const added = [], refused = [], noted = [];
  for (const f of files) {
    const ogg = /\.ogg$/i.test(f.name);
    const w = ogg ? readOgg(f.data) : readWave(f.data);
    if (!w.ok) { refused.push(`${f.name}: ${w.message}`); continue; }
    const problem = packSoundProblem(w);
    if (problem) { refused.push(`${f.name}: ${problem}`); continue; }
    const path = ogg ? oggPath(f.name) : soundPath(f.name);
    added.push({ path, data: f.data });
    const note = packSoundNote(w);
    if (note) noted.push(`${path.slice(7)}: ${note}`);
  }
  const parts = [];
  if (added.length) parts.push(`Added ${added.map((a) => a.path).join(", ")}.`);
  if (noted.length) parts.push(noted.join(" "));
  if (refused.length) parts.push(`Not added: ${refused.join(" ")}`);
  return { added, refused, message: parts.join(" "), ok: !refused.length };
}

// A call's first argument as written, from `at` to the first "," or ")" outside strings and
// brackets (or the line's end), trimmed.
function firstArg(line, at) {
  let depth = 0, quote = "", i = at;
  for (; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"') quote = c;
    else if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") { if (!depth) break; depth--; }
    else if (c === "," && !depth) break;
  }
  return line.slice(at, i).trim();
}

/**
 * The oss.sound and oss.music calls in a pack's own scripts, as { path, line, fn, asset, arg } in
 * path then line order: `fn` is "sound" or "music", `asset` the file the call names when its first
 * argument is a string on its own (else null: a variable, a concatenation, or nil), and `arg` that
 * argument as written.
 *
 * A rough read of the text, not a Lua parser: it looks at every scripts/**.lua but those in
 * scripts/designer/ (the runtime's own calls) and drops each line from its first "--", so a call in
 * a long comment or a string can be listed by mistake, and one after a "--" inside a string missed.
 * Lines end at LF or CRLF. It's for showing an author what their scripts do with sound; the
 * designer never changes a script, and a call it misses is still the pack's own.
 */
export function luaSoundCalls(files) {
  const dec = new TextDecoder();
  const out = [];
  for (const f of files) {
    const path = f.path || "";
    if (!/^scripts\/.+\.lua$/.test(path) || path.startsWith("scripts/designer/")) continue;
    const text = typeof f.data === "string" ? f.data : dec.decode(f.data || new Uint8Array());
    text.split(/\r?\n/).forEach((raw, i) => {
      const cut = raw.indexOf("--");
      const line = cut < 0 ? raw : raw.slice(0, cut);
      for (const m of line.matchAll(/\boss\.(sound|music)\s*\(\s*/g)) {
        const arg = firstArg(line, m.index + m[0].length);
        if (!arg) continue;
        // Only a string on its own names the file: 'sounds/kill' .. n .. '.wav' is worked out as it runs.
        const literal = /^('[^']*'|"[^"]*")$/.test(arg);
        out.push({ path: f.path, line: i + 1, fn: m[1], asset: literal ? arg.slice(1, -1) : null, arg });
      }
    });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

/**
 * What the page says about one of the pack's sounds, from its path and bytes: { text, refused,
 * playable, seconds }. `text` is the line under its name (what's wrong, or what it is), `refused`
 * whether the client won't play it (said as an error), `playable` whether the page can play it back
 * (a WAV it reads), and `seconds` its length, or null when the file doesn't say.
 */
export function soundInfo(path, data) {
  const ogg = isOgg(path);
  const w = ogg ? readOgg(data) : readWave(data);
  if (!w.ok) return { text: w.message, refused: true, playable: false, seconds: null };
  const problem = packSoundProblem(w);
  return {
    text: problem || packSoundNote(w) || (ogg ? describeOgg(w) : describeWave(w)),
    refused: !!problem,
    playable: !ogg && !problem,
    seconds: w.seconds,
  };
}

/** A tone from TONES as a pack sound: `name` is what the user typed (or the tone's own name). */
export function toneSound(kind, name = "") {
  return { path: soundPath(name.trim() || kind), data: wavBytes(TONES[kind].make()) };
}

/** A rising run's steps, in semitones above C5: a major scale, so each note sounds a step higher. */
const RISING_STEPS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
/** The highest step a rising run has. */
export const RISING_TOP = RISING_STEPS.length - 1;

/**
 * Note `step` of a rising run (0 the lowest, clamped to 0..RISING_TOP): a short grace note a fourth
 * below, then a bell note, so each tier of a combo sounds one step higher than the last.
 */
export function risingNote(step) {
  const k = Math.min(RISING_TOP, Math.max(0, Math.round(Number(step)) || 0));
  const f = 523.25 * 2 ** (RISING_STEPS[k] / 12);
  return join(note(f * 0.75, 0.05, 0.35, 30), note(f, 0.3, 0.5, 8));
}

/** Note `step` of a rising run as a pack sound named `name`. */
export function risingSound(step, name) {
  return { path: soundPath(name), data: wavBytes(risingNote(step)) };
}

/** Plays WAV bytes in the browser, stopping the one before; returns the player to reuse. */
export function wavePlayer() {
  let ctx = null, playing = null;
  return (data) => {
    const w = readWave(data);
    if (!w.ok) return;
    ctx ||= new AudioContext();
    if (playing) { try { playing.stop(); } catch { /* already ended */ } }
    const buf = ctx.createBuffer(w.channels, w.frames, w.sampleRate);
    waveChannels(w).forEach((ch, c) => buf.copyToChannel(ch, c));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    playing = src;
  };
}

// ---------------------------------------------------------------- DOM

export function initSounds(creator) {
  const $ = (id) => document.getElementById(id);
  const play = wavePlayer();

  const sel = $("tone-kind");
  for (const [key, t] of Object.entries(TONES)) {
    const o = document.createElement("option");
    o.value = key;
    o.textContent = t.label;
    sel.append(o);
  }

  function render() {
    const list = $("sound-list");
    list.replaceChildren();
    const sounds = creator.files().filter((f) => isSound(f.path));
    for (const f of sounds) {
      const li = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = f.path;
      const w = readWave(f.data);
      const info = document.createElement("span");
      info.className = w.ok ? "muted" : "fieldmsg";
      info.textContent = w.ok ? describeWave(w) : w.message;
      li.append(code, " ", info, " ");
      if (w.ok) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "link";
        b.textContent = "Play";
        b.addEventListener("click", () => play(f.data));
        li.append(b, " ");
      }
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "link";
      rm.textContent = "Remove";
      rm.addEventListener("click", () => creator.removeFile(f.path));
      li.append(rm);
      list.append(li);
    }
    $("sound-none").hidden = sounds.length > 0;
  }

  async function addFiles(files) {
    const r = checkSounds(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    for (const a of r.added) creator.putFile(a.path, a.data);
    creator.say(r.message, r.ok);
  }

  $("sound-add").addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });
  $("tone-play").addEventListener("click", () => play(wavBytes(TONES[sel.value].make())));
  $("tone-add").addEventListener("click", () => {
    const { path, data } = toneSound(sel.value, $("tone-name").value);
    const existed = creator.files().some((f) => f.path === path);
    creator.putFile(path, data);
    creator.say(`${existed ? "Replaced" : "Added"} ${path}. Play it from a script with oss.sound("${path}").`, true);
  });
  sel.addEventListener("change", () => { $("tone-name").placeholder = `${sel.value}.wav`; });
  $("tone-name").placeholder = `${sel.value}.wav`;

  creator.onChange(render);
  render();
}
