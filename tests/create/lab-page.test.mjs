import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  packIdFor, creditNote, shipVisual, labPack, rebaseSheet, frameOf, rollFrame, keep, today,
  GRAPHIC_KINDS, makeGraphic, graphicCredit, graphicFile, graphicWhere, cellOf, frameAt, rowLabel, keepGraphic, baseSheetUrl, fromAddress,
  addLabel, addedWords, notAdded,
} from "../../static/create/lab/page.js";
import { KINDS, MODES, howsOf, gridOf } from "../../static/create/lab/modes.js";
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
  const one = labPack({ name: "One Ship", author: "pilot", description: "A test ship.", ships: [{ slot: 4, id: 3, png: pngOf(sheet(ship(5))) }] });
  const r1 = await buildPack(one);
  assert.ok(r1.ok, JSON.stringify(r1.problems));
  assert.equal(r1.name, "ships.one-ship-1.0.0.zip");
  assert.match(r1.manifest, /\[\[ship_sheet\]\]\nid = 3\nasset = "assets\/ship-3\.png"\nskin_ships = \[4\]\n/, "a skin for the ship it was made for");
  assert.match(r1.manifest, /authors = \["pilot"\]/);

  const set = shipSet(77).map((s) => ({ slot: s.slot, id: s.slot + 1, png: pngOf(sheet(s.picture)) }));
  const r8 = await buildPack(labPack({ name: "Eight", description: "Eight test ships.", ships: set }));
  assert.ok(r8.ok, JSON.stringify(r8.problems));
  assert.equal((r8.manifest.match(/\[\[ship_sheet\]\]/g) || []).length, 8);
  for (let slot = 0; slot < 8; slot++) assert.match(r8.manifest, new RegExp(`id = ${slot + 1}\nasset = "assets/ship-${slot + 1}\\.png"\nskin_ships = \\[${slot}\\]\n`));
  assert.match(r8.manifest, /authors = \[\]/);

  const bad = await buildPack(labPack({ name: "", description: "x", ships: [{ slot: 0, id: 1, png: pngOf(sheet(ship(1))) }] }));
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

test("Add to armory sends the sheet as a graphic for that game ship", async () => {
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

test("the Armory button and messages say Add to armory, as the maintainer asked", () => {
  assert.equal(addLabel("ship"), "Add to armory");
  assert.equal(addLabel("graphics"), "Add to armory");
  assert.equal(addLabel("set"), "Add all eight to armory");
  assert.equal(addedWords(1), "Added to your armory.");
  assert.equal(addedWords(8), "Added all 8 to your armory.");
  const html = readFileSync(new URL("../../templates/lab.html", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../static/create/lab/page.js", import.meta.url), "utf8");
  assert.match(html, /<button type="button" id="keep">Add to armory<\/button>/);
  assert.match(html, /<h2 class="kicker">Add to armory<\/h2>/);
  assert.match(html, /to add what you make to your armory\./);
  assert.doesNotMatch(html + page, /Keep in my Armory|Keep all eight|Kept in your Armory|Kept all/);
});

test("a refused sheet says why in the Armory page's words; a site that takes no files says to download the PNG", async () => {
  const refuse = (status, code, message = "") => armory(async () => ({ ok: false, status, headers: { get: () => null }, json: async () => ({ error: { code, message } }) }));
  const bytes = pngOf(sheet(ship(3)));
  const none = await keep(refuse(404, "not_found", "This site does not take uploads."), { png: bytes, name: "x", madeBy: "y", slot: 0 });
  assert.equal(none.ok, false);
  assert.equal(notAdded(none), "This site isn't taking files yet, so nothing was added. Download the PNG instead.");
  const full = await keep(refuse(409, "armory_full", "Your Armory is full."), { png: bytes, name: "x", madeBy: "y", slot: 0 });
  assert.match(notAdded(full), /full for files: it keeps 300 files/);
  const wrong = await keepGraphic(refuse(422, "wrong_kind", "That is a banner."), { png: bytes, name: "x", madeBy: "y", kind: "bombs" });
  assert.equal(notAdded(wrong), "The service refused the file: That is a banner.");
});

test("every element the page script looks up is in the page", () => {
  const page = readFileSync(new URL("../../static/create/lab/page.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../../templates/lab.html", import.meta.url), "utf8");
  const ids = new Set([...page.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
  assert.ok(ids.size > 20);
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `#${id} is missing from lab.html`);
  assert.match(html, /<div class="lab" id="lab">/, "page.js starts on #lab");
  // The modes come from modes.js: the page fills the list down the side.
  assert.match(html, /<nav class="lab-modes" id="lab-modes"/);
  assert.deepEqual(MODES.filter((m) => m.tag === "Free" && !m.href).map((m) => m.id), ["ship", "set", "graphics", "model"]);
  for (const id of ["ship", "set", "graphics"]) assert.match(page, new RegExp(`mode === "${id}"|mode !== "${id}"`), `page.js handles the ${id} mode`);
  assert.doesNotMatch(page, /fly\(craft|frameForHeading/, "Watch it fly replaced the old flight preview");
  assert.match(page, /startFly\(\$\("fly"\)/);
});

// The stock sheets the site service accepts a graphic as (site-service sheets.rs SHEETS), but for
// the ships and the trail: name -> [width, height].
const SERVICE_SHEETS = {
  bullets: [20, 50], bombs: [160, 208], mines: [160, 128], shrapnel: [80, 48], prizes: [160, 16],
  explode0: [112, 16], explode1: [288, 288], explode2: [320, 880], empburst: [400, 160], warp: [288, 144],
  exhaust: [304, 32], rocket: [312, 48], repel: [480, 192], shield: [160, 16], super: [160, 16],
  powerb: [160, 48], goal: [144, 32], flag: [160, 32], warppnt: [160, 16], wall: [160, 32],
  over1: [240, 32], over2: [320, 96], over3: [240, 32], over4: [480, 192], over5: [320, 480], gradient: [14, 8],
  engyfont: [160, 24], hlthbar: [232, 28], icons: [234, 144], icondoor: [132, 26], tallfont: [384, 192], colors: [128, 40],
};
/** A sheet of `kind`'s stock size with something in every pixel, as a user's own sheet would be. */
const stockSheet = (kind) => {
  const [w, h] = SERVICE_SHEETS[kind];
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([40 + ((i * 7) % 180), 30 + ((i * 13) % 200), 50 + ((i * 3) % 160), (i % 5) ? 255 : 0], i * 4);
  return { width: w, height: h, data };
};
/** A drawing to make a sheet from: a lit disc. */
const drawing = (() => {
  const n = 32, data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.hypot(x - 15.5, y - 15.5) < 13) data.set([200 - x * 3, 120 + y * 3, 90, 255], (y * n + x) * 4);
  return { width: n, height: n, data };
})();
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

test("every graphic is made each way it offers, at its stock size", () => {
  assert.deepEqual([...GRAPHIC_KINDS].sort(), Object.keys(SERVICE_SHEETS).sort());
  for (const kind of GRAPHIC_KINDS) {
    assert.deepEqual([gridOf(kind).width, gridOf(kind).height], SERVICE_SHEETS[kind], `${kind}'s grid`);
    for (const how of howsOf(kind)) {
      const r = makeGraphic({ kind, seed: 11, how, template: how === "recolor" ? stockSheet(kind) : null, picture: drawing });
      if (how === "prompt") { assert.match(r.problem, /needs the Ship Lab service/, kind); continue; }
      assert.ok(r.picture, `${kind} ${how}: ${r.problem}`);
      assert.deepEqual([r.picture.width, r.picture.height], SERVICE_SHEETS[kind], `${kind} ${how}`);
      assert.ok(opaque(r.picture) > 0, `${kind} ${how} draws something`);
    }
    if (howsOf(kind).includes("new")) {
      // A loaded sheet of the right size works as the template of a new look.
      const r = makeGraphic({ kind, seed: 12, how: "new", template: stockSheet(kind) });
      assert.ok(r.picture, `${kind} new with a sheet: ${r.problem}`);
    }
    // Recolouring keeps every shape exactly.
    const template = stockSheet(kind), re = makeGraphic({ kind, seed: 13, how: "recolor", template }).picture;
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
  assert.equal(makeGraphic({ kind: "icons", seed: 1, how: "new" }).problem, "Item icons can't be made that way here.");
  assert.equal(makeGraphic({ kind: "over4", seed: 1, how: "picture" }).problem, "Load a picture to make the space station from.");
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
  assert.equal(graphicCredit({ kind: "over2", seed: 6, how: "recolor", fromSheet: false, date: "2026-12-11", palette: "ice", turn: "toward" }),
    "Large asteroid recoloured with the Ship Lab (seed 6) from the Ship Lab's base set (CC0), turned toward and kept to the ice palette, on 2026-12-11.");
  assert.equal(graphicCredit({ kind: "wall", seed: 2, how: "picture", fromSheet: false, date: "2026-12-11", palette: "ember" }),
    "Bricks made with the Ship Lab from a picture the maker loaded (seed 2), kept to the ember palette, on 2026-12-11.");
  // Frames counted along the rows, of any size.
  const font = stockSheet("tallfont"), g = frameAt(font, 50, 8, 12, 48);
  assert.deepEqual([g.width, g.height], [8, 12]);
  assert.deepEqual([...g.data.subarray(0, 4)], [...font.data.subarray(((1 * 12) * 384 + 2 * 8) * 4, ((1 * 12) * 384 + 2 * 8) * 4 + 4)]);
  assert.equal(baseSheetUrl("bombs", { sheets: { bombs: { file: "bombs.png" } } }), "/static/create/lab/base/bombs.png");
  assert.equal(baseSheetUrl("icons", { sheets: { bombs: { file: "bombs.png" } } }), null);
  assert.equal(baseSheetUrl("bombs", null), null);
  assert.equal(graphicFile("warppnt"), "warppnt.png");
  assert.match(graphicWhere("bombs"), /ship sheets only/);
  assert.match(graphicWhere("bombs"), /rename it bombs\.bm2/);
});

test("Add to armory sends each kind as the stock sheet it stands in for, and the service's size check accepts it", async () => {
  for (const kind of GRAPHIC_KINDS) {
    const calls = [], pic = makeGraphic({ kind, seed: 21, template: stockSheet(kind) }).picture;
    const r = await keepGraphic(armory(serviceStub(calls)), { png: pngOf(pic), name: `Lab ${kind}`, madeBy: "Pilot One", kind });
    assert.ok(r.ok, `${kind}: ${r.error?.message}`);
    assert.deepEqual(Object.fromEntries(calls[0]), { kind: "graphic", name: `Lab ${kind}`, made_by: "Pilot One", sheet: kind });
  }
  // The stub does refuse a picture of another sheet's size.
  const r = await keepGraphic(armory(serviceStub([])), { png: pngOf(makeGraphic({ kind: "mines", seed: 1 }).picture), name: "x", madeBy: "y", kind: "bombs" });
  assert.equal(r.ok, false);
});

test("the address opens the Lab on a mode, or on Graphics at one sheet; anything else opens it as always", () => {
  assert.deepEqual(fromAddress("?mode=graphics&kind=bombs"), { mode: "graphics", group: "Weapons", kind: "bombs" });
  assert.deepEqual(fromAddress("mode=graphics&kind=icons"), { mode: "graphics", group: "HUD", kind: "icons" });
  assert.deepEqual(fromAddress("?mode=graphics"), { mode: "graphics" });
  assert.deepEqual(fromAddress("?mode=set"), { mode: "set" });
  assert.deepEqual(fromAddress("?mode=model"), { mode: "model" });
  assert.equal(fromAddress(""), null);
  assert.equal(fromAddress("?mode=graphics&kind=trail"), null, "a sheet the Lab doesn't make");
  assert.equal(fromAddress("?mode=graphics&kind=toString"), null, "only the Lab's own kinds");
  assert.equal(fromAddress("?mode=ship&kind=bombs"), null, "a kind is for Graphics");
  assert.equal(fromAddress("?mode=picture"), null, "a mode that is a link elsewhere");
  assert.equal(fromAddress("?mode=prompt"), null, "a mode still coming");
  assert.equal(fromAddress("?mode=nope"), null);
  for (const k of Object.keys(KINDS)) assert.equal(fromAddress(`?mode=graphics&kind=${k}`).group, KINDS[k].group, k);
});
