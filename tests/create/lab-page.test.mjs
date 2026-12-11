import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  packIdFor, creditNote, shipVisual, labPack, rebaseSheet, frameOf, rollFrame, frameForHeading, fly, keep, today,
  GRAPHIC_KINDS, makeGraphic, graphicCredit, graphicFile, graphicWhere, cellOf, rowLabel, keepGraphic,
} from "../../static/create/lab/page.js";
import { SHEETS, templateProblem } from "../../static/create/lab/graphics.js";
import { ship, shipSet, sheet } from "../../static/create/lab/procgen.js";
import { buildPack } from "../../static/create/core.js";
import { armory } from "../../static/armory-api.js";
import { png } from "./png.mjs";

const pngOf = (pic) => png(pic.width, pic.height, (x, y) => [...pic.data.subarray((y * pic.width + x) * 4, (y * pic.width + x) * 4 + 4)]);
const same = (a, b) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
const opaque = (pic) => pic.data.filter((_, i) => i % 4 === 3 && pic.data[i]).length;

test("a pack id comes from the pack's name and is always a valid one", () => {
  assert.equal(packIdFor("Scrapyard Fighters!"), "ships.scrapyard-fighters");
  assert.equal(packIdFor("  "), "ships.lab");
  assert.equal(packIdFor("Ünïcode ★ ships"), "ships.n-code-ships");
  const long = packIdFor("x".repeat(200) + " y");
  assert.ok(long.length <= 64 && /^[a-z0-9._-]{1,64}$/.test(long) && !long.endsWith("-"), long);
});

test("the credit note and the [ShipVisual] lines", () => {
  assert.equal(creditNote({ seeds: [42], palette: "teal", date: "2026-12-11" }),
    "Made with the Ship Lab's procedural generator (teal colours, seed 42) on 2026-12-11.");
  assert.match(creditNote({ seeds: [1, 2, 3, 4, 5, 6, 7, 8], palette: "rust", date: "2026-12-11" }), /seeds 1, 2, 3, 4, 5, 6, 7, 8/);
  assert.ok(creditNote({ seeds: Array(8).fill(2147483647), palette: "violet", date: "2026-12-11" }).length <= 280, "fits the description field");
  assert.equal(shipVisual("ships.lab", [{ slot: 1, id: 4 }]), "[ShipVisual]\nJavelinSheet = ships.lab:4");
  assert.equal(shipVisual("ships.set", [0, 7].map((slot) => ({ slot, id: slot + 1 }))), "[ShipVisual]\nWarbirdSheet = ships.set:1\nSharkSheet = ships.set:8");
  assert.match(today(new Date("2026-12-11T23:00:00Z")), /^2026-12-1[12]$/);
});

test("a single ship and a set of eight build into valid ship packs", async () => {
  const one = labPack({ name: "One Ship", author: "pilot", description: "A test ship.", ships: [{ id: 3, png: pngOf(sheet(ship(5))) }] });
  const r1 = await buildPack(one);
  assert.ok(r1.ok, JSON.stringify(r1.problems));
  assert.equal(r1.name, "ships.one-ship-1.0.0.zip");
  assert.match(r1.manifest, /\[\[ship_sheet\]\]\nid = 3\nasset = "assets\/ship-3\.png"/);
  assert.match(r1.manifest, /authors = \["pilot"\]/);

  const set = shipSet(77).map((s) => ({ id: s.slot + 1, png: pngOf(sheet(s.picture)) }));
  const r8 = await buildPack(labPack({ name: "Eight", description: "Eight test ships.", ships: set }));
  assert.ok(r8.ok, JSON.stringify(r8.problems));
  assert.equal((r8.manifest.match(/\[\[ship_sheet\]\]/g) || []).length, 8);
  assert.match(r8.manifest, /authors = \[\]/);

  const bad = await buildPack(labPack({ name: "", description: "x", ships: [{ id: 1, png: pngOf(sheet(ship(1))) }] }));
  assert.ok(!bad.ok && bad.problems.some((p) => p.where === "name"));
});

test("clicking frame n makes it frame 0 and keeps the clockwise order", () => {
  const s = sheet(ship(9));
  const r = rebaseSheet(s, 7);
  assert.ok(same(frameOf(r, 0), frameOf(s, 7)));
  assert.ok(same(frameOf(r, 33), frameOf(s, 0)));
  assert.ok(same(rebaseSheet(rebaseSheet(s, 7), 5), rebaseSheet(s, 12)));
  assert.ok(same(rebaseSheet(s, 0), s));
});

test("the roll squeezes the ship across and shades one wing, never to pure black", () => {
  const f = frameOf(sheet(ship(21)), 0);
  assert.ok(same(rollFrame(f, 0), f));
  const rolled = rollFrame(f, 70);
  assert.ok(opaque(rolled) < opaque(f) * 0.6, "a steep roll is much narrower");
  const cols = (pic) => new Set([...Array(pic.width * pic.height).keys()].filter((i) => pic.data[i * 4 + 3]).map((i) => i % pic.width));
  assert.ok(cols(rolled).size < cols(f).size);
  for (let i = 0; i < rolled.data.length; i += 4)
    if (rolled.data[i + 3]) assert.ok(rolled.data[i] || rolled.data[i + 1] || rolled.data[i + 2]);
});

test("the flight preview turns, thrusts and wraps round, drawing the frame for its heading", () => {
  assert.deepEqual([0, 4, 9, 90, 180, 355, 359, -9, 720].map(frameForHeading), [0, 0, 1, 10, 20, 39, 0, 39, 0]);
  const box = { width: 480, height: 270 };
  let s = { heading: 0, vx: 0, vy: 0, x: 240, y: 135 };
  s = fly(s, { right: true }, box);
  assert.equal(s.heading, 5);
  s = fly({ heading: 0, vx: 0, vy: 0, x: 240, y: 135 }, { up: true }, box);
  assert.ok(s.vy < 0 && Math.abs(s.vx) < 1e-9 && s.y < 135, "thrust at heading 0 goes up the screen");
  s = fly({ heading: 90, vx: 0, vy: 0, x: 240, y: 135 }, { up: true }, box);
  assert.ok(s.vx > 0, "heading 90 is to the right");
  s = fly({ heading: 0, vx: 0, vy: -3, x: 240, y: 1 }, {}, box);
  assert.ok(s.y > 260, "off the top comes back at the bottom");
  for (let i = 0; i < 200; i++) s = fly(s, { up: true }, box);
  assert.ok(Math.hypot(s.vx, s.vy) <= 4 + 1e-9, "speed is capped");
});

test("Keep in my Armory sends the sheet as a graphic for that game ship", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 201, json: async () => ({ id: "abcdefghijklmnop", kind: "graphic" }) };
  };
  const bytes = pngOf(sheet(ship(3)));
  const r = await keep(armory(fakeFetch), { png: bytes, name: "Lab Javelin", madeBy: "Pilot One", slot: 1 });
  assert.ok(r.ok);
  const u = new URL(calls[0].url, "https://hub.test");
  assert.equal(u.pathname, "/api/me/armory/files");
  assert.deepEqual(Object.fromEntries(u.searchParams), { kind: "graphic", name: "Lab Javelin", made_by: "Pilot One", sheet: "ship2" });
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, bytes);

  const refused = await keep(armory(async () => ({ ok: false, status: 409, json: async () => ({ error: { code: "armory_full", message: "Your Armory is full." } }) })),
    { png: bytes, name: "x", madeBy: "y", slot: 0 });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.message, "Your Armory is full.");
});

test("every element the page script looks up is in the page", () => {
  const page = readFileSync(new URL("../../static/create/lab/page.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../../templates/lab.html", import.meta.url), "utf8");
  const ids = new Set([...page.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
  assert.ok(ids.size > 20);
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `#${id} is missing from lab.html`);
  assert.match(html, /<div class="lab" id="lab">/, "page.js starts on #lab");
  for (const mode of ["ship", "set", "weapons"]) assert.match(html, new RegExp(`data-mode="${mode}"`));
});

// The stock sheets the site service accepts a graphic as (site-service sheets.rs SHEETS), for the
// weapon and item kinds: name -> [width, height].
const SERVICE_SHEETS = {
  bullets: [20, 50], bombs: [160, 208], mines: [160, 128], shrapnel: [80, 48], prizes: [160, 16],
  shield: [160, 16], super: [160, 16], powerb: [160, 48], flag: [160, 32], warppnt: [160, 16],
};
/** A stub of the site service's graphic check: the PNG's header size must be the named sheet's. */
function serviceStub(calls) {
  return async (url, init) => {
    const q = new URL(url, "https://hub.test").searchParams, body = init.body;
    calls.push(q);
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const png = body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47;
    const size = png ? [view.getUint32(16), view.getUint32(20)] : null;
    const want = SERVICE_SHEETS[q.get("sheet")];
    if (q.get("kind") !== "graphic" || !want || !size || size[0] !== want[0] || size[1] !== want[1])
      return { ok: false, status: 400, json: async () => ({ error: { code: "invalid_file", message: "Not the size of that sheet." } }) };
    return { ok: true, status: 201, json: async () => ({ id: "abcdefghijklmnop", kind: "graphic" }) };
  };
}

test("every weapon and item kind is made at its stock size, with no sheet and with one of the right size", () => {
  assert.deepEqual([...GRAPHIC_KINDS].sort(), Object.keys(SERVICE_SHEETS).sort());
  for (const kind of GRAPHIC_KINDS) {
    const plain = makeGraphic({ kind, seed: 11 });
    assert.ok(plain.picture, `${kind}: ${plain.problem}`);
    assert.deepEqual([plain.picture.width, plain.picture.height], SERVICE_SHEETS[kind], kind);
    assert.ok(opaque(plain.picture) > 0, `${kind} draws something`);

    const template = plain.picture;
    for (const how of ["new", "recolor"]) {
      const r = makeGraphic({ kind, seed: 12, how, template });
      assert.ok(r.picture, `${kind} ${how}: ${r.problem}`);
      assert.deepEqual([r.picture.width, r.picture.height], SERVICE_SHEETS[kind], `${kind} ${how}`);
    }
    // Recolouring keeps every shape exactly.
    const re = makeGraphic({ kind, seed: 13, how: "recolor", template }).picture;
    for (let i = 3; i < re.data.length; i += 4) assert.equal(!!re.data[i], !!template.data[i], `${kind} keeps its shapes`);
  }
  assert.ok(same(makeGraphic({ kind: "bombs", seed: 5 }).picture, makeGraphic({ kind: "bombs", seed: 5 }).picture), "a seed draws the same sheet");
});

test("a sheet of the wrong size, a missing one for Recolor and an unknown kind get a message", () => {
  const wrong = { width: 160, height: 128, data: new Uint8ClampedArray(160 * 128 * 4) };
  const r = makeGraphic({ kind: "bombs", seed: 1, template: wrong });
  assert.equal(r.picture, undefined);
  assert.equal(r.problem, templateProblem("bombs", wrong));
  assert.equal(r.problem, "Bombs is 160×208 pixels; this picture is 160×128.");
  assert.equal(makeGraphic({ kind: "bombs", seed: 1, how: "recolor", template: wrong }).problem, r.problem);
  assert.equal(makeGraphic({ kind: "mines", seed: 1, how: "recolor" }).problem, "Load your mines sheet to recolour it.");
  assert.equal(makeGraphic({ kind: "ships", seed: 1 }).problem, "There is no graphic called ships.");
});

test("the rows, the credit, the file name and where it goes", () => {
  const bombs = makeGraphic({ kind: "bombs", seed: 3 }).picture;
  const f = cellOf(bombs, 16, 2, 12);
  assert.equal(f.width, 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      for (let c = 0; c < 4; c++) assert.equal(f.data[(y * 16 + x) * 4 + c], bombs.data[((12 * 16 + y) * 160 + 2 * 16 + x) * 4 + c]);
  assert.deepEqual(SHEETS.bombs.rows.map(rowLabel).slice(3, 6), ["Regular L4", "EMP L1", "EMP L2"]);
  assert.equal(rowLabel(SHEETS.bombs.rows[12]), "Thor");
  assert.equal(rowLabel(SHEETS.flag.rows[1]), "Own");
  assert.equal(graphicCredit({ kind: "mines", seed: 9, how: "new", fromSheet: false, date: "2026-12-11" }),
    "Mines drawn with the Ship Lab's procedural generator (seed 9) on 2026-12-11.");
  assert.match(graphicCredit({ kind: "mines", seed: 9, how: "new", fromSheet: true, date: "2026-12-11" }), /row colours from a sheet the maker loaded/);
  assert.equal(graphicCredit({ kind: "powerb", seed: 4, how: "recolor", fromSheet: true, date: "2026-12-11" }),
    "Powerball recoloured with the Ship Lab (seed 4) from a sheet the maker loaded, on 2026-12-11.");
  assert.equal(graphicFile("warppnt"), "warppnt.png");
  assert.match(graphicWhere("bombs"), /ship sheets only/);
  assert.match(graphicWhere("bombs"), /rename it bombs\.bm2/);
});

test("Keep in my Armory sends each kind as the stock sheet it stands in for, and the service's size check accepts it", async () => {
  for (const kind of GRAPHIC_KINDS) {
    const calls = [], pic = makeGraphic({ kind, seed: 21 }).picture;
    const r = await keepGraphic(armory(serviceStub(calls)), { png: pngOf(pic), name: `Lab ${kind}`, madeBy: "Pilot One", kind });
    assert.ok(r.ok, `${kind}: ${r.error?.message}`);
    assert.deepEqual(Object.fromEntries(calls[0]), { kind: "graphic", name: `Lab ${kind}`, made_by: "Pilot One", sheet: kind });
  }
  // The stub does refuse a picture of another sheet's size.
  const r = await keepGraphic(armory(serviceStub([])), { png: pngOf(makeGraphic({ kind: "mines", seed: 1 }).picture), name: "x", madeBy: "y", kind: "bombs" });
  assert.equal(r.ok, false);
});
