// Armory and Foundry files (static/sheet-preview.js, static/armory-files.js, website#145): what a
// file is by the service's own rules (site-service sheets.rs), previews, and the Armory's and the
// Foundry's file sections against a stub of the site service.
// Run: node --test 'tests/account/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import { SHEETS, detect, sheetsOf, sheetNamed, framesOf, preview, mapPicture, readBmpRgba, bytesWords, sizeProblem } from "../../static/sheet-preview.js";
import { saveName, fileWords, nameFromFile, editorHref, RENAME_FILES, renameMessage } from "../../static/armory-files.js";
import { mount } from "../../static/armory.js";
import { mount as mountFoundry } from "../../static/foundry.js";
import { MODE_FORMAT } from "../../static/armory-api.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };

/* ------------------------------------------------------------------ files as bytes */

const le32 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >>> 8) & 255; b[p + 2] = (v >>> 16) & 255; b[p + 3] = (v >>> 24) & 255; };
const le16 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >>> 8) & 255; };
/** A BMP of w×h at `bits`; `pixels` false: the headers and palette only (all detection reads). */
function bmp(w, h, bits = 8, { pixels = false, fill = 1 } = {}) {
  const pal = bits <= 8 ? (1 << bits) * 4 : 0;
  const stride = Math.ceil((w * bits) / 32) * 4;
  const off = 54 + pal;
  const len = off + (pixels ? stride * h : 4);
  const b = new Uint8Array(len);
  b[0] = 0x42; b[1] = 0x4d; le32(b, 2, len); le32(b, 10, off); le32(b, 14, 40);
  le32(b, 18, w); le32(b, 22, h); le16(b, 26, 1); le16(b, 28, bits); le32(b, 30, 0);
  if (bits <= 8) for (let i = 0; i < 1 << bits; i++) { b[54 + i * 4] = i; b[54 + i * 4 + 1] = 255 - i; b[54 + i * 4 + 2] = i; }
  if (pixels && bits === 8) b.fill(fill, off);
  return b;
}
function png(w, h) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  b[16] = w >>> 24; b[17] = (w >>> 16) & 255; b[18] = (w >>> 8) & 255; b[19] = w & 255;
  b[20] = h >>> 24; b[21] = (h >>> 16) & 255; b[22] = (h >>> 8) & 255; b[23] = h & 255;
  b[24] = 8; b[25] = 6;
  return b;
}
const tiles = (list) => { const b = new Uint8Array(list.length * 4); list.forEach(([x, y, t], i) => le32(b, i * 4, (x | (y << 12) | (t << 24)) >>> 0)); return b; };
const join = (...parts) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const MAP = tiles([[500, 500, 1], [501, 500, 2], [502, 501, 170]]);

/* ------------------------------------------------------------------ detection */

test("the stock sheets are the service's table: every name, size and frame", () => {
  // site-service crates/site-service/src/sheets.rs, SHEETS (name, width, height, frame width, frame height).
  const service = [
    ["ships", 360, 1152, 36, 36], ["ship1", 360, 144, 36, 36], ["ship2", 360, 144, 36, 36], ["ship3", 360, 144, 36, 36],
    ["ship4", 360, 144, 36, 36], ["ship5", 360, 144, 36, 36], ["ship6", 360, 144, 36, 36], ["ship7", 360, 144, 36, 36],
    ["ship8", 360, 144, 36, 36], ["bullets", 20, 50, 5, 5], ["bombs", 160, 208, 16, 16], ["mines", 160, 128, 16, 16],
    ["shrapnel", 80, 48, 8, 8], ["prizes", 160, 16, 16, 16], ["explode0", 112, 16, 16, 16], ["explode1", 288, 288, 48, 48],
    ["explode2", 320, 880, 80, 80], ["empburst", 400, 160, 80, 80], ["warp", 288, 144, 48, 48], ["exhaust", 304, 32, 16, 16],
    ["trail", 160, 80, 16, 16], ["rocket", 312, 48, 24, 24], ["repel", 480, 192, 96, 96], ["shield", 160, 16, 16, 16],
    ["super", 160, 16, 16, 16], ["powerb", 160, 48, 16, 16], ["goal", 144, 32, 16, 16], ["flag", 160, 32, 16, 16],
    ["warppnt", 160, 16, 16, 16], ["wall", 160, 32, 16, 16], ["over1", 240, 32, 16, 16], ["over2", 320, 96, 32, 32],
    ["over3", 240, 32, 16, 16], ["over4", 480, 192, 96, 96], ["over5", 320, 480, 80, 80], ["gradient", 14, 8, 14, 8],
    ["engyfont", 160, 24, 16, 24], ["hlthbar", 232, 28, 116, 28], ["icons", 234, 144, 26, 24], ["icondoor", 132, 26, 11, 13],
    ["tallfont", 384, 192, 8, 12], ["colors", 128, 40, 128, 40],
  ];
  assert.deepEqual(SHEETS.map((s) => [s.name, s.width, s.height, s.fw, s.fh]), service);
});

test("every stock sheet's size, as a BMP and a PNG, is a graphic; shared sizes name every sheet that fits", () => {
  const shared = { "360x144": 8, "160x16": 4, "160x32": 2, "240x32": 2, "480x192": 2 };
  for (const s of SHEETS) {
    for (const bytes of [bmp(s.width, s.height, 8), bmp(s.width, s.height, 24), png(s.width, s.height)]) {
      const got = detect(bytes);
      assert.equal(got.kind, "graphic", `${s.name}: ${got.problem}`);
      assert.ok(got.sheets.includes(s.name), s.name);
      assert.equal(got.sheets.length, shared[`${s.width}x${s.height}`] || 1, s.name);
    }
  }
  assert.deepEqual(sheetsOf(160, 32).map((s) => s.name), ["flag", "wall"]);
  assert.deepEqual(sheetsOf(480, 192).map((s) => s.name), ["repel", "over4"]);
  assert.deepEqual(detect(png(240, 32)).sheets, ["over1", "over3"]);
});

test("a tileset and a banner are 8-bit BMPs of their own sizes", () => {
  assert.deepEqual(detect(bmp(304, 160, 8)), { kind: "tileset", width: 304, height: 160, ext: "bmp" });
  assert.deepEqual(detect(bmp(12, 8, 8)), { kind: "banner", width: 12, height: 8, ext: "bmp" });
  assert.match(detect(bmp(304, 160, 24)).problem, /tileset is an 8-bit BMP/);
  assert.match(detect(bmp(12, 8, 4)).problem, /banner is an 8-bit BMP/);
  assert.equal(detect(png(304, 160)).problem, "A tileset is a BMP, not a PNG.");
  assert.equal(detect(png(12, 8)).problem, "A banner is a BMP, not a PNG.");
  assert.match(detect(bmp(100, 100, 8)).problem, /100×100, which is no stock sheet's size/);
});

test("a map: tiles alone, or after its own tileset; broken ones say why", () => {
  assert.deepEqual(detect(MAP), { kind: "map", ext: "lvl" });
  assert.deepEqual(detect(join(bmp(304, 160, 8, { pixels: true }), MAP)), { kind: "map", ext: "lvl" });
  assert.match(detect(join(bmp(304, 160, 8), new Uint8Array([1, 2, 3]))).problem, /tiles are broken/);
  assert.equal(detect(new Uint8Array([1, 2, 3])).problem, "This is not a map, a tileset, a graphic or a banner.");
  assert.equal(detect(tiles([[1, 1, 0]])).problem, "This is not a map, a tileset, a graphic or a banner.", "an empty tile");
  const cut = bmp(304, 160, 8).slice(0, 200);
  assert.equal(detect(cut).problem, "This BMP is cut short.");
  assert.equal(detect(new Uint8Array()).problem, "This file is empty.");
  const badPng = png(20, 50); badPng[12] = 0;
  assert.equal(detect(badPng).problem, "This PNG's header is broken.");
  const badBmp = bmp(20, 50, 7);
  assert.equal(detect(badBmp).problem, "This BMP's header is broken.");
});

test("each kind's own limit, in words", () => {
  assert.equal(sizeProblem({ kind: "banner" }, 2048), "");
  assert.equal(sizeProblem({ kind: "banner" }, 2049), "A banner may be at most 2 KB; this one is 2 KB.");
  assert.match(sizeProblem({ kind: "tileset" }, 70000), /at most 64 KB/);
  assert.equal(bytesWords(900), "900 bytes");
  assert.equal(bytesWords(3 * 1024 * 1024), "3 MB");
  assert.deepEqual(framesOf("ship1"), { fw: 36, fh: 36, cols: 10, count: 40 });
  assert.equal(framesOf("gradient").count, 1);
});

/* ------------------------------------------------------------------ previews */

/** A document whose canvases draw into plain arrays. */
function canvasDoc() {
  const doc = {
    createElement: (t) => {
      const e = new El(t, doc);
      if (t === "canvas") {
        e.getContext = () => ({
          createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: (img) => { e.drawn = img; },
        });
      }
      return e;
    },
  };
  return doc;
}

test("a BMP's pixels, top row first", () => {
  const b = bmp(2, 2, 8, { pixels: true, fill: 3 });
  const img = readBmpRgba(b);
  assert.equal(img.width, 2);
  assert.deepEqual([...img.rgba.slice(0, 4)], [3, 252, 3, 255], "palette entry 3, as RGB");
});

test("a graphic previews its first frame and plays its frames on hover; a map is drawn from its tiles", async () => {
  const doc = canvasDoc();
  const g = await preview(doc, "graphic", bmp(360, 144, 8, { pixels: true }), { sheet: "ship1", label: "Preview of ship1" });
  const c = g.querySelector("canvas");
  assert.equal(c.width, 36);
  assert.equal(c.drawn.width, 36);
  assert.equal(g.dataset.frames, "40");
  assert.equal(c.getAttribute("aria-label"), "Preview of ship1");
  assert.ok(g.listeners.mouseenter && g.listeners.mouseleave && g.listeners.focus);
  const m = mapPicture(MAP);
  assert.equal(m.width, 3 + 16, "cropped to its tiles, with a margin");
  const mp = await preview(doc, "map", MAP);
  assert.ok(mp.querySelector("canvas").drawn);
  const banner = await preview(doc, "banner", bmp(12, 8, 8, { pixels: true }));
  assert.equal(banner.querySelector("canvas").width, 12, "scaled up by CSS, drawn at its own size");
});

test("a file that can't be drawn says so; nothing throws", async () => {
  const doc = canvasDoc();
  for (const [kind, bytes] of [["map", new Uint8Array([1, 2, 3])], ["graphic", new Uint8Array([0x42, 0x4d, 9])], ["tileset", new Uint8Array()], ["graphic", png(20, 50)]]) {
    const p = await preview(doc, kind, bytes, { decodePng: async () => { throw new Error("no"); } });
    assert.equal(p.textContent, "Can't preview this file.", kind);
  }
  const empty = await preview(doc, "map", new Uint8Array());
  assert.equal(empty.textContent, "An empty map: no tiles yet.");
  const noCanvas = { createElement: (t) => new El(t, noCanvas) };
  assert.equal((await preview(noCanvas, "banner", bmp(12, 8, 8, { pixels: true }))).textContent, "Can't preview this file.");
});

/* ------------------------------------------------------------------ words */

test("a file's words, its saved name, and its address in the editor", () => {
  const it = { id: "a1", kind: "graphic", name: "Red: ships", made_by: "Nova", sheet: "ship2", size: 52000, file: "x7q.png", updated_at: 1800000000 };
  assert.match(fileWords(it), /^Made by Nova · a ship2 graphic · 51 KB · changed /);
  assert.equal(saveName(it), "Red_ ships.png");
  assert.equal(saveName({ kind: "map", name: "Arena" }), "Arena.lvl");
  assert.equal(nameFromFile("C:\\maps\\Big arena.lvl"), "Big arena");
  assert.equal(editorHref("a b"), "/create/map/?armory=a+b");
});

/* ------------------------------------------------------------------ My Armory */

const ACCOUNT = { id: 1, names: [{ name: "Nova" }, { name: "Kestrel" }] };
const FILE = (id, kind, name, extra = {}) => ({
  id, kind, name, made_by: "Nova", file: `${id}.${kind === "map" ? "lvl" : "bmp"}`, url: `https://up.example/a/${id}.${kind === "map" ? "lvl" : "bmp"}`,
  sha256: "ab".repeat(32), size: 1200, created_at: 1800000000, updated_at: 1800000000, ...extra,
});

function armoryPage() {
  const doc = canvasDoc();
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) { if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v; }
    e.append(...kids);
    return e;
  };
  const root = mk("div", { data: { armory: "" } }, [
    mk("p", { id: "armory-state" }),
    mk("div", { id: "armory-home", hidden: true }, [
      mk("p", { id: "modes-msg" }), mk("span", { id: "modes-count" }),
      mk("div", { id: "am-zone", hidden: true }, [mk("select", { id: "am-zone-pick" })]),
      mk("p", { id: "am-nozones", hidden: true }), mk("p", { id: "modes-empty", hidden: true }), mk("ul", { id: "modes-list" }),
      mk("input", { id: "am-file", type: "file", disabled: true }), mk("p", { id: "import-msg" }),
      mk("div", { id: "files-home" }),
    ]),
  ]);
  const body = mk("body", {}, [root]);
  doc.querySelector = (s) => body.querySelector(s);
  doc.body = body;
  return { doc, root };
}

function armoryService({ files = [], bytes = {}, uploadRefuse = null, renameRefuse = null, arenas = [{ name: "duel", state: "active" }] } = {}) {
  const store = new Map(files.map((f) => [f.id, { ...f }]));
  const calls = [];
  const f = async (path, init = {}) => {
    const method = init.method || "GET";
    const body = init.body instanceof Uint8Array ? init.body : init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const answer = (status, data, raw) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) });
    const json = (status, data) => answer(status, data, new Uint8Array());
    if (path === "/api/me") return json(200, ACCOUNT);
    if (path === "/api/me/zones") return json(200, { zones: [{ zone_id: "zmine", owner: true, online: true, bindings: [{ binding: "b", name: "Nova", bound_at: 1 }] }] });
    const ops = /^\/api\/me\/zones\/([^/]+)\/ops$/.exec(path);
    if (ops) {
      if (body.op === "zone_info") return json(200, { ok: { name: "Hyperspace" } });
      if (body.op === "list_my_arenas") return json(200, { ok: { arenas } });
      if (body.op === "set_arena_map") return json(200, { ok: { map: { sha256: body.args.sha256 } } });
    }
    if (path === "/api/me/armory" && method === "GET") {
      const items = [{ id: "m0", kind: "mode", name: "Fast duel", made_by: "Nova", feature: { id: "foundation.duel", version: "0.2.0" }, size: 100, created_at: 1, updated_at: 1 }, ...store.values()];
      return json(200, { items, limits: { modes: 100, mode_bytes: 16384, name_chars: 48, format: MODE_FORMAT, files: 300, file_bytes: 200 * 1024 * 1024, file_max: 2 * 1024 * 1024 } });
    }
    if (path.startsWith("/api/me/armory/files?") && method === "POST") {
      if (uploadRefuse) return json(uploadRefuse[0], { error: { code: uploadRefuse[1], message: uploadRefuse[2] || "" } });
      const q = new URLSearchParams(path.split("?")[1]);
      const id = `n${store.size}`;
      // as the service: a graphic's item names its sheet, the one asked for or the one its size fits
      const sheet = q.get("sheet") || (q.get("kind") === "graphic" ? (detect(body).sheets || [])[0] : "");
      const it = FILE(id, q.get("kind"), q.get("name"), { made_by: q.get("made_by"), size: body.length, ...(sheet ? { sheet } : {}) });
      store.set(id, it);
      bytes[id] = body;
      return json(201, it);
    }
    const fb = /^\/api\/me\/armory\/([^/]+)\/file$/.exec(path);
    if (fb) return bytes[fb[1]] ? answer(200, null, bytes[fb[1]]) : json(404, { error: { code: "no_such_item", message: "" } });
    const m = /^\/api\/me\/armory\/([^/?]+)$/.exec(path);
    if (m) {
      const it = store.get(m[1]);
      if (!it) return json(404, { error: { code: "no_such_item", message: "" } });
      if (method === "PATCH" && renameRefuse) return json(422, { error: { code: "invalid_item", message: renameRefuse } });
      if (method === "PATCH") { it.name = body.name; it.updated_at++; return json(200, it); }
      if (method === "DELETE") { store.delete(m[1]); return { ok: true, status: 204, headers: { get: () => null }, json: async () => null }; }
    }
    return json(404, { error: { code: "not_found", message: "" } });
  };
  f.calls = calls;
  f.store = store;
  return f;
}

function openArmory({ renameFiles = true, ...opts } = {}) {
  const { doc, root } = armoryPage();
  const fetch = armoryService(opts);
  const downloads = [];
  mount(doc, { fetch, location: { assign() {} }, store: { getItem: () => null, setItem() {}, removeItem() {} },
    download: (x) => downloads.push(x), readFile: async (x) => x.text, readBytes: async (x) => x.bytes, renameFiles });
  const section = (id) => root.querySelectorAll(".am-files").find((s) => s.dataset.sec === id);
  const card = (name) => root.querySelectorAll(".am-filecard").find((c) => c.querySelector(".am-name")._text === name);
  return { doc, root, fetch, downloads, section, card };
}

test("the Armory: a section per kind with its files and previews, apart from the game modes", async () => {
  const map = join(bmp(304, 160, 8, { pixels: true }), MAP);
  const { root, section, card } = openArmory({
    files: [FILE("f1", "map", "Big arena"), FILE("f2", "graphic", "Red ships", { sheet: "ship1", file: "f2.png" }), FILE("f3", "tileset", "Ice")],
    bytes: { f1: map, f3: bmp(304, 160, 8, { pixels: true }) },
  });
  await settle();
  assert.deepEqual(root.querySelectorAll(".am-files").map((s) => s.dataset.sec),
    ["ships", "weapons", "items", "effects", "mapart", "mapobjects", "screen", "hud", "banners", "tilesets", "maps"]);
  assert.equal(section("maps").querySelectorAll(".am-filecard").length, 1);
  assert.equal(section("ships").querySelectorAll(".am-filecard").length, 1, "a ship sheet is a ship");
  assert.equal(section("banners").querySelector(".hint")._text, "No banners yet.");
  assert.equal(section("banners").querySelector(".hint").hidden, false);
  assert.equal(root.querySelectorAll(".am-card").filter((c) => !c.className.includes("am-filecard")).length, 1, "the game mode is still in its own list");
  assert.match(root.querySelector(".am-files-count")._text, /^3 of 300 files · /);
  assert.ok(card("Big arena").querySelector("canvas"), "the map is drawn");
  assert.equal(card("Red ships").querySelector(".pv-none")._text, "Can't preview this file.", "its bytes aren't there");
  assert.equal(card("Big arena").link("Open in the map editor").href, "/create/map/?armory=f1");
  assert.ok(card("Big arena").button("Add to my arena"));
  assert.equal(card("Ice").button("Add to my arena"), null, "only a map goes to an arena");
});

test("upload: what a file is, said before it's kept; a graphic that fits several sheets asks which", async () => {
  const { root, fetch, section } = openArmory();
  await settle();
  const input = root.querySelector("#am-upfile");
  input.files = [{ name: "ships.bmp", bytes: bmp(360, 144, 8) }];
  await input.fire("change");
  await settle();
  assert.match(root.querySelector(".am-upfields").textContent, /ships\.bmp is a graphic \(360×144\)/);
  const sheet = root.querySelector("#am-up-sheet");
  assert.deepEqual(sheet.children.slice(1).map((o) => o.value), ["ship1", "ship2", "ship3", "ship4", "ship5", "ship6", "ship7", "ship8"]);
  const form = root.querySelector(".am-upfields");
  await form.fire("submit");
  assert.equal(root.querySelector("#am-up-msg")._text, "Say which graphic it is first.");
  assert.equal(fetch.calls.filter((c) => c.method === "POST").length, 0);
  sheet.value = "ship3";
  root.querySelector("#am-up-by").value = "Kestrel";
  await form.fire("submit");
  await settle();
  const post = fetch.calls.find((c) => c.method === "POST");
  const q = new URLSearchParams(post.path.split("?")[1]);
  assert.deepEqual(Object.fromEntries(q), { kind: "graphic", name: "ships", made_by: "Kestrel", sheet: "ship3" });
  assert.ok(post.body instanceof Uint8Array, "the raw file is the body");
  assert.equal(root.querySelector("#am-up-msg")._text, "Kept ships in Ships.");
  assert.equal(section("ships").querySelectorAll(".am-filecard").length, 1);
});

test("upload: the HUD sheets are graphics, kept without asking which (site-service#66)", async () => {
  for (const [w, h, name] of [[160, 24, "engyfont"], [232, 28, "hlthbar"], [234, 144, "icons"], [132, 26, "icondoor"], [384, 192, "tallfont"], [128, 40, "colors"]]) {
    assert.deepEqual(detect(png(w, h)).sheets, [name]);
    assert.equal(framesOf(name).count, Math.floor(w / sheetNamed(name).fw) * Math.floor(h / sheetNamed(name).fh), name);
  }
  assert.equal(framesOf("icons").count, 54, "the item icons: 9 to a row, 6 rows");
  const { root, fetch, section } = openArmory();
  await settle();
  const input = root.querySelector("#am-upfile");
  input.files = [{ name: "my icons.png", bytes: png(234, 144) }];
  await input.fire("change");
  await settle();
  assert.equal(root.querySelector("#am-up-sheet"), null, "one sheet fits: nothing to ask");
  await root.querySelector(".am-upfields").fire("submit");
  await settle();
  const post = fetch.calls.find((c) => c.method === "POST");
  assert.equal(new URLSearchParams(post.path.split("?")[1]).get("kind"), "graphic");
  assert.equal(root.querySelector("#am-up-msg")._text, "Kept my icons in HUD.");
  assert.deepEqual(section("hud").querySelectorAll(".am-filecard").filter((c) => !c.className.includes("am-default")).map((c) => c.querySelector(".am-name")._text), ["my icons"],
    "beside the stock cards");
});

test("upload: a file that isn't one of the four is refused with its reason, and never sent", async () => {
  const { root, fetch } = openArmory();
  await settle();
  const input = root.querySelector("#am-upfile");
  input.files = [{ name: "photo.bmp", bytes: bmp(640, 480, 24) }];
  await input.fire("change");
  await settle();
  assert.match(root.querySelector("#am-up-msg")._text, /^photo\.bmp: This image is 640×480/);
  input.files = [{ name: "tiles.png", bytes: png(304, 160) }];
  await input.fire("change");
  assert.equal(root.querySelector("#am-up-msg")._text, "tiles.png: A tileset is a BMP, not a PNG.");
  assert.equal(fetch.calls.filter((c) => c.method === "POST").length, 0);
});

test("upload: the service's refusals in plain words", async () => {
  const { root } = openArmory({ uploadRefuse: [409, "armory_full"] });
  await settle();
  const input = root.querySelector("#am-upfile");
  input.files = [{ name: "a.lvl", bytes: MAP }];
  await input.fire("change");
  await settle();
  assert.match(root.querySelector(".am-upfields").textContent, /a\.lvl is a map/);
  await root.querySelector(".am-upfields").fire("submit");
  await settle();
  assert.match(root.querySelector("#am-up-msg")._text, /full for files: it keeps 300 files/);
});

test("upload: a site that takes no files says so, and nothing is added", async () => {
  const { root } = openArmory({ uploadRefuse: [404, "not_found", "This site does not take uploads."] });
  await settle();
  const input = root.querySelector("#am-upfile");
  input.files = [{ name: "a.lvl", bytes: MAP }];
  await input.fire("change");
  await settle();
  await root.querySelector(".am-upfields").fire("submit");
  await settle();
  assert.equal(root.querySelector("#am-up-msg")._text, "This site isn't taking files yet, so nothing was added.");
  assert.match(root.querySelector(".am-upfields").textContent, /a\.lvl is a map/, "the form stays, to try again later");
});

test("files have Rename by default, now that the service renames them (site-service#55)", async () => {
  assert.equal(RENAME_FILES, true);
  const { card } = openArmory({ renameFiles: null, files: [FILE("f1", "banner", "Flag")] });
  await settle();
  assert.ok(card("Flag").button("Rename") && card("Flag").button("Download") && card("Flag").button("Delete"));
  const off = openArmory({ renameFiles: false, files: [FILE("f1", "banner", "Flag")] });
  await settle();
  assert.equal(off.card("Flag").button("Rename"), null);
});

test("rename: a name the service refuses says so in its words, not a game mode's", async () => {
  const { card } = openArmory({ files: [FILE("f1", "banner", "Flag")], renameRefuse: "A name has no control characters." });
  await settle();
  await card("Flag").button("Rename").click();
  card("Flag").querySelector(".am-rename").querySelector("input").value = "Team flag";
  await card("Flag").querySelector(".am-rename").fire("submit");
  await settle();
  assert.equal(card("Flag").querySelector(".am-note")._text, "The service refused the name: A name has no control characters.");
  assert.equal(renameMessage({ ok: false, error: { code: "invalid_item", message: "" } }), "The service refused the name.");
  assert.match(renameMessage({ ok: false, error: { code: "no_such_item", message: "" } }), /That file is no longer in your Armory/);
});

test("rename a shared file: the Foundry keeps the old name until it's shared again", async () => {
  const { root, card } = openArmory({ files: [FILE("f1", "banner", "Flag", { shared: { fid: "s1", state: "shared" } })] });
  await settle();
  await card("Flag").button("Rename").click();
  card("Flag").querySelector(".am-rename").querySelector("input").value = "Team flag";
  await card("Flag").querySelector(".am-rename").fire("submit");
  await settle();
  assert.equal(root.querySelector("#modes-msg")._text, "Renamed to Team flag. The Foundry shows the old name until you share it again.");
});

test("rename, download and delete a file", async () => {
  const { root, fetch, downloads, card } = openArmory({ files: [FILE("f1", "banner", "Flag")], bytes: { f1: bmp(12, 8, 8, { pixels: true }) } });
  await settle();
  await card("Flag").button("Rename").click();
  const input = card("Flag").querySelector(".am-rename").querySelector("input");
  input.value = "Team flag";
  await card("Flag").querySelector(".am-rename").fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.find((c) => c.method === "PATCH"), { method: "PATCH", path: "/api/me/armory/f1", body: { name: "Team flag" } });
  assert.equal(root.querySelector("#modes-msg")._text, "Renamed to Team flag.");
  await card("Team flag").button("Download").click();
  await settle();
  assert.equal(downloads[0].name, "Team flag.bmp");
  assert.equal(downloads[0].bytes.length, bmp(12, 8, 8, { pixels: true }).length);
  await card("Team flag").button("Delete").click();
  await card("Team flag").button("Delete it").click();
  await settle();
  assert.ok(fetch.calls.some((c) => c.method === "DELETE" && c.path === "/api/me/armory/f1"));
  assert.equal(card("Team flag"), undefined);
});

test("add a map to my arena: the zone is given the map's address, hash and size", async () => {
  const { fetch, card } = openArmory({ files: [FILE("f1", "map", "Big arena", { size: 4321 })] });
  await settle();
  await card("Big arena").button("Add to my arena").click();
  await settle();
  const sel = card("Big arena").querySelector(".am-toarena").querySelector("select");
  assert.equal(sel.children[0]._text, "duel · Hyperspace");
  await card("Big arena").button("Use this map").click();
  await settle();
  const set = fetch.calls.find((c) => c.body && c.body.op === "set_arena_map");
  assert.deepEqual(set.body.args, { name: "duel", file: "map.lvl", url: "https://up.example/a/f1.lvl", sha256: "ab".repeat(32), size: 4321 });
  assert.equal(card("Big arena").querySelector(".am-note")._text, "Big arena is duel's map now.");
});

test("add a map with no arena open says where to open one", async () => {
  const { card } = openArmory({ files: [FILE("f1", "map", "Big arena")], arenas: [] });
  await settle();
  await card("Big arena").button("Add to my arena").click();
  await settle();
  assert.match(card("Big arena").querySelector(".am-extra").textContent, /no open arena in a linked zone yet/);
});

/* ------------------------------------------------------------------ the Foundry */

function foundryPage() {
  const doc = canvasDoc();
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) { if (k === "id") e.id = v; else e[k] = v; }
    e.append(...kids);
    return e;
  };
  const root = mk("div", {}, [
    mk("p", { id: "foundry-state" }),
    mk("div", { id: "foundry-home", hidden: true }, [
      mk("p", { id: "fd-msg" }), mk("section", { id: "fd-one", hidden: true }, [mk("ul", { id: "fd-item" })]),
      mk("h2", { id: "fd-modes-h" }), mk("span", { id: "fd-page-words" }),
      mk("select", { id: "fd-kind" }), mk("div", { id: "fd-feature-field" }, [mk("select", { id: "fd-feature" })]),
      mk("p", { id: "fd-empty", hidden: true }), mk("ul", { id: "fd-list" }),
      mk("button", { id: "fd-newer", hidden: true }), mk("button", { id: "fd-older", hidden: true }),
    ]),
  ]);
  root.dataset.foundry = "";
  const body = mk("body", {}, [root]);
  doc.querySelector = (s) => body.querySelector(s);
  doc.body = body;
  return { doc, root };
}

test("the Foundry: a kind filter lists shared files with previews; keep a copy and download", async () => {
  const { doc, root } = foundryPage();
  const calls = [];
  const shared = [{ fid: "S1", kind: "map", name: "Lyra's maze", made_by: "Lyra", size: 900, shared_at: 1800000000, file: "s1.lvl" }];
  const fetch = async (path, init = {}) => {
    calls.push({ path, method: init.method || "GET" });
    const ok = (data, raw = new Uint8Array()) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => raw.buffer });
    if (path === "/features/features.json") return ok({ features: [] });
    if (path === "/api/me") return ok({ id: 1, names: [{ name: "Nova" }] });
    if (path === "/api/me/zones") return ok({ zones: [] });
    if (path.startsWith("/api/foundry?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      return ok({ items: q.get("kind") === "map" ? shared : [], page: 1, next: null });
    }
    if (path === "/api/foundry/S1/file") return ok(null, MAP.slice());
    if (path === "/api/foundry/S1/keep") return { ok: true, status: 201, headers: { get: () => null }, json: async () => ({ id: "K1", kind: "map" }) };
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({ error: { code: "not_found" } }) };
  };
  const downloads = [];
  mountFoundry(doc, { fetch, location: { hash: "" }, window: {}, download: (x) => downloads.push(x) });
  await settle();
  assert.equal(root.querySelector("#fd-empty")._text, "Nothing shared here yet.");
  const kind = root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle();
  assert.ok(calls.some((c) => c.path === "/api/foundry?kind=map"));
  assert.equal(root.querySelector("#fd-feature-field").hidden, true, "the bundle filter is for game modes");
  assert.equal(root.querySelector("#fd-modes-h")._text, "Maps");
  const card = root.querySelector(".fd-filecard");
  assert.match(card.querySelector(".fd-meta")._text, /^Made by Lyra · a map · 900 bytes · shared /);
  assert.ok(card.querySelector("canvas"), "drawn from the shared bytes");
  await card.button("Download").click();
  await settle();
  assert.equal(downloads[0].name, "Lyra's maze.lvl");
  await card.button("Keep a copy").click();
  await settle();
  assert.equal(root.querySelector("#fd-msg")._text, "Kept a copy of Lyra's maze: it's in your Armory's maps now.");
  assert.equal(card.link("Open in the map editor").href, "/create/map/?armory=K1");
});
