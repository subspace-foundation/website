// This arena's armory (website#338): stock sheets replaced for everyone in an arena, through one
// level file, armory.lvz. The builder, the size checks, and the part on the arena's Look tab.
// node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { tick } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import { Lvz } from "../../static/lvz/lvz.js";
import {
  ARMORY_FILE, keptName, SLOTS, slotNamed, entryName, slotOfEntry, slotProblem, graphicsFor, buildArmory, readArmory, addProblem,
} from "../../static/arena-armory.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";

/** A BMP header for a `w`×`h` 8-bit image (the size is all that is read), with `pad` bytes after. */
function bmp(w, h, pad = 6) {
  const b = new Uint8Array(54 + pad), v = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; v.setUint32(2, b.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 8, true);
  for (let i = 54; i < b.length; i++) b[i] = i & 0xff;
  return b;
}
/** A PNG's signature and header for a `w`×`h` image. */
function png(w, h) {
  const b = new Uint8Array(33), v = new DataView(b.buffer);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  v.setUint32(8, 13); b.set([0x49, 0x48, 0x44, 0x52], 12); v.setUint32(16, w); v.setUint32(20, h);
  return b;
}

// ---- the slots and their sizes

test("the slots are the sheets a level file can replace, at the pack format's sizes", () => {
  const names = SLOTS.map((s) => s.name);
  for (const n of ["ships", "bullets", "bombs", "mines", "explode0", "explode1", "explode2", "warp", "exhaust", "trail", "goal", "flag", "prizes",
    "shrapnel", "warppnt", "repel", "shield", "super", "empburst", "rocket", "powerb", "over1", "over2", "over3", "over4", "over5", "wall", "gradient"]) {
    assert.ok(names.includes(n), n);
  }
  for (let i = 1; i <= 8; i++) assert.ok(names.includes(`ship${i}`));
  assert.equal(names.length, 36, "no HUD or font sheets: level files don't replace those");
  assert.deepEqual([slotNamed("ship3").width, slotNamed("ship3").height], [360, 144]);
  assert.deepEqual([slotNamed("ships").width, slotNamed("ships").height], [360, 1152]);
  assert.deepEqual([slotNamed("bombs").width, slotNamed("bombs").height], [160, 208]);
  assert.equal(slotNamed("engyfont"), null);
});

test("a slot's file inside the level file is named after its sheet; the extension is not what counts", () => {
  assert.equal(entryName("ship3"), "ship3.bm2");
  assert.equal(slotOfEntry("SHIP3.BM2"), "ship3");
  assert.equal(slotOfEntry("bombs.png"), "bombs");
  assert.equal(slotOfEntry("banner.png"), null);
});

test("each slot's image must be its sheet's exact size; a mismatch is refused with a clear message", () => {
  assert.equal(slotProblem("ship3", bmp(360, 144)), "");
  assert.equal(slotProblem("ship3", png(360, 144)), "", "a PNG too");
  assert.equal(slotProblem("bombs", bmp(160, 208)), "");
  assert.equal(slotProblem("ship3", bmp(360, 1152)), "Spider (ship3) must be a 360×144 image; this one is 360×1152.");
  assert.equal(slotProblem("bullets", png(20, 49)), "Bullets (bullets) must be a 20×50 image; this one is 20×49.");
  assert.equal(slotProblem("flag", bmp(160, 32)), "");
  assert.equal(slotProblem("wall", bmp(160, 32)), "", "flag and wall share a size: the slot says which");
  assert.match(slotProblem("ship1", new Uint8Array([1, 2, 3])), /not a map, a tileset, a graphic or a banner/);
  assert.match(slotProblem("ship1", new Uint8Array(0)), /empty/);
  assert.equal(slotProblem("icons", bmp(234, 144)), "icons is not a sheet a level file can replace.");
});

test("Armory graphics for a slot: its own sheet's, and for one ship any one ship's", () => {
  const items = [
    { id: "a", kind: "graphic", name: "Red", sheet: "ship3" },
    { id: "b", kind: "graphic", name: "Blue", sheet: "ship5" },
    { id: "c", kind: "graphic", name: "Fleet", sheet: "ships" },
    { id: "d", kind: "graphic", name: "Boom", sheet: "bombs" },
    { id: "e", kind: "graphic", name: "Wall", sheet: "wall" },
    { id: "f", kind: "tileset", name: "T" },
  ];
  assert.deepEqual(graphicsFor("ship1", items).map((x) => x.id), ["a", "b"]);
  assert.deepEqual(graphicsFor("ships", items).map((x) => x.id), ["c"]);
  assert.deepEqual(graphicsFor("bombs", items).map((x) => x.id), ["d"]);
  assert.deepEqual(graphicsFor("flag", items).map((x) => x.id), [], "the same size as wall, but not a flag");
});

// ---- the builder

test("buildArmory: one level file, a file per slot named after its sheet, holding the image's own bytes", async () => {
  const ship = bmp(360, 144), bombs = png(160, 208);
  const bytes = await buildArmory(new Map([["ship3", ship], ["bombs", bombs]]));
  const lvz = await Lvz.read(bytes);
  assert.deepEqual(lvz.files.map((f) => f.name), ["ship3.bm2", "bombs.bm2"]);
  assert.deepEqual([...(await Lvz.fileData(lvz.files[0]))], [...ship]);
  assert.deepEqual(lvz.objects, [], "no objects: it only replaces sheets");
  const back = await readArmory(bytes);
  assert.deepEqual([...back.keys()], ["ship3", "bombs"]);
  assert.deepEqual([...back.get("bombs")], [...bombs]);
});

test("buildArmory refuses a wrong size, and an empty armory", async () => {
  await assert.rejects(buildArmory(new Map([["ship3", bmp(100, 100)]])), /Spider \(ship3\) must be a 360×144 image; this one is 100×100\./);
  await assert.rejects(buildArmory(new Map()), /Pick at least one sheet/);
});

test("addProblem: within the zone's level file size, and a place among its level files", () => {
  assert.equal(addProblem(1000, 2000, [], 2), "");
  assert.match(addProblem(3000, 2000, [], 2), /armory\.lvz would be 3 KB; a level file on this arena may be at most 2 KB\./);
  const full = [{ name: "a.lvz" }, { name: "b.lvz" }];
  assert.match(addProblem(10, 2000, full, 2), /as many level files as the zone allows/);
  assert.equal(addProblem(10, 2000, [{ name: "a.lvz" }, { name: "Armory.lvz" }], 2), "", "an armory.lvz there is replaced, so it takes no new place");
});

// ---- the part, on the Look tab

/** The site and zone for the part: an owner whose zone takes level files (and restarts with `restart`),
    an Armory with `items` (each with `bytes`), and an arena with `files`. */
function fakeSite({ items = [], files = [], fileMax = 100000, filesMax = 4, restart = false, name = "Nova" } = {}) {
  const calls = [];
  const armoryItems = items.map((x) => ({ ...x }));
  const content = { arena: "duel-pit", settings: [], map: null, pending_map: null, files: files.map((f) => ({ ...f })), pack: null };
  let n = 0;
  const uploads = new Map();
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], arenas: { mode: "auto", owner_writes: ["files"], owner_controls: restart ? ["restart"] : [], files_max: filesMax, file_max_bytes: fileMax } } }];
      case "arena_content": return [200, { ok: structuredClone(content) }];
      case "list_arenas": return [200, { ok: { arenas: [{ name: "duel-pit", live: true }] } }];
      case "add_arena_file": {
        const got = uploads.get(a.url);
        if (!got || sha(got) !== a.sha256 || got.length !== a.size) return [409, { error: { code: "zone_error", message: "", zone_code: "bad_file" } }];
        content.files = content.files.filter((f) => f.name !== a.file).concat({ name: a.file, size: a.size, sha256: a.sha256 });
        return [200, { ok: { arena: a.name, files: content.files } }];
      }
      case "remove_arena_file":
        content.files = content.files.filter((f) => f.name !== a.file);
        return [200, { ok: { arena: a.name, files: content.files } }];
      case "restart_arena": return [200, { ok: { arena: a.name } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const json = (status, data) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
  const fetch = async (path, init = {}) => {
    const method = init.method || "GET";
    calls.push({ method, path, init });
    if (path === "/api/me") return json(200, name ? { names: [{ name }] } : { names: [] });
    if (path === `/api/me/zones/${ZID}/ops`) { const b = JSON.parse(init.body); calls.at(-1).op = b.op; calls.at(-1).args = b.args; return json(...answer(b.op, b.args || {})); }
    if (path === "/api/me/zones") return json(200, { zones: [] });
    if (path.startsWith("/api/me/uploads?kind=") && method === "POST") {
      const body = new Uint8Array(init.body);
      const url = `https://files.example.org/u/u${++n}`;
      uploads.set(url, body);
      return json(201, { name: `u${n}`, kind: "file", url, size: body.length, sha256: sha(body), created_at: 1, expires_at: 2 });
    }
    if (path === "/api/me/armory" && method === "GET") return json(200, { items: armoryItems.map(({ bytes, ...x }) => x), limits: {} });
    const file = /^\/api\/me\/armory\/([^/]+)\/file$/.exec(path);
    if (file) {
      const it = armoryItems.find((x) => x.id === file[1]);
      if (!it) return json(404, { error: { code: "no_such_item", message: "" } });
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => null, arrayBuffer: async () => it.bytes.slice().buffer };
    }
    if (path.startsWith("/api/me/armory/files?") && method === "POST") {
      const q = new URLSearchParams(path.split("?")[1]);
      const body = new Uint8Array(init.body);
      const it = { id: `k${++n}`, kind: q.get("kind"), name: q.get("name"), made_by: q.get("made_by"), size: body.length, sha256: sha(body), bytes: body };
      armoryItems.push(it);
      const { bytes, ...out } = it;
      return json(201, out);
    }
    const del = /^\/api\/me\/armory\/([^/]+)$/.exec(path);
    if (del && method === "DELETE") { const i = armoryItems.findIndex((x) => x.id === del[1]); if (i >= 0) armoryItems.splice(i, 1); return json(204, null); }
    return json(404, { error: { code: "not_found", message: "" } });
  };
  fetch.calls = calls;
  fetch.content = content;
  fetch.armory = armoryItems;
  fetch.uploads = uploads;
  return fetch;
}
const part = (box, title) => box.all().find((e) => e.className.split(" ")[0] === "ow-part" && e.children[0]._text === title);
const openArmory = async (fetch) => part(await ownerEditors(fetch, ZID, { parts: ["files", "armory"] }), "This arena's armory");
const pickerFor = (sec, slot) => sec.all().find((e) => e.tagName === "SELECT" && e.getAttribute("aria-label") === `${slotNamed(slot).words}: replace with`);
const fileFor = (sec, slot) => pickerFor(sec, slot).parent.all().find((e) => e.tagName === "INPUT" && e.type === "file");
const choose = async (sel, value) => { sel.value = value; await sel.fire("change"); await settle(); };
const drop = async (input, name, bytes) => { input.files = [{ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer }]; await input.fire("change"); await settle(); };
const ops = (fetch, op) => fetch.calls.filter((c) => c.op === op).map((c) => c.args);

test("the part: an Armory graphic for a ship, an uploaded file for bombs, the size shown, then put on the arena", async () => {
  const red = bmp(360, 144);
  const fetch = fakeSite({ items: [{ id: "g1", kind: "graphic", name: "Red Spider", sheet: "ship5", bytes: red }] });
  const sec = await openArmory(fetch);
  assert.ok(sec, "shown where level files are allowed");
  assert.match(sec.textContent, /duel-pit uses the stock sheets: no armory\.lvz yet\./);
  const put = sec.button("Put armory.lvz on duel-pit");
  assert.equal(put.disabled, true, "nothing picked");
  assert.match(sec.textContent, /Pick at least one sheet to replace\./);
  const ship3 = pickerFor(sec, "ship3");
  assert.deepEqual(ship3.children.map((o) => o.textContent), ["Stock", "Red Spider (ship5)"], "one ship's art fits any one ship");
  await choose(ship3, "g1");
  assert.match(sec.textContent, /Red Spider, from your Armory/);
  await drop(fileFor(sec, "bombs"), "boom.png", png(160, 208));
  assert.match(sec.textContent, /boom\.png, a file/);
  assert.match(sec.textContent, /armory\.lvz: 2 sheets, \d+ bytes of the 98 KB a level file may be\./, "the size before adding");
  assert.equal(put.disabled, false);
  await put.click();
  await settle();
  const add = ops(fetch, "add_arena_file").at(-1);
  assert.equal(add.file, "armory.lvz");
  const sent = fetch.uploads.get(add.url);
  assert.equal(createHash("sha256").update(sent).digest("hex"), add.sha256, "the hash of the bytes sent");
  const back = await readArmory(sent);
  assert.deepEqual([...back.keys()], ["ship3", "bombs"]);
  assert.deepEqual([...back.get("ship3")], [...red]);
  assert.match(sec.textContent, /Put armory\.lvz on duel-pit\. Players get it when the arena restarts\./);
  assert.match(sec.textContent, /duel-pit has an armory\.lvz/);
  const kept = fetch.armory.filter((x) => x.kind === "lvz");
  assert.deepEqual(kept.map((x) => [x.name, x.sha256]), [["duel-pit armory.lvz", add.sha256]], "a copy in Your LVZ");
});

test("a mismatched image is refused for its slot, with the sheet's size, and nothing is picked", async () => {
  const fetch = fakeSite();
  const sec = await openArmory(fetch);
  await drop(fileFor(sec, "ship1"), "big.bmp", bmp(360, 1152));
  assert.match(sec.textContent, /Warbird \(ship1\) must be a 360×144 image; this one is 360×1152\./);
  assert.equal(sec.button("Put armory.lvz on duel-pit").disabled, true);
  await drop(fileFor(sec, "ships"), "big.bmp", bmp(360, 1152));
  assert.equal(sec.button("Put armory.lvz on duel-pit").disabled, false, "the same image fits all eight ships");
});

test("an armory.lvz over the zone's level file size is shown and not added", async () => {
  const fetch = fakeSite({ fileMax: 100 });
  const sec = await openArmory(fetch);
  await drop(fileFor(sec, "bombs"), "boom.bmp", bmp(160, 208, 400));
  assert.match(sec.textContent, /armory\.lvz would be \d+ bytes; a level file on this arena may be at most 100 bytes\./);
  assert.equal(sec.button("Put armory.lvz on duel-pit").disabled, true);
  await sec.button("Put armory.lvz on duel-pit").click();
  await settle();
  assert.deepEqual(ops(fetch, "add_arena_file"), []);
});

test("an earlier armory.lvz is replaced, not stacked; its slots open when Your LVZ keeps its copy", async () => {
  const old = await buildArmory(new Map([["flag", bmp(160, 32)]]));
  const sha = createHash("sha256").update(old).digest("hex");
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: old.length, sha256: sha }, { name: "walls.lvz", size: 9, sha256: "bb" }], filesMax: 2,
    items: [{ id: "L1", kind: "lvz", name: "duel-pit armory.lvz", sha256: sha, size: old.length, bytes: old }] });
  const sec = await openArmory(fetch);
  assert.match(sec.textContent, /duel-pit has an armory\.lvz \(\d+ bytes\)\. Putting one on replaces it\./);
  assert.match(sec.textContent, /On the arena now/, "the flag slot, from the kept copy");
  assert.equal(pickerFor(sec, "flag").value, "picked");
  assert.equal(pickerFor(sec, "flag").children.at(-1).textContent, "From the arena's armory.lvz");
  await drop(fileFor(sec, "bombs"), "b.bmp", bmp(160, 208));
  assert.match(sec.textContent, /armory\.lvz: 2 sheets/, "the zone's two level files are full, but armory.lvz replaces its own");
  await sec.button("Put armory.lvz on duel-pit").click();
  await settle();
  assert.deepEqual(fetch.content.files.map((f) => f.name).sort(), ["armory.lvz", "walls.lvz"], "one armory.lvz");
  const back = await readArmory(fetch.uploads.get(ops(fetch, "add_arena_file").at(-1).url));
  assert.deepEqual([...back.keys()].sort(), ["bombs", "flag"], "the kept slots stay");
  assert.deepEqual(fetch.armory.filter((x) => x.kind === "lvz").map((x) => x.id).includes("L1"), false, "the old kept copy is replaced");
});

test("an armory.lvz not kept in Your LVZ says its slots don't open here", async () => {
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: 50, sha256: "cd".repeat(32) }] });
  const sec = await openArmory(fetch);
  assert.match(sec.textContent, /duel-pit's armory\.lvz isn't kept in Your LVZ, so its slots don't open here/);
});

test("Reset to stock removes armory.lvz, asked first; a zone that lets owners restart then offers it", async () => {
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: 50, sha256: "cd".repeat(32) }], restart: true });
  const sec = await openArmory(fetch);
  await sec.button("Reset to stock").click();
  assert.deepEqual(ops(fetch, "remove_arena_file"), [], "asked first");
  assert.match(sec.textContent, /Remove armory\.lvz from duel-pit\? Its ships, weapons and effects go back to the stock sheets when the arena restarts\./);
  await sec.button("Remove armory.lvz").click();
  await settle();
  assert.deepEqual(ops(fetch, "remove_arena_file"), [{ name: "duel-pit", file: "armory.lvz" }]);
  assert.match(sec.textContent, /Removed armory\.lvz: duel-pit is back to the stock sheets\./);
  assert.match(sec.textContent, /duel-pit uses the stock sheets/);
  assert.equal(sec.button("Reset to stock").hidden, true);
  await sec.button("Restart arena now…").click();
  await sec.button("Restart duel-pit").click();
  await settle();
  assert.deepEqual(ops(fetch, "restart_arena"), [{ name: "duel-pit" }]);
});

test("the Level files part shows armory.lvz once it is put on", async () => {
  const fetch = fakeSite();
  const box = await ownerEditors(fetch, ZID, { parts: ["files", "armory"] });
  const sec = part(box, "This arena's armory");
  await drop(fileFor(sec, "bombs"), "b.bmp", bmp(160, 208));
  await sec.button("Put armory.lvz on duel-pit").click();
  await settle();
  assert.match(part(box, "Level files").textContent, /armory\.lvz, \d+ bytes/);
});

test("with no pilot name, no copy is kept, and it says so", async () => {
  const fetch = fakeSite({ name: "" });
  const sec = await openArmory(fetch);
  await drop(fileFor(sec, "bombs"), "b.bmp", bmp(160, 208));
  await sec.button("Put armory.lvz on duel-pit").click();
  await settle();
  assert.match(sec.textContent, /No copy is kept in Your LVZ \(no pilot name could be read for your account\)/);
  assert.equal(ops(fetch, "add_arena_file").length, 1, "the arena has it all the same");
});

test("a slot picked from a file shows that file in its picker, and Stock undoes it", async () => {
  const fetch = fakeSite();
  const sec = await openArmory(fetch);
  const bombs = pickerFor(sec, "bombs");
  await drop(fileFor(sec, "bombs"), "boom.png", png(160, 208));
  assert.equal(bombs.value, "picked");
  assert.equal(bombs.children.at(-1).textContent, "boom.png");
  assert.equal(sec.button("Put armory.lvz on duel-pit").disabled, false);
  await choose(bombs, "");
  assert.equal(bombs.value, "");
  assert.equal(bombs.children.length, 1, "only Stock again");
  assert.match(sec.textContent, /Pick at least one sheet to replace\./);
  assert.equal(sec.button("Put armory.lvz on duel-pit").disabled, true);
});

test("a refused image or a failed read keeps the pick there was, and the picker says it", async () => {
  const fetch = fakeSite({ items: [{ id: "g1", kind: "graphic", name: "Big Boom", sheet: "bombs", bytes: png(160, 208) }, { id: "g2", kind: "graphic", name: "Gone", sheet: "bombs", bytes: null }] });
  const sec = await openArmory(fetch);
  const bombs = pickerFor(sec, "bombs");
  await choose(bombs, "g1");
  assert.equal(bombs.value, "g1");
  await drop(fileFor(sec, "bombs"), "small.png", png(16, 16));
  assert.match(sec.textContent, /Bombs \(bombs\) must be a 160×208 image; this one is 16×16\./);
  assert.equal(bombs.value, "g1", "still the Armory pick");
  fetch.armory.find((x) => x.id === "g2").id = "g2-moved"; // its file is gone: the read fails
  await choose(bombs, "g2");
  assert.equal(bombs.value, "g1", "back to the pick that is still in place");
  assert.match(sec.textContent, /armory\.lvz: 1 sheet/);
});

test("a slow Armory read doesn't overwrite a later choice", async () => {
  const fetch = fakeSite({ items: [{ id: "g1", kind: "graphic", name: "Red", sheet: "ship3", bytes: bmp(360, 144) }] });
  const sec = await openArmory(fetch);
  const ship3 = pickerFor(sec, "ship3");
  ship3.value = "g1";
  const pending = ship3.fire("change"); // its read is under way
  await choose(ship3, "");
  await pending;
  await settle();
  assert.equal(ship3.value, "");
  assert.match(sec.textContent, /Pick at least one sheet to replace\./, "ship3 isn't in the build");
  // and back to a pick there was, while a read is under way: its note again, not "Reading it…"
  await drop(fileFor(sec, "ship3"), "red.bmp", bmp(360, 144));
  ship3.value = "g1";
  const slow = ship3.fire("change");
  await choose(ship3, "picked");
  await slow;
  await settle();
  assert.equal(ship3.value, "picked");
  assert.match(sec.textContent, /red\.bmp, a file/);
  assert.doesNotMatch(sec.textContent, /Reading it…/);
});

test("each picker offers Stock before the Armory is read", async () => {
  const { showArmoryPart } = await import("../../static/arena-armory.js");
  const { El } = await import("./dom.mjs");
  const doc = { createElement: (tag) => new El(tag, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const box = el("div");
  const kit = { el, say: (n, x) => { n.textContent = x || ""; }, name: "duel-pit", st: { content: { files: [] } }, limits: { file: 1000, filesMax: 4 },
    part: (title) => { const s = el("div", "ow-part"); s.append(el("h4", "", title)); return s; }, button: (t) => el("button", "", t), status: () => el("p", "formmsg"),
    sendFile: async () => null, askZone: async () => null, fileArgs: () => ({}), fetchImpl: () => new Promise(() => {}) };
  showArmoryPart(box, kit); // the Armory never answers
  const sel = box.all().find((e) => e.tagName === "SELECT");
  assert.deepEqual(sel.children.map((o) => o.textContent), ["Stock"]);
});

test("the kept copy replaces only the earlier armory's own copy; another of the same name stays", async () => {
  const old = await buildArmory(new Map([["flag", bmp(160, 32)]]));
  const sha = createHash("sha256").update(old).digest("hex");
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: old.length, sha256: sha }],
    items: [{ id: "L1", kind: "lvz", name: "duel-pit armory.lvz", sha256: sha, size: old.length, bytes: old },
      { id: "L2", kind: "lvz", name: "duel-pit armory.lvz", sha256: "ab".repeat(32), size: 9, bytes: new Uint8Array(9) }] });
  const sec = await openArmory(fetch);
  await drop(fileFor(sec, "bombs"), "b.bmp", bmp(160, 208));
  await sec.button("Put armory.lvz on duel-pit").click();
  await settle();
  const ids = fetch.armory.filter((x) => x.kind === "lvz").map((x) => x.id);
  assert.ok(!ids.includes("L1"), "the earlier armory's copy goes");
  assert.ok(ids.includes("L2"), "another zone's (or the pilot's own) copy of that name stays");
});

test("a kept copy's name fits the Armory's 48 characters", () => {
  assert.equal(keptName("duel-pit"), "duel-pit armory.lvz");
  const long = keptName("a".repeat(60));
  assert.equal(long.length, 48);
  assert.ok(long.endsWith(" armory.lvz"));
  const emoji = keptName("a".repeat(36) + "🚀🚀🚀");
  assert.equal(emoji, "a".repeat(36) + "🚀 armory.lvz", "cut by code points, never half an emoji");
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji));
});

test("a slot set to Stock while the arena's armory is read stays Stock", async () => {
  const old = await buildArmory(new Map([["flag", bmp(160, 32)]]));
  const sha = createHash("sha256").update(old).digest("hex");
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: old.length, sha256: sha }],
    items: [{ id: "L1", kind: "lvz", name: "duel-pit armory.lvz", sha256: sha, size: old.length, bytes: old }] });
  const slow = async (path, init) => {
    if (path === "/api/me/armory/L1/file") {
      const flag = box && part(box, "This arena's armory") && pickerFor(part(box, "This arena's armory"), "flag");
      if (flag) { flag.value = ""; await flag.fire("change"); } // the owner picks Stock for the flag meanwhile
    }
    return fetch(path, init);
  };
  let box = null;
  const p = ownerEditors(slow, ZID, { parts: ["files", "armory"], settle: 0 });
  box = await p;
  await settle();
  const sec = part(box, "This arena's armory");
  assert.equal(pickerFor(sec, "flag").value, "");
  assert.doesNotMatch(sec.textContent, /On the arena now/);
});

test("removing armory.lvz in Level files updates the armory part; Reset then isn't offered", async () => {
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: 50, sha256: "cd".repeat(32) }] });
  const box = await ownerEditors(fetch, ZID, { parts: ["files", "armory"] });
  const sec = part(box, "This arena's armory");
  assert.equal(sec.button("Reset to stock").hidden, false);
  await sec.button("Reset to stock").click(); // the confirm is open
  const files = part(box, "Level files");
  await files.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Remove armory.lvz").click();
  await settle();
  assert.match(sec.textContent, /duel-pit uses the stock sheets/);
  assert.equal(sec.button("Reset to stock").hidden, true);
  assert.equal(sec.all().some((e) => e.tagName === "BUTTON" && e._text === "Remove armory.lvz"), false, "the confirm is closed");
});

test("Put and Reset wait for each other", async () => {
  const fetch = fakeSite({ files: [{ name: "armory.lvz", size: 50, sha256: "cd".repeat(32) }] });
  const sec = await openArmory(fetch);
  await drop(fileFor(sec, "bombs"), "b.bmp", bmp(160, 208));
  const put = sec.button("Put armory.lvz on duel-pit");
  const going = put.click();
  assert.equal(sec.button("Reset to stock").disabled, true, "while armory.lvz is being put on");
  await going;
  await settle();
  assert.equal(sec.button("Reset to stock").disabled, false);
});

test("each slot's note is announced and tied to its picker; each file input is named", async () => {
  const sec = await openArmory(fakeSite());
  const sel = pickerFor(sec, "ship3");
  const note = sec.all().find((e) => e.id === sel.getAttribute("aria-describedby"));
  assert.equal(note.getAttribute("role"), "status");
  assert.equal(fileFor(sec, "ship3").getAttribute("aria-label"), "Spider: replace with a file");
  assert.equal(sec.dataset.part, "armory");
});
