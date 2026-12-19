// A file or pack that carries a Classic community sheet never becomes one the site hosts
// (website#263): the upload endpoints take the bytes alone, with no field to record the sheet's
// hash with them (R7), so static/uploads.js refuses it in the browser with one sentence, and My
// Armory's file upload (static/armory-files.js), which is what the Foundry shares, asks the same.
// A map is uploaded as it is: the map editor publishes it with the sheet's credit said.
// Run: node --test tests/uploads-classic.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { upload, uploadWords, classicArts, classicSheetIn, CLASSIC_UPLOAD_WORDS } from "../static/uploads.js";
import { mountFiles } from "../static/armory-files.js";
import { El, tick } from "./zones/dom.mjs";
import { writeZip } from "../static/create/zip.js";
import { Lvl } from "../static/map/lvl.js";
import { LvlFile } from "../static/map/tiles.js";
import * as C from "../tools/classic_tilesets.mjs";
import { writeFixture } from "./tiles/classic-fixture.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOUNDRY_BMP = new Uint8Array(readFileSync(join(ROOT, "static/tiles/themes/foundry.bmp")));

// the collection the build copies in: one fixture sheet, as tools/classic_tilesets.mjs makes it
const dir = mkdtempSync(join(tmpdir(), "uploads-classic-"));
const { spec } = writeFixture(dir);
const { files } = C.buildCollection(dir, spec);
after(() => rmSync(dir, { recursive: true, force: true }));
const SHEET = files["fixture.bmp"];
const INDEX = files["index.json"];

/** A map of a few walls on `bmp`, as a .lvl opened from disk is. */
const mapOn = (bmp) => {
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let x = 500; x < 520; x++) grid[500 * Lvl.N + x] = 1;
  return LvlFile.join(bmp, null, Lvl.serialize(grid, null));
};

/** A zip whose single entry declares `size` (its central directory's uncompressed size), whatever its
    stored bytes are: the lying size is what classicSheetIn must not trust or inflate. */
async function zipDeclaring(name, size, data = new Uint8Array([1, 2, 3])) {
  const zip = await writeZip([{ path: name, data }], { deflate: async () => null });
  const dv = new DataView(zip.buffer);
  let eocd = -1;
  for (let o = zip.length - 22; o >= 0; o--) if (dv.getUint32(o, true) === 0x06054b50) { eocd = o; break; }
  const cd = dv.getUint32(eocd + 16, true);
  dv.setUint32(cd + 24, size >>> 0, true); // the entry's declared uncompressed size
  return zip;
}

/** The site: the Classic collection (the index and the one sheet) and an uploads endpoint that
    records what it took. With `classic` false the build has no collection (the index answers 404). */
function site({ classic = true } = {}) {
  const posts = [];
  let reads = 0;
  const fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || "GET").toUpperCase();
    if (u === "/create/tiles/classic/index.json") {
      reads++;
      return classic ? new Response(INDEX, { headers: { "Content-Type": "application/json" } }) : new Response("", { status: 404 });
    }
    if (u === "/create/tiles/classic/fixture.bmp") { reads++; return new Response(SHEET); }
    if (u.startsWith("/api/me/uploads?kind=") && method === "POST") {
      const bytes = init.body instanceof Uint8Array ? init.body : new Uint8Array(init.body);
      posts.push([u.slice(u.indexOf("=") + 1), bytes]);
      return new Response(JSON.stringify({ name: "u1", kind: posts[0][0], url: "https://files.example.org/u/u1", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }), { status: 201, headers: { "Content-Type": "application/json" } });
    }
    return new Response("", { status: 404 });
  };
  return { fetch, posts, reads: () => reads };
}

test("a level file or a pack holding the fixture sheet is refused, and nothing is sent", async () => {
  const zip = await writeZip([{ path: "assets/walls.bmp", data: SHEET }]);
  for (const kind of ["file", "pack"]) {
    const s = site();
    const r = await upload(s.fetch, kind, zip);
    assert.equal(r.ok, false, kind);
    assert.equal(r.error.code, "classic_tiles", kind);
    assert.match(uploadWords(r), /Classic community tileset/, kind);
    assert.match(uploadWords(r), /download only/, kind);
    assert.ok(!uploadWords(r).includes("!"), kind);
    assert.deepEqual(s.posts, [], `${kind}: the site was not asked`);
  }
});

test("the sheet's own bytes, sent as a level file, are refused too", async () => {
  const s = site();
  const r = await upload(s.fetch, "file", SHEET);
  assert.equal(r.error.code, "classic_tiles");
  assert.deepEqual(s.posts, []);
});

test("a map carrying the sheet is uploaded as it is: it is published with the sheet's credit said", async () => {
  const s = site();
  const bytes = mapOn(SHEET);
  const r = await upload(s.fetch, "map", bytes);
  assert.equal(r.ok, true);
  assert.deepEqual(s.posts, [["map", bytes]]);
});

test("a pack with no classic sheet in it, and a site whose build has none, are sent", async () => {
  const plain = await writeZip([{ path: "assets/own.bmp", data: FOUNDRY_BMP }]);
  const s = site();
  assert.equal((await upload(s.fetch, "pack", plain)).ok, true);
  assert.deepEqual(s.posts.map(([k]) => k), ["pack"]);
  const none = site({ classic: false });
  assert.equal((await upload(none.fetch, "file", SHEET)).ok, true, "no collection: nothing to be known");
  assert.deepEqual(none.posts.map(([k]) => k), ["file"]);
});

test("classicArts reads each sheet once a page, and classicSheetIn knows the three shapes", async () => {
  const s = site();
  const arts = await classicArts(s.fetch);
  assert.deepEqual(Object.keys(arts), ["classic:fixture"]);
  assert.equal(arts["classic:fixture"].sha256, createHash("sha256").update(SHEET).digest("hex"));
  assert.equal(await classicSheetIn(SHEET, arts), "classic:fixture", "the sheet's own bytes");
  assert.equal(await classicSheetIn(mapOn(SHEET), arts), "classic:fixture", "a map's own tileset");
  const zip = await writeZip([{ path: "manifest.toml", data: new Uint8Array(1) }, { path: "assets/walls.bmp", data: SHEET }]);
  assert.equal(await classicSheetIn(zip, arts), "classic:fixture", "a file inside a zip");
  assert.equal(await classicSheetIn(await writeZip([{ path: "assets/own.bmp", data: FOUNDRY_BMP }]), arts), null);
  assert.equal(await classicSheetIn(mapOn(FOUNDRY_BMP), arts), null, "the Foundry's tiles are the site's own");
  assert.equal(await classicSheetIn(new Uint8Array(64), arts), null, "not a zip, not a tileset: nothing to say");
  await classicArts(s.fetch);
  assert.equal(s.reads(), 2, "the index and the one sheet, once");
});

test("a zip with more than 2000 entries is refused without being read", async () => {
  const many = await writeZip(Array.from({ length: 2001 }, (_, i) => ({ path: `f/${i}.txt`, data: new Uint8Array([i & 255]) })), { deflate: async () => null });
  const held = await classicSheetIn(many, {});
  assert.ok(held, "refused for its shape alone");
  assert.notEqual(held, "classic:fixture");
});

test("an entry declaring a huge uncompressed size is left unread, and a sheet-sized claim is refused at the bound", async () => {
  const huge = await zipDeclaring("big.bin", 0xffffffff);
  assert.equal(await classicSheetIn(huge, {}), null, "a huge entry that isn't a sheet's art is never inflated");
  const bigSheet = await zipDeclaring("walls.bmp", 20 * 1024 * 1024);
  assert.ok(await classicSheetIn(bigSheet, {}), "an entry that would inflate past the bound is refused");
});

test("when the collection's index loads but none of its sheets can be read, the check refuses", async () => {
  let reads = 0;
  const fetch = async (u) => {
    if (String(u) === "/create/tiles/classic/index.json") { reads++; return new Response(INDEX, { headers: { "Content-Type": "application/json" } }); }
    if (String(u) === "/create/tiles/classic/fixture.bmp") { reads++; return new Response("", { status: 404 }); }
    return new Response("", { status: 404 });
  };
  const arts = await classicArts(fetch);
  assert.ok(await classicSheetIn(SHEET, arts), "refused rather than passed, so a sheet can't slip by");
  assert.equal(reads, 2, "the index, then the sheet that couldn't be read");

  const posts = [];
  const up = async (url, init = {}) => {
    const u = String(url);
    if (u === "/create/tiles/classic/index.json") return new Response(INDEX, { headers: { "Content-Type": "application/json" } });
    if (u === "/create/tiles/classic/fixture.bmp") return new Response("", { status: 404 });
    if (u.startsWith("/api/me/uploads?kind=")) { posts.push(1); return new Response(JSON.stringify({}), { status: 201, headers: { "Content-Type": "application/json" } }); }
    return new Response("", { status: 404 });
  };
  const r = await upload(up, "file", SHEET);
  assert.equal(r.error.code, "classic_tiles");
  assert.deepEqual(posts, [], "the site was not asked");
});

/* ------------------------------------------------------- My Armory's file upload */

/** My Armory's Files section (armory-files.js mountFiles) against a stub Armory client: `kept`
    records what uploadFile took. */
function filesSection(opts = {}) {
  const s = site(opts);
  const kept = [];
  const client = {
    uploadFile: async (kind, bytes, { name, madeBy }) => {
      kept.push([kind, bytes, name, madeBy]);
      return { ok: true, status: 201, data: { id: "n1", kind, name, made_by: madeBy, size: bytes.length, updated_at: 1 }, error: null };
    },
    fileBytes: async () => ({ ok: false, status: 404, error: { code: "no_such_item", message: "" } }),
    rename: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
  };
  const doc = {
    createElement: (t) => {
      const e = new El(t, doc);
      if (t === "canvas") e.getContext = () => ({
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      });
      return e;
    },
  };
  const home = new El("div", doc);
  const say = (node, text) => { node.textContent = text || ""; };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (text) => { const b = el("button", "btn", text); b.type = "button"; return b; };
  const part = mountFiles({
    doc, home, fetchImpl: s.fetch, client, el, say, button,
    out: () => false,
    sharing: () => [],
    download: () => {},
    readBytes: async (f) => f.bytes,
    names: () => ["Nova"],
    limits: () => ({ files: 300, file_bytes: 200 * 1024 * 1024, name_chars: 48 }),
    msg: el("p", "formmsg"),
  });
  const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
  /** Picks `f` ({ name, bytes }) in the Upload a file picker, and lets the page say what it is:
      the form it offers, or its message when it refuses the file. */
  const pick = async (f) => {
    const input = home.all().find((e) => e.id === "am-upfile");
    input.files = [f];
    await input.fire("change");
    await settle();
    const form = home.querySelector(".am-upfields");
    return form ? form.textContent : home.all().find((e) => e.id === "am-up-msg").textContent;
  };
  const keep = async () => {
    await home.querySelector(".am-upfields").fire("submit");
    await settle();
    return home.all().find((e) => e.id === "am-up-msg").textContent;
  };
  return { part, kept, pick, keep, home };
}

test("My Armory refuses a classic sheet as a tileset, and a map carrying one, in one sentence", async () => {
  for (const [name, file] of [["fixture.bmp", { name: "fixture.bmp", bytes: SHEET }], ["walls.lvl", { name: "walls.lvl", bytes: mapOn(SHEET) }]]) {
    const { kept, pick } = filesSection();
    const msg = await pick(file);
    assert.match(msg, new RegExp(`^${name}: `), name);
    assert.equal(msg.includes(CLASSIC_UPLOAD_WORDS), true, `${name}: ${msg}`);
    assert.match(msg, /download only/, name);
    assert.deepEqual(kept, [], `${name}: the Armory was not asked`);
  }
});

test("My Armory keeps a tileset of the site's own art, and a map of tiles alone", async () => {
  const { kept, pick, keep } = filesSection();
  assert.match(await pick({ name: "own.bmp", bytes: FOUNDRY_BMP }), /own\.bmp is a tileset/);
  assert.match(await keep(), /^Kept own in Tilesets\.$/);
  assert.deepEqual(kept.map(([k]) => k), ["tileset"]);
  const maps = filesSection();
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let x = 500; x < 520; x++) grid[500 * Lvl.N + x] = 1;
  assert.match(await maps.pick({ name: "pit.lvl", bytes: Lvl.serialize(grid, null) }), /pit\.lvl is a map/);
  assert.match(await maps.keep(), /^Kept pit in Maps\.$/);
  assert.deepEqual(maps.kept.map(([k]) => k), ["map"]);
});
