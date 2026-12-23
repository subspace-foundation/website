// The Map part of an arena's owner editors (static/arena-map.js, website#325): a map from the
// account's Armory (From your maps), the map editor links, and a site that takes no uploads, which
// says so before a file is picked. Against a stubbed site service and a zone that keeps the arena's
// map. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { tick } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import { takesUploads } from "../../static/uploads.js";
import { NO_UPLOADS, armoryEditorHref } from "../../static/arena-map.js";

const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ARMORY = [
  { id: "m1", kind: "map", name: "Duel Pit v2", url: "https://files.example.org/a/m1", sha256: "c1", size: 1500, made_by: "Nova" },
  { id: "m2", kind: "map", name: "Old pit", url: "https://files.example.org/a/m2", sha256: "AA", size: 2048, made_by: "Nova" },
  { id: "m3", kind: "map", name: "Huge", url: "https://files.example.org/a/m3", sha256: "c3", size: 9000, made_by: "Nova" },
  { id: "t1", kind: "tileset", name: "Walls", url: "https://files.example.org/a/t1", sha256: "c4", size: 100, made_by: "Nova" },
  { id: "m4", kind: "map", name: "No address", size: 10, made_by: "Nova" },
];

/** The site and a zone where Nova owns duel-pit, whose map is duel-pit.lvl (sha256 "aa"). */
function fakeSite({ uploadsOff = false, armory = ARMORY, armoryDown = false, uploads = [] } = {}) {
  const calls = [];
  const content = { arena: "duel-pit", settings: [], map: { name: "duel-pit.lvl", size: 2048, sha256: "aa" }, pending_map: null, files: [], pack: null };
  const policy = { mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes: ["map"], files_max: 2, file_max_bytes: 1000, map_max_bytes: 3000 };
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], arenas: policy } }];
      case "arena_content": return [200, { ok: structuredClone(content) }];
      case "set_arena_map": {
        content.map = { name: a.file, size: a.size, sha256: a.sha256 };
        return [200, { ok: { arena: a.name, map: content.map, pending: false } }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : init.body;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (isOps) res = answer(body.op, body.args || {});
    else if (path === "/api/me/uploads" && init.method === "GET") res = uploadsOff ? [404, { error: { code: "not_found", message: "There is nothing here." } }] : [200, { uploads, limits: {} }];
    else if (path === "/api/me/armory" && init.method === "GET") res = armoryDown ? [500, { error: { code: "internal", message: "" } }] : [200, { items: armory, limits: {} }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

const mapPart = async (fetch, opts = {}) => {
  const box = await ownerEditors(fetch, ZID, opts);
  await settle();
  return box.all().find((e) => e.className === "ow-part" && e.children[0]._text === "Map");
};
const ops = (fetch) => fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => c.body);
const lastOp = (fetch, op) => ops(fetch).filter((c) => c.op === op).at(-1);
const select = (sec) => sec.all().find((e) => e.tagName === "SELECT");
const armoryUse = (sec) => sec.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Use the map chosen from your maps");
const fileInput = (sec) => sec.all().find((e) => e.tagName === "INPUT" && e.type === "file");
const link = (sec, text) => sec.all().find((e) => e.tagName === "A" && e._text === text);

test("takesUploads: only the site's 404 not_found means no uploads", () => {
  assert.equal(takesUploads({ ok: false, status: 404, error: { code: "not_found" } }), false);
  assert.equal(takesUploads({ ok: true, status: 200, data: { uploads: [] }, error: null }), true);
  assert.equal(takesUploads({ ok: false, status: 0, error: { code: "network" } }), true, "offline: the upload says why");
  assert.equal(takesUploads({ ok: false, status: 401, error: { code: "not_signed_in" } }), true);
  assert.equal(takesUploads({ ok: false, status: 404, error: { code: "no_such_item" } }), true);
  assert.equal(takesUploads(null), true);
});

test("from your maps: the Armory's maps that a zone can fetch, the one in use marked", async () => {
  const sec = await mapPart(fakeSite());
  assert.ok(sec.byText("From your maps"));
  const opts = select(sec).children;
  assert.deepEqual(opts.map((o) => o.value), ["m1", "m2", "m3"], "maps only, each with an address and hash");
  assert.deepEqual(opts.map((o) => o._text), ["Duel Pit v2, 1 KB", "Old pit, 2 KB (in use)", "Huge, 9 KB"]);
  assert.equal(select(sec).value, "m1");
  assert.equal(link(sec, "Open it in the map editor").href, "/create/map/?armory=m1");
  select(sec).value = "m2";
  await select(sec).fire("change");
  assert.equal(link(sec, "Open it in the map editor").href, armoryEditorHref("m2"));
});

test("from your maps: Use this map asks the zone for set_arena_map with the item's url, sha256 and size", async () => {
  const fetch = fakeSite();
  const sec = await mapPart(fetch);
  await armoryUse(sec).click();
  await settle();
  assert.deepEqual(lastOp(fetch, "set_arena_map").args, { name: "duel-pit", file: "duel-pit-v2.lvl", url: "https://files.example.org/a/m1", sha256: "c1", size: 1500 });
  assert.ok(!fetch.calls.some((c) => c.key.startsWith("POST /api/me/uploads")), "kept already: nothing uploaded");
  assert.match(sec.textContent, /duel-pit now uses duel-pit-v2\.lvl\./);
  assert.match(sec.textContent, /Now: duel-pit-v2\.lvl, 1 KB\./);
  assert.equal(select(sec).children[0]._text, "Duel Pit v2, 1 KB (in use)", "the mark follows the map put in");
  assert.equal(select(sec).children[1]._text, "Old pit, 2 KB");
});

test("from your maps: a map larger than the zone takes is refused with the sizes", async () => {
  const fetch = fakeSite();
  const sec = await mapPart(fetch);
  select(sec).value = "m3";
  await select(sec).fire("change");
  await armoryUse(sec).click();
  await settle();
  assert.match(sec.textContent, /Huge is 9 KB; the zone takes maps up to 3 KB\./);
  assert.equal(lastOp(fetch, "set_arena_map"), undefined, "nothing asked of the zone");
});

test("from your maps: an empty Armory says where maps come from; one that can't be read says so", async () => {
  let sec = await mapPart(fakeSite({ armory: [] }));
  assert.equal(select(sec), undefined);
  assert.match(sec.textContent, /Maps you keep in your Armory show here/);
  sec = await mapPart(fakeSite({ armoryDown: true }));
  assert.equal(select(sec), undefined);
  assert.match(sec.textContent, /Your Armory maps could not be read/);
});

test("the map editor link opens this arena's map", async () => {
  const sec = await mapPart(fakeSite());
  assert.equal(link(sec, "Edit duel-pit's map in the map editor").href, `/create/map/?zone=${ZID}&arena=duel-pit`);
});

test("uploads on: the file picker is there, beside the Armory maps", async () => {
  const sec = await mapPart(fakeSite());
  assert.ok(fileInput(sec));
  assert.ok(!sec.textContent.includes(NO_UPLOADS));
});

test("uploads off: a note replaces the file picker before anything is picked; Armory maps still go in", async () => {
  const fetch = fakeSite({ uploadsOff: true });
  const sec = await mapPart(fetch);
  assert.equal(fileInput(sec), undefined, "no picker to pick from");
  assert.ok(sec.textContent.includes(NO_UPLOADS));
  assert.match(NO_UPLOADS, /isn't taking map files yet.*map editor.*Download.*zone's operator/);
  assert.ok(sec.byText("From your maps"), "the Armory dropdown is still shown");
  await armoryUse(sec).click();
  await settle();
  assert.equal(lastOp(fetch, "set_arena_map").args.url, "https://files.example.org/a/m1");
  assert.ok(!fetch.calls.some((c) => c.key.startsWith("POST /api/me/uploads")));
});

test("uploads off and no Armory maps: the note and the editor link, nothing to pick", async () => {
  const sec = await mapPart(fakeSite({ uploadsOff: true, armory: [] }));
  assert.ok(sec.textContent.includes(NO_UPLOADS));
  assert.equal(fileInput(sec), undefined);
  assert.equal(select(sec), undefined);
  assert.ok(link(sec, "Edit duel-pit's map in the map editor"));
});

test("My zones' Map part has no Random map: there is no builder's map to draw it on (website#477)", async () => {
  const sec = await mapPart(fakeSite());
  assert.equal(sec.all().find((e) => e.tagName === "BUTTON" && /^Random map/.test(e._text || "")), undefined);
});

test("Random map that fails says so in words, and the button works again (website#503 review)", async () => {
  const sec = await mapPart(fakeSite(), { random: async () => { throw new Error("the zone didn't answer"); } });
  const make = sec.all().find((e) => e.tagName === "BUTTON" && e._text === "Random map for its modes");
  assert.ok(make);
  await make.click();
  await settle();
  assert.match(sec.textContent, /No map was made: the zone didn't answer\. Try again\./);
  assert.doesNotMatch(sec.textContent, /Making a map/);
  assert.equal(make.disabled, false);
});
