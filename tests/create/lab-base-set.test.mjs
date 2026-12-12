import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { BASE_DIR, SHEET_SEEDS, LEFT_OUT, baseSetFiles, deflate, encodePng } from "../../tools/make-base-set.mjs";
import { KINDS, gridOf, howsOf } from "../../static/create/lab/modes.js";
import { PALETTES } from "../../static/create/lab/procgen.js";

const files = baseSetFiles();

/** A PNG's size and RGBA bytes, read with node's own inflate. */
function decode(bytes) {
  const b = Buffer.from(bytes), idat = [];
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  for (let at = 8; at < b.length; ) {
    const len = b.readUInt32BE(at), type = b.toString("latin1", at + 4, at + 8);
    if (type === "IDAT") idat.push(b.subarray(at + 8, at + 8 + len));
    at += len + 12;
  }
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), raw = inflateSync(Buffer.concat(idat)), data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * (w * 4 + 1)], 0, "no row filter");
    data.set(raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
  }
  return { width: w, height: h, data };
}

test("the committed base set is exactly what the tool writes", () => {
  const committed = readdirSync(BASE_DIR).filter((f) => f !== "README.md").sort();
  assert.deepEqual(committed, Object.keys(files).sort());
  for (const [name, bytes] of Object.entries(files)) {
    const want = typeof bytes === "string" ? Buffer.from(bytes) : Buffer.from(bytes);
    assert.ok(readFileSync(join(BASE_DIR, name)).equals(want), `${name} differs: run node tools/make-base-set.mjs`);
  }
});

test("eight ships and every sheet the lab can draw, at the game's sizes", () => {
  const index = JSON.parse(files["index.json"]);
  assert.equal(index.licence, "CC0-1.0");
  assert.deepEqual(index.ships.map((s) => s.file), Array.from({ length: 8 }, (_, i) => `ship${i + 1}.png`));
  for (let i = 1; i <= 8; i++) {
    const p = decode(files[`ship${i}.png`]);
    assert.deepEqual([p.width, p.height], [360, 144]);
  }
  // Each ship in a palette of its own, round the procgen palettes.
  assert.deepEqual(index.ships.map((s) => s.palette), Array.from({ length: 8 }, (_, i) => Object.keys(PALETTES)[i % Object.keys(PALETTES).length]));
  // Every graphic the lab makes is in the set; those that only recolour a loaded sheet have nothing to draw from.
  assert.deepEqual([...Object.keys(SHEET_SEEDS), ...LEFT_OUT].sort(), Object.keys(KINDS).sort(), "every graphic, in or left out");
  for (const kind of LEFT_OUT) assert.deepEqual(howsOf(kind).filter((h) => h !== "recolor" && h !== "prompt"), [], `${kind} only recolours`);
  assert.deepEqual(index.left_out, LEFT_OUT);
  for (const kind of Object.keys(SHEET_SEEDS)) {
    const p = decode(files[`${kind}.png`]), g = gridOf(kind);
    assert.deepEqual([p.width, p.height], [g.width, g.height], kind);
    assert.equal(index.sheets[kind].file, `${kind}.png`);
    let drawn = 0;
    for (let i = 3; i < p.data.length; i += 4) if (p.data[i]) drawn++;
    assert.ok(drawn > 0, `${kind} draws something`);
  }
});

test("the encoder round-trips through a standard inflate", () => {
  // repeats (long matches), noise (literals) and a run longer than 258
  const data = new Uint8Array(70000);
  for (let i = 0; i < data.length; i++) data[i] = i < 1000 ? (i * 7919) % 251 : i < 40000 ? i % 97 : 5;
  assert.deepEqual(new Uint8Array(inflateSync(Buffer.from(deflate(data)))), data);
  assert.deepEqual(new Uint8Array(inflateSync(Buffer.from(deflate(new Uint8Array())))), new Uint8Array());
  const pic = { width: 3, height: 2, data: Uint8Array.from({ length: 24 }, (_, i) => i * 10) };
  assert.deepEqual(decode(encodePng(pic)), pic);
});

test("the provenance registry records the set as the project's, CC0", () => {
  const reg = JSON.parse(readFileSync(new URL("../../assets/PROVENANCE.json", import.meta.url), "utf8"));
  const e = reg.entries.find((x) => x.id === "ship-lab-base-set");
  assert.ok(e, "an entry for the base set");
  assert.deepEqual(e.paths, ["static/create/lab/base/"]);
  assert.equal(e.category, "new-or-licensed");
  assert.deepEqual(e.licence, { status: "project", spdx: "CC0-1.0", evidence: "static/create/lab/base/README.md" });
});
