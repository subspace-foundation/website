// The design editor page's own helpers, which need no DOM: the pack-size line and sound lengths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { packSizeNote, soundSeconds } from "../../static/create/editor-page.js";
import { wavBytes, soundPath, TONES, TONE_RATE } from "../../static/create/sounds.js";
import { ogg } from "./ogg.mjs";

test("the pack-size line gives the 2.5 MiB advice as a SHOULD, and warns only past it", () => {
  const small = packSizeNote(1500);
  assert.match(small.text, /^The pack is 1 KiB of 4 MiB\. A pack an arena requires should be at most 2\.5 MiB, so it downloads in a few seconds\./);
  assert.match(small.text, /Sounds are WAV, WA2 or Ogg Vorbis\.$/);
  assert.doesNotMatch(small.text, /is at most 2\.5 MiB/);
  assert.equal(small.warn, false);
  assert.equal(packSizeNote(2621440).warn, false, "2.5 MiB exactly is within the advice");
  assert.equal(packSizeNote(2621441).warn, true);
  assert.match(packSizeNote(3 * 1048576).text, /^The pack is 3\.00 MiB of 4 MiB\./);
});

test("soundSeconds: a pack sound's length for the When tab's meters", () => {
  const chime = { path: soundPath("chime"), data: wavBytes(TONES.chime.make()) };
  const theme = { path: "sounds/theme.ogg", data: ogg({ samples: 44100 * 30 }) };
  const first = { path: "sounds/first.ogg", data: ogg().subarray(0, 58) };
  const files = [chime, theme, first, { path: "assets/a.png", data: new Uint8Array(8) }];
  const tone = TONES.chime.make();
  assert.equal(soundSeconds(files, chime.path), tone.length / TONE_RATE);
  assert.equal(soundSeconds(files, theme.path), 30);
  assert.equal(soundSeconds(files, first.path), null, "an .ogg that doesn't say how long");
  assert.equal(soundSeconds(files, "sounds/gone.wav"), null, "a file the pack hasn't got");
  assert.equal(soundSeconds(files, "assets/a.png"), null, "not a sound");
  assert.equal(soundSeconds([{ path: "sounds/bad.wav", data: new Uint8Array(4) }], "sounds/bad.wav"), null, "one the page can't read");
});
