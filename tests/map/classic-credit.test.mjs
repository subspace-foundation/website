// A map that carries a sheet of the Classic community tilesets says whose tiles they are when it leaves
// the page (website#263): Download carries the sheet's credit, and the Foundation asks for no licence
// it can't give. A map with its own, the Foundry's or Continuum's classic tiles says nothing new.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { openEditor, ROOT } from "./page-dom.mjs";
import { Lvl } from "../../static/map/lvl.js";
import { LvlFile } from "../../static/map/tiles.js";
import { Dlg } from "../../static/map/dialogs.js";
import { CLASSIC, POLICY, readIndex, shortCredit } from "../../static/tiles/classic.js";
import { classicSheetOf, sha256Hex } from "../../static/map/tilesets.js";
import { saveMap, libraryWords } from "../../static/map/library.js";
import { CLASSIC_UPLOAD_WORDS } from "../../static/uploads.js";
import * as C from "../../tools/classic_tilesets.mjs";
import { writeFixture } from "../tiles/classic-fixture.mjs";

const FOUNDRY_BMP = new Uint8Array(readFileSync(join(ROOT, "static/tiles/themes/foundry.bmp")));
const CREDIT = shortCredit([{ file: "Fixture0001.bmp", year: "2003", text: "Fixture Zone" }]);
const ZONE = "zlocal1";
/** The one arena in the public directory, owned by the player. */
const ENTRY = { zone: { id: ZONE, name: "Local Test Zone" }, arena: "duel-pit", owner: "Pilot", created_at: 1, changed_at: 1, players: 0, join: "https://play.example.org/local?arena=duel-pit" };

// the collection the build copies in: one fixture sheet, as tools/classic_tilesets.mjs makes it
const dir = mkdtempSync(join(tmpdir(), "classic-credit-"));
const { spec } = writeFixture(dir);
const { files } = C.buildCollection(dir, spec);
after(() => rmSync(dir, { recursive: true, force: true }));
const SHEET = files["fixture.bmp"];
const sheets = readIndex(JSON.parse(files["index.json"]));
const served = new Map(sheets.flatMap((s) => [[s.bmp, files[`${s.id}.bmp`]], [s.layout, files[`${s.id}.json`]]]));

/** The site: Continuum's classic tiles, the Foundry's, the collection above, one arena of the player's
    own, and an account the site takes no files for. `ops` logs the zone ops asked of. */
function site() {
  const ops = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || "GET").toUpperCase();
    if (u === "/create/map/tiles.bm2") return new Response(FOUNDRY_BMP);
    if (u.startsWith("/static/tiles/themes/")) {
      try { return new Response(readFileSync(join(ROOT, u))); } catch { return new Response("", { status: 404 }); }
    }
    if (served.has(u)) return new Response(served.get(u));
    if (u === CLASSIC.index) return new Response(files["index.json"], { headers: { "Content-Type": "application/json" } });
    if (u.startsWith("/api/arenas")) return json({ arenas: [ENTRY], next: null });
    if (u === "/api/me/zones") return json({ zones: [{ zone_id: ZONE, online: true, bindings: [{}] }] });
    if (u === "/api/me/uploads" && method === "GET") return json({ error: { code: "not_signed_in", message: "" } }, 401);
    if (u.startsWith("/api/me/uploads?kind=map") && method === "POST") {
      const bytes = new Uint8Array(init.body);
      ops.push(["upload", bytes.length]);
      return json({ name: "u.lvl", kind: "map", url: "https://site.test/u/1", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    if (u === `/api/me/zones/${ZONE}/ops` && method === "POST") {
      const { op, args } = JSON.parse(init.body);
      ops.push([op, args]);
      if (op === "zone_info") return json({ ok: { name: "Local Test Zone" } });
      if (op === "list_my_arenas") return json({ ok: { arenas: [{ name: "duel-pit", state: "active" }] } });
      if (op === "arena_content") return json({ ok: { settings: [] } }); // no map of its own, no spawn settings to set
      if (op === "set_arena_map") return json({ ok: { map: { name: args.file, size: args.size }, pending: false } });
      return json({ ok: {} });
    }
    return new Response("", { status: 404 });
  };
  return { fetch, ops: () => ops.map(([op]) => op) };
}

/** Records every confirm the page asks, and answers yes. */
function confirms() {
  const asked = [];
  Dlg.confirm = async (text) => { asked.push(text); return true; };
  return asked;
}

/** A map of a few walls on `bmp`, as a .lvl opened from disk is. */
const mapOn = (bmp) => {
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let x = 500; x < 520; x++) grid[500 * Lvl.N + x] = 1;
  return LvlFile.join(bmp, null, Lvl.serialize(grid, null));
};

test("a .lvl opened from disk that carries a Classic community sheet is known by its bytes", async () => {
  const asked = confirms();
  const ed = await openEditor(site().fetch, "", { classic: true });
  await ed.settle();
  ed.$("openfile").files = [new File([mapOn(SHEET)], "walls.lvl")];
  await ed.$("openfile").fire("change");
  await ed.settle();
  assert.equal(ed.$("tilesetpick").value, "classic:fixture", "the sheet the map carries is the one shown");
  assert.match(ed.$("tilesetnote").textContent, new RegExp(`Fixture, from the ${CLASSIC.label.replace(/[()]/g, "\\$&")}:`));
  ed.$("download").click();
  await ed.settle();
  const msg = ed.$("msg").textContent;
  assert.match(msg, /^Downloaded walls\.lvl /);
  assert.ok(msg.includes(`Fixture: ${CREDIT}`), `the credit is in the message: ${msg}`);
  assert.ok(msg.includes(POLICY), "and where to ask for a correction or its removal");
  assert.deepEqual(asked, [], "the credit is stated, not asked as a licence");
});

test("Put on an arena carries the credit too", async () => {
  const asked = confirms();
  const s = site();
  const ed = await openEditor(s.fetch, "", { classic: true });
  await ed.settle();
  ed.$("openfile").files = [new File([mapOn(SHEET)], "walls.lvl")];
  await ed.$("openfile").fire("change");
  await ed.settle();
  assert.equal(ed.$("tilesetpick").value, "classic:fixture");
  ed.$("arenapick")._value = `${ZONE}\nduel-pit`;
  await ed.$("arenapick").fire("change");
  await ed.settle();
  assert.equal(ed.$("publish").disabled, false, "the map can go on the arena");
  ed.$("publish").click();
  await ed.settle();
  const msg = ed.$("msg").textContent;
  assert.match(msg, /^duel-pit now uses walls\.lvl\./, msg);
  assert.ok(msg.includes(`Fixture: ${CREDIT}`), `the credit is in the message: ${msg}`);
  assert.ok(s.ops().includes("set_arena_map"), "the arena was asked for the map");
  assert.deepEqual(asked, [], "no licence is asked for");
});

test("a map with the Foundry's tiles says nothing of the classic credit on Download", async () => {
  const asked = confirms();
  const ed = await openEditor(site().fetch, "", { classic: true });
  await ed.settle();
  ed.$("openfile").files = [new File([mapOn(FOUNDRY_BMP)], "foundry.lvl")];
  await ed.$("openfile").fire("change");
  await ed.settle();
  assert.equal(ed.$("tilesetpick").value, "foundry");
  ed.$("download").click();
  await ed.settle();
  const msg = ed.$("msg").textContent;
  assert.match(msg, /^Downloaded foundry\.lvl /);
  assert.ok(!msg.includes("Classic community tileset"), `nothing said of the classic tiles: ${msg}`);
  assert.ok(!msg.includes(POLICY));
  assert.deepEqual(asked, []);
});

test("a map opened while an older one's sheet is still being known is not overwritten", async () => {
  const asked = confirms();
  const ed = await openEditor(site().fetch, "", { classic: true });
  await ed.settle();
  // the first map carries the fixture sheet, so its tileset is known by a hash of its bytes, which
  // is still being worked out when the second map, with no tileset of its own, opens and finishes
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  for (let x = 500; x < 520; x++) grid[500 * Lvl.N + x] = 1;
  ed.$("openfile").files = [new File([mapOn(SHEET)], "old.lvl")];
  const opening = ed.$("openfile").fire("change");
  ed.$("openfile").files = [new File([Lvl.serialize(grid, null)], "new.lvl")];
  await Promise.all([opening, ed.$("openfile").fire("change")]);
  await ed.settle();
  assert.equal(ed.$("tilesetpick").value, "classic", "the newer map shows its own choice, not the older map's sheet");
  assert.match(ed.$("msg").textContent, /^Opened new\.lvl: 20 tiles\./);
  assert.deepEqual(asked, [], "neither opening asks anything");
});

test("a map carrying a Classic community sheet can't be kept in Your maps", async () => {
  const kept = [];
  const client = {
    uploadFile: async (kind, bytes, opts) => { kept.push([kind, opts.name]); return { ok: true, data: { id: "n1" } }; },
    remove: async () => ({ ok: true }),
  };
  const res = await saveMap(client, mapOn(SHEET), "walls", "Nova", "", site().fetch);
  assert.equal(res.ok, false);
  assert.equal(res.r.error.code, "classic_tiles");
  assert.equal(libraryWords(res.r), CLASSIC_UPLOAD_WORDS, "the refusal is said in the same words an upload uses");
  assert.deepEqual(kept, [], "the Armory was not asked");

  const own = await saveMap(client, mapOn(FOUNDRY_BMP), "foundry", "Nova", "", site().fetch);
  assert.equal(own.ok, true, "a map of the site's own tiles is kept as before");
  assert.deepEqual(kept, [["map", "foundry"]]);
});

test("a Classic community sheet is known by its recorded hash, then by its picture", async () => {
  const hash = await sha256Hex(SHEET);
  assert.equal(hash.length, 64);
  const sheet = { bmp: SHEET, sha256: hash };
  assert.equal(await classicSheetOf({ "classic:fixture": sheet }, SHEET), "classic:fixture");
  // the hash alone knows it, where the picture is another sheet's
  assert.equal(await classicSheetOf({ "classic:fixture": { bmp: FOUNDRY_BMP, sha256: hash } }, SHEET), "classic:fixture");
  // with no hash to go by, only the picture tells
  assert.equal(await classicSheetOf({ "classic:fixture": { bmp: FOUNDRY_BMP } }, SHEET), null);
  assert.equal(await classicSheetOf({ "classic:fixture": { bmp: SHEET } }, SHEET), "classic:fixture");
  assert.equal(await classicSheetOf({ "classic:fixture": sheet }, null), null, "a map with no tileset of its own");
  assert.equal(await classicSheetOf({ foundry: { bmp: FOUNDRY_BMP } }, SHEET), null);
});