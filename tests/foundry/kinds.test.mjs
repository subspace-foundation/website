// The Foundry's graphic kinds and cards (website#573), ported from the Dare zone's Foundry: its icon
// helper (static/sprites.js), the Category and Kind menus kept in the address, the card that names
// a graphic's sheet, the zoom view, and the note a kept file shows. Run: node --test 'tests/foundry/*.test.mjs'
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import { mount, SHEET_LABELS, sheetLabel, groupParam, valueOfGroup, filtersOf, searchOf, sheetOf, viewOf, groupPage, GRAPHIC_GROUPS, ALL_VIEW, pilotOf, hasCard, searchWords, searchProblem, sortOf, asciiLower } from "../../static/foundry.js";
import { foundry } from "../../static/armory-api.js";
import { SPRITES, layoutOf, framePlan, frameAt, fitFrame, keyBlack, showIcon, play, stop, iconOf, FRAME_MS } from "../../static/sprites.js";
import { SHEETS } from "../../static/sheet-preview.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };

/* ------------------------------------------------------------------ sprites.js */

test("each sheet plays as Dare's table says: a weapon's first row, a ship's 40 headings, bricks still", () => {
  assert.deepEqual(framePlan("bombs", 160, 208), { fw: 16, fh: 16, cols: 10, count: 10 }, "row: level 1 only, not EMP or bouncing");
  assert.deepEqual(framePlan("ship3", 360, 144), { fw: 36, fh: 36, cols: 10, count: 40 });
  assert.deepEqual(framePlan("explode1", 288, 288), { fw: 48, fh: 48, cols: 6, count: 36 });
  assert.deepEqual(framePlan("wall", 160, 32), { fw: 160, fh: 32, cols: 1, count: 1 }, "sheet: the whole picture, still");
  assert.deepEqual(framePlan("tallfont", 384, 192), { fw: 384, fh: 192, cols: 1, count: 1 }, "an unlisted sheet: whole and still");
  assert.deepEqual(layoutOf("ship8"), SPRITES.ship);
  assert.deepEqual(layoutOf("nothing"), [1, 1, "sheet"]);
  // frames read along the first row and wrap
  const p = framePlan("bombs", 160, 208);
  assert.deepEqual(frameAt(p, 3), { sx: 48, sy: 0 });
  assert.deepEqual(frameAt(p, 10), { sx: 0, sy: 0 });
  // every sheet the table lists divides its stock size into whole frames
  for (const s of SHEETS) {
    const plan = framePlan(s.name, s.width, s.height);
    assert.ok(Number.isInteger(plan.fw) && Number.isInteger(plan.fh), s.name);
  }
});

test("a frame is drawn as large as fits, by a whole number; a tiny one smaller", () => {
  assert.deepEqual(fitFrame(104, 104, 16, 16), { x: 4, y: 4, w: 96, h: 96 }, "6 times, centred");
  assert.deepEqual(fitFrame(104, 104, 5, 5), { x: 24, y: 24, w: 55, h: 55 }, "a bullet at 0.55 of what fits");
  assert.deepEqual(fitFrame(104, 104, 160, 32), { x: 0, y: 41, w: 104, h: 21 }, "bigger than the icon: shrunk, not by a whole number");
});

test("pure black is made see-through, nothing else", () => {
  const out = keyBlack(new Uint8ClampedArray([0, 0, 0, 255, 1, 0, 0, 255, 0, 0, 0, 0]));
  assert.deepEqual([...out], [0, 0, 0, 0, 1, 0, 0, 255, 0, 0, 0, 0]);
});

/** A canvas stand-in that records what is drawn. */
function fakeCanvas(w = 104, h = 104) {
  const draws = [];
  const target = new El("li", {});
  const c = {
    width: w, height: h, dataset: {}, attrs: {}, isConnected: true,
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    getContext: () => ({ clearRect() {}, drawImage: (...a) => draws.push(a) }),
  };
  return { c, draws, target };
}

test("an icon shows its first frame, plays on the card while hovered or focused, and stops at frame 0", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const { c, draws, target } = fakeCanvas();
    showIcon(c, { width: 160, height: 208 }, "bombs", { target });
    assert.equal(iconOf(c).frames, 10);
    assert.deepEqual(draws.at(-1).slice(1, 5), [0, 0, 16, 16], "first frame");
    await target.fire("pointerenter");
    mock.timers.tick(FRAME_MS * 3);
    assert.deepEqual(draws.at(-1).slice(1, 3), [48, 0], "the fourth frame, still on the first row");
    mock.timers.tick(FRAME_MS * 10);
    assert.equal(draws.at(-1)[2], 0, "never past the first row");
    await target.fire("pointerleave");
    assert.deepEqual(draws.at(-1).slice(1, 3), [0, 0], "back at the first frame");
    const n = draws.length;
    mock.timers.tick(FRAME_MS * 5);
    assert.equal(draws.length, n, "stopped");
    await target.fire("focusin");
    mock.timers.tick(FRAME_MS);
    assert.equal(draws.length, n + 1, "keyboard focus plays it too");
    stop(c);
  } finally {
    mock.timers.reset();
  }
});

test("reduced motion and one-frame sheets stay still", () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const a = fakeCanvas();
    showIcon(a.c, { width: 160, height: 208 }, "bombs", { target: a.target, still: true });
    play(a.c, true);
    mock.timers.tick(FRAME_MS * 5);
    assert.equal(a.draws.length, 1);
    const b = fakeCanvas();
    showIcon(b.c, { width: 160, height: 32 }, "wall", { target: b.target });
    play(b.c);
    mock.timers.tick(FRAME_MS * 5);
    assert.equal(b.draws.length, 1);
  } finally {
    mock.timers.reset();
  }
});

/* ------------------------------------------------------------------ labels and the address */

test("every stock sheet has Dare's name for it", () => {
  for (const s of SHEETS) assert.ok(SHEET_LABELS[s.name], s.name);
  assert.equal(sheetLabel("bombs"), "Bombs");
  assert.equal(sheetLabel("prizes"), "Greens");
  assert.equal(sheetLabel("ship1"), "Warbird");
  assert.equal(sheetLabel("newsheet"), "newsheet");
  assert.equal(sheetLabel(null), "Graphic");
});

test("the address keeps the Category (?group=) and the Kind (?kind=), and only sensible pairs", () => {
  for (const v of ["all", "mode", "map", "tileset", "banner", "namefx", "graphic", ...GRAPHIC_GROUPS.map((g) => `graphic:${g.id}`)]) {
    assert.equal(valueOfGroup(groupParam(v)), v, v);
  }
  assert.equal(groupParam("graphic:weapons"), "weapons");
  assert.equal(groupParam("graphic"), "graphics");
  assert.equal(valueOfGroup("nonsense"), "mode");
  assert.deepEqual(filtersOf("?group=weapons&kind=bombs"), { value: "graphic:weapons", sheet: "bombs", by: "", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?group=graphics&kind=warp"), { value: "graphic", sheet: "warp", by: "", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?group=ships&kind=bombs"), { value: "graphic:ships", sheet: "", by: "", search: "", sort: "new" }, "bombs aren't ships");
  assert.deepEqual(filtersOf("?group=map&kind=bombs"), { value: "map", sheet: "", by: "", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?kind=newsheet&group=graphics"), { value: "graphic", sheet: "", by: "", search: "", sort: "new" });
  assert.deepEqual(filtersOf(""), { value: "mode", sheet: "", by: "", search: "", sort: "new" });
  assert.equal(searchOf("graphic:weapons", "bombs"), "?group=weapons&kind=bombs");
  assert.equal(searchOf("mode", ""), "");
  assert.equal(searchOf("banner", ""), "?group=banner");
  assert.equal(sheetOf(viewOf("graphic:items"), "flag"), "flag");
});

test("a group's page with a sheet keeps only that sheet; with no group, any group's", async () => {
  const items = [{ fid: "a", sheet: "bombs" }, { fid: "b", sheet: "mines" }, { fid: "c", sheet: "warp" }, { fid: "d", sheet: "bombs" }];
  const list = async () => ({ ok: true, data: { items, next: null } });
  const weapons = GRAPHIC_GROUPS.find((g) => g.id === "weapons");
  assert.deepEqual((await groupPage(list, weapons, 1, 24, "bombs")).items.map((x) => x.fid), ["a", "d"]);
  assert.deepEqual((await groupPage(list, weapons, 1, 24)).items.map((x) => x.fid), ["a", "b", "d"]);
  assert.deepEqual((await groupPage(list, null, 1, 24, "warp")).items.map((x) => x.fid), ["c"]);
});

/* ------------------------------------------------------------------ the page */

const GFX = (fid, sheet, extra = {}) => ({ fid, kind: "graphic", name: `G ${fid}`, made_by: "Lyra", sheet, size: 10, shared_at: 1796000000, file: `${fid}.png`, ...extra });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** The page as templates/foundry.html has it, with canvases that record what is drawn. */
function page() {
  const draws = [];
  const doc = {
    createElement: (t) => {
      const e = new El(t, doc);
      if (t === "canvas") {
        e.getContext = () => ({
          imageSmoothingEnabled: true, clearRect() {}, putImageData() {},
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          drawImage: (...a) => draws.push({ canvas: e, a }),
        });
      }
      return e;
    },
  };
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) {
      if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v;
    }
    e.append(...kids);
    return e;
  };
  const zoom = mk("dialog", { id: "fd-zoom" }, [mk("h2", { id: "fd-zoom-title" }), mk("button", { id: "fd-zoom-close" }), mk("div", { id: "fd-zoom-art" })]);
  zoom.open = false;
  zoom.showModal = () => { zoom.open = true; };
  zoom.close = () => { zoom.open = false; };
  const root = mk("div", { data: { foundry: "" } }, [
    mk("p", { id: "foundry-state" }),
    mk("div", { id: "foundry-home", hidden: true }, [
      mk("p", { id: "fd-msg" }),
      mk("section", { id: "fd-one", hidden: true }, [mk("ul", { id: "fd-item" })]),
      mk("h2", { id: "fd-modes-h" }), mk("span", { id: "fd-page-words" }),
      mk("select", { id: "fd-kind" }, ["all", "mode", "map", "tileset", ...GRAPHIC_GROUPS.map((g) => `graphic:${g.id}`), "graphic", "banner", "namefx"].map((v) => Object.assign(new El("option", doc), { value: v }))),
      mk("div", { id: "fd-sheet-field", hidden: true }, [mk("select", { id: "fd-sheet" })]),
      mk("div", { id: "fd-feature-field" }),
      mk("select", { id: "fd-feature" }, [Object.assign(new El("option", doc), { value: "", _text: "Every game mode" })]),
      mk("div", { id: "fd-find", hidden: true }, [
        mk("form", { id: "fd-search" }, [mk("input", { id: "fd-q" }), mk("button", { type: "submit" })]),
        mk("select", { id: "fd-pilot" }, [Object.assign(new El("option", doc), { value: "", _text: "Everyone" })]),
        mk("select", { id: "fd-sort", value: "new" }),
      ]),
      mk("p", { id: "fd-byline", hidden: true }), mk("p", { id: "fd-empty", hidden: true }), mk("ul", { id: "fd-list" }),
      mk("button", { id: "fd-newer", hidden: true }), mk("button", { id: "fd-older", hidden: true }),
    ]),
    zoom,
  ]);
  const body = mk("body", {}, [root]);
  doc.body = body; // a page has a body: focus a browser drops lands there (website#590)
  doc.querySelector = (s) => body.querySelector(s);
  return { doc, root, draws, zoom };
}

/** Mounts the page on a stub service whose graphics are `items` (one page), at address `search`. */
async function open(items, { search = "", hash = "", next = null, listFails = null, signedIn = false, reduce = true, keep = 201, file = 200, decodePng: decode, pilots = null, pilotsFail = 0, pilotsSeq = [], hold = null } = {}) {
  const { doc, root, draws, zoom } = page();
  const calls = [];
  const fetch = async (path, init = {}) => {
    calls.push(init.method === "POST" ? `POST ${path}` : path);
    const answer = (status, data, bytes) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => (bytes || new Uint8Array(0)).buffer });
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return signedIn ? answer(200, { id: 1, names: [{ name: "Nova" }] }) : answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path === "/api/me/zones") return answer(200, { zones: [] });
    if (path === "/api/foundry/pilots" && pilots && pilotsSeq.length) { const st = pilotsSeq.shift(); return st === 200 ? answer(200, { pilots }) : answer(st, { error: { code: st === 404 ? "not_found" : "unavailable", message: "" } }); }
    if (path === "/api/foundry/pilots" && pilots) return pilotsFail-- > 0 ? answer(503, { error: { code: "unavailable", message: "" } }) : answer(200, { pilots });
    if (path === "/api/foundry" || path.startsWith("/api/foundry?")) {
      // graphics for ?kind=graphic, or for every kind (none given); ?made_by= keeps one pilot's
      const q = new URLSearchParams(path.split("?")[1] || "");
      const mine = (x) => !q.has("made_by") || x.made_by === q.get("made_by");
      // ?q=: each word starts a word of the name or the maker's; ?sort=kept: most kept (`kept`) first
      const starts = (w) => (x) => `${x.name} ${x.made_by}`.toLowerCase().split(/[^a-z0-9]+/).some((v) => v.startsWith(w.toLowerCase()));
      const found = (x) => (q.get("q") || "").split(" ").filter(Boolean).every((w) => starts(w)(x));
      if (hold) await hold(q);
      // listFails(q): that listing answers 503, a read that fails
      if (listFails && listFails(q)) return answer(503, { error: { code: "unavailable", message: "" } });
      let shown = q.get("kind") === "graphic" || !q.has("kind") ? items.filter(mine).filter(found) : [];
      if (q.get("sort") === "kept") shown = [...shown].sort((a, b) => (b.kept || 0) - (a.kept || 0));
      return answer(200, { items: shown, page: 1, next });
    }
    // #item= reads the one item
    const one = /^\/api\/foundry\/([^/]+)$/.exec(path);
    if (one) { const it = items.find((x) => x.fid === one[1]); return it ? answer(200, it) : answer(404, { error: { code: "not_found", message: "" } }); }
    if (/^\/api\/foundry\/[^/]+\/file$/.test(path)) return file === 200 ? answer(200, null, PNG) : answer(file, { error: { code: "not_found", message: "" } });
    const kept = /^\/api\/foundry\/([^/]+)\/keep$/.exec(path);
    if (kept && init.method === "POST") {
      // keep: 401 is an account that signed out after the page loaded
      if (!signedIn || keep === 401) return answer(401, { error: { code: "not_signed_in", message: "" } });
      if (keep === 201) return { ...answer(200, { id: `K-${kept[1]}`, kind: "graphic", kept_from: kept[1] }), status: 201 };
      return answer(keep, { error: { code: "armory_full", message: "" } });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  const replaced = [];
  const location = { pathname: "/foundry/", search, hash };
  const history = { replaceState: (_s, _t, url) => { replaced.push(url); const u = new URL(url, "https://x"); location.search = u.search; } };
  const decodePng = decode || (async () => ({ width: 160, height: 208, rgba: new Uint8ClampedArray(160 * 208 * 4) }));
  mount(doc, { fetch, location, history, window: {}, decodePng, reduce });
  await settle();
  const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
  const sheetOptions = () => root.querySelector("#fd-sheet").all().filter((o) => o.tagName === "OPTION").map((o) => o.value);
  return { root, calls, names, sheetOptions, replaced, location, draws, zoom };
}

test("Category, then Kind: Weapons offers each weapon by name, and Bombs shows only bombs", async () => {
  const p = await open([GFX("b1", "bombs"), GFX("m1", "mines"), GFX("w1", "warp"), GFX("b2", "bombs")]);
  const kind = p.root.querySelector("#fd-kind");
  const sheet = p.root.querySelector("#fd-sheet");
  assert.equal(p.root.querySelector("#fd-sheet-field").hidden, true, "no Kind for game modes");
  kind.value = "graphic:weapons";
  await kind.fire("change");
  await settle();
  assert.equal(p.root.querySelector("#fd-sheet-field").hidden, false);
  assert.deepEqual(p.sheetOptions(), ["", "bullets", "bombs", "mines", "shrapnel", "repel", "rocket"]);
  assert.equal(sheet.all().find((o) => o.value === "bombs")._text, "Bombs");
  assert.deepEqual(p.names(), ["G b1", "G m1", "G b2"]);
  sheet.value = "bombs";
  await sheet.fire("change");
  await settle();
  assert.deepEqual(p.names(), ["G b1", "G b2"]);
  assert.equal(p.root.querySelector("#fd-modes-h")._text, "Bombs");
  assert.equal(p.location.search, "?group=weapons&kind=bombs", "the address says what is shown");
  // a new Category starts with any of its kinds
  kind.value = "graphic:effects";
  await kind.fire("change");
  await settle();
  assert.equal(sheet.value, "");
  assert.deepEqual(p.names(), ["G w1"]);
  assert.equal(p.location.search, "?group=effects");
  kind.value = "map";
  await kind.fire("change");
  await settle();
  assert.equal(p.root.querySelector("#fd-sheet-field").hidden, true);
  assert.equal(p.location.search, "?group=map");
});

test("All graphics: the Kind menu lists every sheet in sections, and a sheet is found in any group", async () => {
  const p = await open([GFX("b1", "bombs"), GFX("w1", "warp")], { search: "?group=graphics" });
  const sheet = p.root.querySelector("#fd-sheet");
  const sections = sheet.children.filter((c) => c.tagName === "OPTGROUP").map((g) => g.getAttribute("label"));
  assert.deepEqual(sections, GRAPHIC_GROUPS.filter((g) => g.sheets.length).map((g) => g.many));
  assert.equal(p.sheetOptions().length, 1 + SHEETS.length, "Any graphic, then every stock sheet");
  sheet.value = "warp";
  await sheet.fire("change");
  await settle();
  assert.deepEqual(p.names(), ["G w1"]);
  assert.equal(p.location.search, "?group=graphics&kind=warp");
});

test("a linked address opens on its Category and Kind; a kind outside the category is dropped", async () => {
  const p = await open([GFX("b1", "bombs"), GFX("m1", "mines")], { search: "?group=weapons&kind=mines" });
  assert.equal(p.root.querySelector("#fd-kind").value, "graphic:weapons");
  assert.equal(p.root.querySelector("#fd-sheet").value, "mines");
  assert.deepEqual(p.names(), ["G m1"]);
  const q = await open([GFX("s1", "ship1"), GFX("b1", "bombs")], { search: "?group=ships&kind=bombs" });
  assert.equal(q.root.querySelector("#fd-sheet").value, "");
  assert.deepEqual(q.names(), ["G s1"]);
  assert.equal(q.location.search, "?group=ships", "the address is put right");
});

test("a graphic's card names its sheet and who made it, and draws its first frame", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons" });
  const card = p.root.querySelector("#fd-list").children[0];
  assert.match(card.querySelector(".fd-meta").textContent, /^Bombs · by Lyra · shared \d+ \w+ 2026$/);
  const by = card.querySelector(".fd-by");
  assert.equal(by.href, "/pilot/?name=Lyra", "who made it links to their profile (website#639)");
  assert.equal(by.children[0].tagName, "BDI");
  assert.equal(card.querySelector(".fd-kind")._text, "Bombs");
  const icon = card.querySelector(".fd-zoomer").children[0];
  assert.equal(icon.getAttribute("aria-label"), "Bombs: G b1");
  const drawn = p.draws.filter((d) => d.canvas === icon);
  assert.equal(drawn.length, 1);
  assert.deepEqual(drawn[0].a.slice(1, 5), [0, 0, 16, 16], "the first 16×16 frame");
});

test("the picture opens the zoom view of the whole sheet; Close shuts it", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons" });
  const card = p.root.querySelector("#fd-list").children[0];
  await card.querySelector(".fd-zoomer").click();
  assert.equal(p.zoom.open, true);
  assert.equal(p.root.querySelector("#fd-zoom-title")._text, "G b1 · Bombs");
  const big = p.root.querySelector("#fd-zoom-art").children[0];
  assert.equal(big.width, 160 * 2);
  assert.equal(big.height, 208 * 2, "the largest whole size within 640×480");
  assert.deepEqual(p.draws.at(-1).a.slice(1), [0, 0, 320, 416]);
  await p.root.querySelector("#fd-zoom-close").click();
  assert.equal(p.zoom.open, false);
});

test("a kept file says ✓ In your Armory in place of its keep button; others keep the button", async () => {
  const p = await open([GFX("k1", "bombs", { kept: "A1" }), GFX("n1", "bombs")], { search: "?group=weapons", signedIn: true });
  const [kept, other] = p.root.querySelector("#fd-list").children;
  const have = kept.querySelector(".fd-have");
  assert.equal(have._text, "✓ In your Armory");
  assert.equal(have.href, "/armory/");
  assert.ok(!kept.all().some((e) => e.tagName === "BUTTON" && e._text === "Add to my Armory"));
  assert.equal(kept.querySelector(".fd-badges"), null, "no badge besides it");
  assert.ok(other.all().some((e) => e.tagName === "BUTTON" && e._text === "Add to my Armory"));
  assert.equal(other.querySelector(".fd-have"), null);
});

/* ------------------------------------------------------------------ review fold-ins */

const button = (card, words) => card.all().find((e) => e.tagName === "BUTTON" && e._text === words) || null;

test("keep a graphic: the note takes the button's place, and the same card still plays its picture", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", signedIn: true, reduce: false });
    const card = p.root.querySelector("#fd-list").children[0];
    await button(card, "Add to my Armory").click();
    await settle();
    assert.ok(p.calls.includes("POST /api/foundry/b1/keep"));
    assert.equal(p.root.querySelector("#fd-list").children[0], card, "the same card");
    assert.equal(button(card, "Add to my Armory"), null);
    assert.equal(card.querySelector(".fd-have")._text, "✓ In your Armory");
    assert.equal(card.querySelector(".fd-have").doc.focused, card.querySelector(".fd-have"), "focus moves to the note, not lost with the button (website#574)");
    assert.ok(button(card, "Download"), "the other actions stay");
    assert.match(p.root.querySelector("#fd-msg").textContent, /Kept a copy of G b1/);
    const icon = card.querySelector(".fd-zoomer").children[0];
    const n = p.draws.filter((d) => d.canvas === icon).length;
    await card.fire("pointerenter");
    mock.timers.tick(70 * 3);
    const after = p.draws.filter((d) => d.canvas === icon);
    assert.equal(after.length, n + 3, "frames advance");
    assert.deepEqual(after.at(-1).a.slice(1, 3), [48, 0]);
    await card.fire("pointerleave");
  } finally {
    mock.timers.reset();
  }
});

test("keep refused: a full Armory says so and the button stays", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", signedIn: true, keep: 409 });
  const card = p.root.querySelector("#fd-list").children[0];
  await button(card, "Add to my Armory").click();
  await settle();
  assert.match(card.querySelector(".fd-note").textContent, /full/i);
  assert.ok(button(card, "Add to my Armory"));
  assert.equal(button(card, "Add to my Armory").disabled, false);
  assert.equal(card.querySelector(".fd-have"), null);
});

test("keep signed out: it asks you to sign in and keeps nothing", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons" });
  const card = p.root.querySelector("#fd-list").children[0];
  await button(card, "Add to my Armory").click();
  await settle();
  assert.match(card.querySelector(".fd-note").textContent, /needs an account/);
  assert.ok(!p.calls.some((c) => c.startsWith("POST")));
  assert.ok(button(card, "Add to my Armory"));
});

test("a graphic that can't be read or drawn says so, and its zoom is off", async () => {
  for (const opts of [{ file: 404 }, { decodePng: async () => { throw new Error("bad"); } }]) {
    const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", ...opts });
    const card = p.root.querySelector("#fd-list").children[0];
    const zoom = card.querySelector(".fd-zoomer");
    assert.equal(zoom.disabled, true, JSON.stringify(Object.keys(opts)));
    assert.equal(zoom.textContent, "Can't preview this file.");
    assert.equal(zoom.getAttribute("aria-label"), "Bombs: G b1 (couldn't be drawn)");
    await zoom.click();
    assert.equal(p.zoom.open, false);
  }
});

test("the picture's button says what the picture is", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons" });
  const zoom = p.root.querySelector("#fd-list").children[0].querySelector(".fd-zoomer");
  assert.equal(zoom.getAttribute("aria-label"), "Bombs: G b1. Show it bigger");
  assert.equal(zoom.children[0].getAttribute("aria-hidden"), "true");
});

test("the zoom closes on a click on its backdrop, not on its own padding", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons" });
  p.zoom.getBoundingClientRect = () => ({ left: 100, right: 700, top: 50, bottom: 550 });
  await p.root.querySelector("#fd-list").children[0].querySelector(".fd-zoomer").click();
  assert.equal(p.zoom.open, true);
  await p.zoom.fire("click", { target: p.zoom, clientX: 105, clientY: 60 });
  assert.equal(p.zoom.open, true, "padding: still open");
  await p.zoom.fire("click", { target: p.root.querySelector("#fd-zoom-art"), clientX: 10, clientY: 10 });
  assert.equal(p.zoom.open, true, "a click inside the art is not the backdrop");
  await p.zoom.fire("click", { target: p.zoom, clientX: 20, clientY: 300 });
  assert.equal(p.zoom.open, false, "backdrop: closed");
});

test("the address keeps its other parts when the filters change", async () => {
  assert.equal(searchOf("graphic:weapons", "mines", "?x=1&group=ships&kind=ship1"), "?x=1&group=weapons&kind=mines");
  assert.equal(searchOf("mode", "", "?x=1&group=ships"), "?x=1");
  const p = await open([GFX("m1", "mines")], { search: "?ref=news&group=weapons" });
  const sheet = p.root.querySelector("#fd-sheet");
  sheet.value = "mines";
  await sheet.fire("change");
  await settle();
  assert.equal(p.location.search, "?ref=news&group=weapons&kind=mines");
});

test("keep refused: focus goes back to the file card's keep button, even where a browser drops it while disabled (website#588)", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", signedIn: true, keep: 409 });
  const card = p.root.querySelector("#fd-list").children[0];
  const keep = button(card, "Add to my Armory");
  let off = false;
  Object.defineProperty(keep, "disabled", {
    get: () => off,
    set: (v) => { off = v; if (v && keep.doc.activeElement === keep) keep.doc.activeElement = null; },
  });
  keep.focus();
  await keep.click();
  await settle();
  assert.equal(button(card, "Add to my Armory"), keep);
  assert.equal(p.root.doc.activeElement, keep);
});

/** Makes `keep`, as it is disabled for the keep, lose focus to `to`: the page's body, where a
    browser drops it, or another button, as a player who moves focus while the keep is pending. */
const losesFocus = (keep, to) => {
  let off = false;
  Object.defineProperty(keep, "disabled", {
    get: () => off,
    set: (v) => { off = v; if (v && keep.doc.activeElement === keep) to.focus ? to.focus() : (keep.doc.activeElement = to); },
  });
};

test("a file card keep that finds the account signed out asks to sign in and gives focus back to its keep button (website#590)", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", signedIn: true, keep: 401 });
  const card = p.root.querySelector("#fd-list").children[0];
  const keep = button(card, "Add to my Armory");
  losesFocus(keep, p.root.doc.body);
  keep.focus();
  await keep.click();
  await settle();
  assert.match(card.querySelector(".fd-note").textContent, /needs an account/);
  assert.equal(button(card, "Add to my Armory"), keep);
  assert.equal(keep.disabled, false);
  assert.equal(p.root.doc.activeElement, keep);
});

test("a file card's successful keep moves focus to its note only from where the keep left it (website#590)", async () => {
  for (const how of ["moved", "dropped to the page"]) {
    const p = await open([GFX("b1", "bombs")], { search: "?group=weapons", signedIn: true });
    const card = p.root.querySelector("#fd-list").children[0];
    const keep = button(card, "Add to my Armory");
    const download = button(card, "Download");
    losesFocus(keep, how === "moved" ? download : p.root.doc.body);
    keep.focus();
    await keep.click();
    await settle();
    assert.equal(button(card, "Add to my Armory"), null, `${how}: kept`);
    const want = how === "moved" ? download : card.querySelector(".fd-have");
    assert.equal(p.root.doc.activeElement, want, how);
  }
});

/* ---------------------------------------------------------------- one pilot's work (?by=, website#641) */

test("the address's ?by= names a pilot, as the service takes one; with it, Everything is the view it needn't name", () => {
  assert.equal(pilotOf(" Lyra "), "Lyra");
  assert.equal(pilotOf("Ace Pilot"), "Ace Pilot");
  for (const bad of ["", "Ly", "x".repeat(20), "Ly\nra", null, undefined]) assert.equal(pilotOf(bad), "", String(bad));
  assert.equal(pilotOf("x".repeat(19)), "x".repeat(19));
  assert.deepEqual(filtersOf("?by=Lyra"), { value: ALL_VIEW, sheet: "", by: "Lyra", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?by=Lyra&group=map"), { value: "map", sheet: "", by: "Lyra", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?by=Lyra&group=mode"), { value: "mode", sheet: "", by: "Lyra", search: "", sort: "new" });
  assert.deepEqual(filtersOf("?by=L"), { value: "mode", sheet: "", by: "", search: "", sort: "new" }, "not a pilot name: everyone's game modes");
  assert.deepEqual(filtersOf("?group=all"), { value: ALL_VIEW, sheet: "", by: "", search: "", sort: "new" });
  assert.equal(searchOf(ALL_VIEW, "", "", "Lyra"), "?by=Lyra");
  assert.equal(searchOf("mode", "", "", "Lyra"), "?by=Lyra&group=mode");
  assert.equal(searchOf("graphic:weapons", "bombs", "?by=Old&x=1", "Ace Pilot"), "?x=1&by=Ace+Pilot&group=weapons&kind=bombs");
  assert.equal(searchOf(ALL_VIEW, "", "?by=Lyra"), "?group=all", "everyone's again: the pilot leaves the address");
  assert.equal(searchOf("mode", "", "?by=Lyra"), "");
});

test("?by= shows everything that pilot shared, says whose it is, and keeps it in the address", async () => {
  const p = await open([GFX("b1", "bombs"), GFX("v1", "ship1", { made_by: "Vega" })], { search: "?by=Lyra" });
  assert.ok(p.calls.includes("/api/foundry?made_by=Lyra"), "every kind, only Lyra's");
  assert.deepEqual(p.names(), ["G b1"]);
  assert.equal(p.root.querySelector("#fd-kind").value, ALL_VIEW);
  assert.equal(p.root.querySelector("#fd-modes-h")._text, "Everything");
  assert.equal(p.root.querySelector("#fd-feature-field").hidden, true, "the bundle filter is for game modes");
  const line = p.root.querySelector("#fd-byline");
  assert.equal(line.hidden, false);
  assert.equal(line.textContent, "Only what Lyra shared.Show everyone's");
  const who = line.querySelector(".fd-by");
  assert.equal(who.href, "/pilot/?name=Lyra");
  assert.equal(who.children[0].tagName, "BDI");
  assert.equal(p.location.search, "?by=Lyra", "nothing to put right");
  // another Category keeps the pilot, in the address too, so a reload shows the same
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "graphic:weapons";
  await kind.fire("change");
  await settle();
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&made_by=Lyra"));
  assert.equal(p.location.search, "?by=Lyra&group=weapons");
  const again = await open([GFX("b1", "bombs"), GFX("b2", "bombs", { made_by: "Vega" })], { search: p.location.search });
  assert.equal(again.root.querySelector("#fd-kind").value, "graphic:weapons");
  assert.deepEqual(again.names(), ["G b1"], "after a reload, still only Lyra's");
  assert.equal(again.root.querySelector("#fd-byline").hidden, false);
});

test("Show everyone's drops the pilot, from the list and the address", async () => {
  const p = await open([GFX("b1", "bombs"), GFX("v1", "ship1", { made_by: "Vega" })], { search: "?by=Lyra&group=graphics" });
  assert.deepEqual(p.names(), ["G b1"]);
  await p.root.querySelector("#fd-byline").button("Show everyone's").click();
  await settle();
  assert.ok(p.calls.includes("/api/foundry?kind=graphic"));
  assert.deepEqual(p.names(), ["G b1", "G v1"]);
  assert.equal(p.root.querySelector("#fd-byline").hidden, true);
  assert.equal(p.location.search, "?group=graphics");
  assert.equal(p.root.doc.activeElement, p.root.querySelector("#fd-kind"), "focus goes to the Category menu, not the page's body");
});

test("a pilot with nothing here says so; name effects aren't pilots' work, so no pilot line there", async () => {
  const p = await open([GFX("v1", "ship1", { made_by: "Vega" })], { search: "?by=Lyra&group=graphics" });
  assert.equal(p.root.querySelector("#fd-empty")._text, "No graphics shared by Lyra yet.");
  const fx = await open([], { search: "?by=Lyra&group=namefx" });
  assert.equal(fx.root.querySelector("#fd-byline").hidden, true);
  assert.equal(fx.location.search, "?by=Lyra&group=namefx", "the pilot stays for the next Category");
});

test("the listing's query is kept on a browser without URLSearchParams' size (Safari before 17)", async () => {
  const proto = URLSearchParams.prototype;
  const had = Object.getOwnPropertyDescriptor(proto, "size");
  Object.defineProperty(proto, "size", { configurable: true, get: () => undefined });
  try {
    const paths = [];
    const client = foundry(async (path) => { paths.push(path); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ items: [], page: 1, next: null }) }; });
    await client.list({ kind: "map", page: 2, madeBy: "Lyra" });
    await client.list({ kind: "", madeBy: "Lyra" });
    await client.list({ kind: "" });
    assert.deepEqual(paths, ["/api/foundry?kind=map&made_by=Lyra&page=2", "/api/foundry?made_by=Lyra", "/api/foundry"]);
  } finally {
    if (had) Object.defineProperty(proto, "size", had); else delete proto.size;
  }
});

test("Everything leaves out kinds the Foundry has no card for (map objects, level files)", async () => {
  const p = await open([GFX("b1", "bombs"), { ...GFX("o1", ""), kind: "mapobject", name: "Rock" }, { ...GFX("l1", ""), kind: "lvz", name: "Lights" }], { search: "?by=Lyra" });
  assert.deepEqual(p.names(), ["G b1"]);
  assert.equal(p.root.querySelector("#fd-list").button("Add to my game modes"), null, "nothing drawn as a game mode");
  assert.ok(hasCard({ kind: "mode" }) && hasCard({ kind: "map" }) && hasCard({}));
  assert.ok(!hasCard({ kind: "mapobject" }) && !hasCard({ kind: "lvz" }));
});

test("a page of Everything made only of kinds the Foundry has no card for says Older reads on, not that nothing is shared", async () => {
  const objects = [{ ...GFX("o1", ""), kind: "mapobject", name: "Rock" }, { ...GFX("l1", ""), kind: "lvz", name: "Lights" }];
  const p = await open(objects, { search: "?by=Lyra", next: 2 });
  assert.deepEqual(p.names(), []);
  assert.equal(p.root.querySelector("#fd-empty")._text, "Nothing to show on this page: Older reads on.");
  assert.equal(p.root.querySelector("#fd-older").hidden, false);
  const last = await open(objects, { search: "?by=Lyra" });
  assert.equal(last.root.querySelector("#fd-empty")._text, "Nothing shared by Lyra here yet.", "with no page after it");
});

test("#item= naming a map object or a level file says so, rather than drawing a game mode card", async () => {
  const p = await open([{ ...GFX("o1", ""), kind: "mapobject", name: "Rock" }], { hash: "#item=o1" });
  assert.equal(p.root.querySelector("#fd-one").hidden, true);
  assert.equal(p.root.querySelector("#fd-item").children.length, 0);
  assert.equal(p.root.querySelector("#fd-msg")._text, "Rock is a kind of file the Foundry has no card for yet.");
  const g = await open([GFX("b1", "bombs")], { hash: "#item=b1" });
  assert.equal(g.root.querySelector("#fd-one").hidden, false, "a graphic still opens");
});

test("Show everyone's that fails to read keeps focus on the line's new button, to try again", async () => {
  const p = await open([GFX("b1", "bombs")], { search: "?by=Lyra&group=graphics", listFails: (q) => !q.has("made_by") });
  await p.root.querySelector("#fd-byline").button("Show everyone's").click();
  await settle();
  const line = p.root.querySelector("#fd-byline");
  assert.equal(line.hidden, false, "still Lyra's");
  assert.equal(p.root.doc.activeElement, line.button("Show everyone's"));
  assert.equal(p.location.search, "?by=Lyra&group=graphics");
});

test("Show everyone's leaves focus where a pilot moved it during the read (website#590)", async () => {
  for (const listFails of [null, (q) => !q.has("made_by")]) {
    const p = await open([GFX("b1", "bombs")], { search: "?by=Lyra&group=graphics", listFails });
    const elsewhere = p.root.querySelector("#fd-sheet");
    const clicked = p.root.querySelector("#fd-byline").button("Show everyone's").click();
    elsewhere.focus(); // the pilot moves on while the list is read
    await clicked;
    await settle();
    assert.equal(p.root.doc.activeElement, elsewhere, listFails ? "after a failed read" : "after a read");
  }
});

/* ------------------------------------------------------- search, sort and the Pilot menu (website#334) */

test("a search is read as the service reads it: words at anything but a letter, digit or mark, each once", () => {
  assert.deepEqual(searchWords("  Ice-cold  duel "), ["Ice", "cold", "duel"]);
  assert.deepEqual(searchWords("duel DUEL Duel"), ["duel"], "once, ASCII case aside");
  assert.deepEqual(searchWords("Ame\u0301lie 100%_x"), ["Ame\u0301lie", "100", "x"], "an accent stays; % and _ part words");
  assert.deepEqual(searchWords(""), []);
  assert.deepEqual(searchWords("Éclair éclair ÉCLAIR"), ["Éclair", "éclair"], "as the service: É and é differ, only A to Z's case is aside");
  assert.equal(asciiLower("ÉcLair"), "Éclair");
  assert.equal(searchProblem("a b c d e f g h"), "");
  assert.equal(searchProblem("a b c d e f g h i"), "Search for 8 words at most.");
  assert.equal(searchProblem("a a a a a a a a a"), "", "the same word nine times is one word");
  assert.equal(searchProblem("x".repeat(32)), "");
  assert.equal(searchProblem("x".repeat(33)), "A word searched for can be 32 letters at most.");
  assert.equal(searchProblem("-".repeat(200)), "");
  assert.equal(searchProblem("-".repeat(201)), "A search can be 200 characters at most.");
  assert.equal(sortOf("kept"), "kept");
  assert.equal(sortOf("KEPT"), "new");
  assert.equal(sortOf(undefined), "new");
});

test("the address keeps the search (?q=) and the order (?sort=), leaving out newest first and a search the service won't take", () => {
  assert.deepEqual(filtersOf("?q=ice+duel&sort=kept"), { value: "mode", sheet: "", by: "", search: "ice duel", sort: "kept" });
  assert.deepEqual(filtersOf("?q=%20duel%20&sort=old"), { value: "mode", sheet: "", by: "", search: "duel", sort: "new" });
  assert.deepEqual(filtersOf(`?q=${"x".repeat(33)}`), { value: "mode", sheet: "", by: "", search: "", sort: "new" });
  assert.equal(searchOf("mode", "", "", "", "ice duel", "kept"), "?q=ice+duel&sort=kept");
  assert.equal(searchOf("mode", "", "?q=old&sort=kept&x=1", "", "", "new"), "?x=1", "no search, newest first: neither named");
  assert.equal(searchOf("map", "", "", "Lyra", "duel"), "?by=Lyra&group=map&q=duel");
});

test("the list client sends ?q= and ?sort= (not ?sort=new), and reads the pilots list", async () => {
  const paths = [];
  const client = foundry(async (path) => { paths.push(path); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ items: [], pilots: [] }) }; });
  await client.list({ kind: "map", search: "ice duel", sort: "kept" });
  await client.list({ kind: "", search: "", sort: "new" });
  await client.pilots();
  assert.deepEqual(paths, ["/api/foundry?kind=map&q=ice+duel&sort=kept", "/api/foundry", "/api/foundry/pilots"]);
});

const PILOTS = [{ name: "Lyra", count: 2 }, { name: "Vega", count: 1 }];
const SHARED = () => [GFX("b1", "bombs", { name: "Ice duel", kept: 1 }), GFX("b2", "bombs", { name: "Fire", kept: 5 }), GFX("v1", "ship1", { name: "Ice ship", made_by: "Vega" })];
const options = (sel) => sel.all().filter((o) => o.tagName === "OPTION").map((o) => [o.value, o.textContent]);

test("an older service has no pilots list: no search, sort or Pilot menu, and the address's ?q= and ?sort= aren't read", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice&sort=kept" });
  assert.equal(p.root.querySelector("#fd-find").hidden, true);
  assert.ok(p.calls.includes("/api/foundry?kind=graphic"), "the listing asked for neither");
  assert.ok(!p.calls.some((c) => c.includes("q=") || c.includes("sort=")));
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics", "nor does the address say so");
});

test("the Pilot menu lists everyone who shared, with how many, after Everyone", async () => {
  const p = await open(SHARED(), { search: "?group=graphics", pilots: [...PILOTS, { name: "x", count: 1 }, { name: 7 }] });
  assert.equal(p.root.querySelector("#fd-find").hidden, false);
  assert.deepEqual(options(p.root.querySelector("#fd-pilot")), [["", "Everyone"], ["Lyra", "Lyra (2)"], ["Vega", "Vega (1)"]], "not a pilot name: left out");
  assert.equal(p.root.querySelector("#fd-pilot").value, "");
});

test("a search reads only what matches, says so when nothing does, and is kept in the address", async () => {
  const p = await open(SHARED(), { search: "?group=graphics", pilots: PILOTS });
  const box = p.root.querySelector("#fd-q");
  box.value = "  ice ";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice"));
  assert.deepEqual(p.names(), ["Ice duel", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics&q=ice");
  box.value = "nothing here";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.deepEqual(p.names(), []);
  assert.equal(p.root.querySelector("#fd-empty")._text, "Nothing shared matches “nothing here”. Try fewer words, or the start of a word.");
  assert.equal(p.root.querySelector("#fd-empty").hidden, false);
  // an empty search lists everything again, and leaves the address
  box.value = "";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics");
});

test("a search the service wouldn't take is said, and nothing is read", async () => {
  const p = await open(SHARED(), { search: "?group=graphics", pilots: PILOTS });
  const before = p.calls.length;
  p.root.querySelector("#fd-q").value = "a b c d e f g h i";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.equal(p.calls.length, before);
  assert.equal(p.root.querySelector("#fd-msg")._text, "Search for 8 words at most.");
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
});

test("Most kept asks the service for ?sort=kept, with the search, and the address keeps both", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS });
  const sort = p.root.querySelector("#fd-sort");
  sort.value = "kept";
  await sort.fire("change");
  await settle();
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice&sort=kept"));
  assert.equal(p.location.search, "?group=graphics&q=ice&sort=kept");
  sort.value = "new";
  await sort.fire("change");
  await settle();
  assert.equal(p.location.search, "?group=graphics&q=ice");
});

test("a linked address opens with its search in the box and its order picked", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice&sort=kept", pilots: PILOTS });
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice&sort=kept"));
  assert.equal(p.root.querySelector("#fd-q").value, "ice");
  assert.equal(p.root.querySelector("#fd-sort").value, "kept");
  assert.deepEqual(p.names(), ["Ice duel", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics&q=ice&sort=kept", "nothing to put right");
});

test("a pilot picked from the menu shows all their work, as ?by= does; Everyone goes back to the Category the pick left", async () => {
  const p = await open(SHARED(), { search: "?group=graphics", pilots: PILOTS });
  const pilot = p.root.querySelector("#fd-pilot");
  pilot.value = "Vega";
  await pilot.fire("change");
  await settle();
  assert.ok(p.calls.includes("/api/foundry?made_by=Vega"), "every kind, only Vega's");
  assert.equal(p.root.querySelector("#fd-kind").value, ALL_VIEW);
  assert.equal(p.location.search, "?by=Vega");
  assert.equal(p.root.querySelector("#fd-byline").hidden, false);
  assert.deepEqual(p.names(), ["Ice ship"]);
  // another pilot: still Everything, and Everyone still goes back to All graphics
  pilot.value = "Lyra";
  await pilot.fire("change");
  await settle();
  assert.equal(p.location.search, "?by=Lyra");
  pilot.value = "";
  await pilot.fire("change");
  await settle();
  assert.equal(p.root.querySelector("#fd-byline").hidden, true);
  assert.equal(p.root.querySelector("#fd-kind").value, "graphic");
  assert.equal(p.location.search, "?group=graphics");
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
});

test("Everyone keeps Everything picked itself, and a Category picked after a pilot", async () => {
  const p = await open(SHARED(), { search: "?group=all", pilots: PILOTS });
  const pilot = p.root.querySelector("#fd-pilot");
  pilot.value = "Vega";
  await pilot.fire("change");
  await settle();
  pilot.value = "";
  await pilot.fire("change");
  await settle();
  assert.equal(p.root.querySelector("#fd-kind").value, ALL_VIEW);
  assert.equal(p.location.search, "?group=all");
  // a pick, then Maps: Everyone stays on Maps
  const q = await open(SHARED(), { pilots: PILOTS });
  const qp = q.root.querySelector("#fd-pilot");
  qp.value = "Vega";
  await qp.fire("change");
  await settle();
  const kind = q.root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle();
  qp.value = "";
  await qp.fire("change");
  await settle();
  assert.equal(kind.value, "map");
  assert.equal(q.location.search, "?group=map");
});

test("a pilot the menu doesn't list (named in the address) is still picked in it", async () => {
  const p = await open(SHARED(), { search: "?by=Orion", pilots: PILOTS });
  const pilot = p.root.querySelector("#fd-pilot");
  assert.equal(pilot.value, "Orion");
  assert.deepEqual(options(pilot).at(-1), ["Orion", "Orion"]);
  // Everyone: Orion isn't shown, so the menu doesn't keep him
  pilot.value = "";
  await pilot.fire("change");
  await settle();
  assert.deepEqual(options(pilot), [["", "Everyone"], ["Lyra", "Lyra (2)"], ["Vega", "Vega (1)"]]);
  // and a listed one in other letters is that one, not another
  const q = await open(SHARED(), { search: "?by=lyra", pilots: PILOTS });
  assert.equal(q.root.querySelector("#fd-pilot").value, "Lyra");
  assert.equal(options(q.root.querySelector("#fd-pilot")).length, 3);
});

test("a group's pages are searched and sorted too, and name effects have no search", async () => {
  const p = await open(SHARED(), { search: "?group=weapons&q=ice&sort=kept", pilots: PILOTS });
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice&sort=kept"));
  assert.deepEqual(p.names(), ["Ice duel"]);
  const fx = await open([], { search: "?group=namefx", pilots: PILOTS });
  assert.equal(fx.root.querySelector("#fd-find").hidden, true);
});

test("a search read that fails keeps the search shown before it, in the box and the address", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS, listFails: (q) => q.get("q") === "fire" || q.get("sort") === "kept" });
  const box = p.root.querySelector("#fd-q");
  box.focus(); // Enter in the box: it keeps focus
  box.value = "fire";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.deepEqual(p.names(), ["Ice duel", "Ice ship"]);
  assert.equal(p.root.doc.activeElement, box);
  assert.equal(box.value, "ice", "the search shown, put back though the box has focus");
  // an order change that fails leaves words typed and not searched for
  box.value = "half typed";
  const sort = p.root.querySelector("#fd-sort");
  sort.value = "kept";
  await sort.fire("change");
  await settle();
  assert.equal(sort.value, "new", "the order shown, put back");
  assert.equal(box.value, "half typed");
  assert.equal(p.location.search, "?group=graphics&q=ice");
});

test("words typed and not searched for stay through an order, Category or pilot change", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS });
  const box = p.root.querySelector("#fd-q");
  box.value = "half typed";
  const sort = p.root.querySelector("#fd-sort");
  sort.value = "kept";
  await sort.fire("change");
  await settle();
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice&sort=kept"), "the search shown goes on");
  assert.equal(box.value, "half typed");
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "graphic:weapons";
  await kind.fire("change");
  await settle();
  const pilot = p.root.querySelector("#fd-pilot");
  pilot.value = "Lyra";
  await pilot.fire("change");
  await settle();
  assert.equal(box.value, "half typed");
  assert.equal(p.location.search, "?by=Lyra&q=ice&sort=kept");
});

test("the box emptied (its clear button) lists everything again", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS });
  const box = p.root.querySelector("#fd-q");
  await box.type_("");
  await settle();
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics");
  // typing, or emptying a box with no search shown, reads nothing
  const before = p.calls.length;
  await box.type_("ic");
  await box.type_("");
  await settle();
  assert.equal(p.calls.length, before);
});

test("a pilots list that can't be read (not a 404) keeps the row and the address's search, says so, and is read again with the next search", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice&sort=kept", pilots: PILOTS, pilotsFail: 2 });
  assert.equal(p.root.querySelector("#fd-find").hidden, false);
  assert.ok(p.calls.includes("/api/foundry?kind=graphic&q=ice&sort=kept"));
  assert.equal(p.location.search, "?group=graphics&q=ice&sort=kept");
  assert.match(p.root.querySelector("#fd-msg")._text, /^The Pilot menu couldn't be filled\. .* It is tried again with your next search or pick\.$/);
  assert.deepEqual(options(p.root.querySelector("#fd-pilot")), [["", "Everyone"]]);
  // the next order change reads it again; it fails again, and says so
  const sort = p.root.querySelector("#fd-sort");
  sort.value = "new";
  await sort.fire("change");
  await settle();
  assert.equal(p.calls.filter((c) => c === "/api/foundry/pilots").length, 2);
  assert.match(p.root.querySelector("#fd-msg")._text, /^The Pilot menu couldn't be filled/);
  // the next search: read, and the menu filled
  p.root.querySelector("#fd-q").value = "fire";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.equal(p.calls.filter((c) => c === "/api/foundry/pilots").length, 3);
  assert.deepEqual(options(p.root.querySelector("#fd-pilot")), [["", "Everyone"], ["Lyra", "Lyra (2)"], ["Vega", "Vega (1)"]]);
  assert.deepEqual(p.names(), ["Fire"]);
  // read once, it isn't read again
  sort.value = "kept";
  await sort.fire("change");
  await settle();
  assert.equal(p.calls.filter((c) => c === "/api/foundry/pilots").length, 3);
});

test("a Category changed while a search is read builds on that search: both are shown, in the list and the address", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const p = await open(SHARED(), { search: "?group=graphics", pilots: PILOTS, hold: (q) => (q.get("q") === "ice" ? held : null) });
  p.root.querySelector("#fd-q").value = "ice";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "graphic:weapons";
  await kind.fire("change");
  await settle();
  release();
  await settle();
  assert.ok(p.calls.filter((c) => c === "/api/foundry?kind=graphic&q=ice").length >= 2, "the Category's read has the search too");
  assert.deepEqual(p.names(), ["Ice duel"], "weapons that match ice");
  assert.equal(kind.value, "graphic:weapons");
  assert.equal(p.root.querySelector("#fd-q").value, "ice");
  assert.equal(p.location.search, "?group=weapons&q=ice");
});

/* ----------------------------------------------- the search row's edge cases (website#665) */

const pilotReads = (p) => p.calls.filter((c) => c === "/api/foundry/pilots").length;
const WORDS = /^The Pilot menu couldn't be filled\. .* It is tried again with your next search or pick\.$/;

test("a 404 from a pilots list read again (its first read failed otherwise): the row goes, and the search and order shown with it", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice&sort=kept", pilots: PILOTS, pilotsSeq: [503, 404] });
  assert.equal(p.root.querySelector("#fd-find").hidden, false, "shown after a failed first read");
  const box = p.root.querySelector("#fd-q");
  box.value = "fire";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  assert.equal(pilotReads(p), 2);
  assert.equal(p.root.querySelector("#fd-find").hidden, true);
  assert.equal(box.value, "");
  assert.equal(p.root.querySelector("#fd-msg")._text, "");
  assert.ok(p.calls.includes("/api/foundry?kind=graphic"), "read again without the search and order");
  assert.deepEqual(p.names(), ["Ice duel", "Fire", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics");
  // and it isn't read again
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle();
  assert.equal(pilotReads(p), 2);
  assert.equal(p.root.querySelector("#fd-find").hidden, true);
});

test("a retried pilots read's 404 with no search or order shown hides the row without another read", async () => {
  const p = await open(SHARED(), { search: "?group=graphics", pilots: PILOTS, pilotsSeq: [503, 404] });
  const listings = () => p.calls.filter((c) => c.startsWith("/api/foundry?")).length;
  const before = listings();
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "graphic:weapons";
  await kind.fire("change");
  await settle();
  assert.equal(listings() - before, 1, "the change's own read only: no second one for the 404");
  assert.equal(p.root.querySelector("#fd-find").hidden, true);
  assert.equal(p.root.querySelector("#fd-msg")._text, "");
  assert.equal(p.location.search, "?group=weapons");
});

test("emptying the search box reads the pilots list again too", async () => {
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS, pilotsFail: 1 });
  await p.root.querySelector("#fd-q").type_("");
  await settle();
  assert.equal(pilotReads(p), 2);
  assert.equal(options(p.root.querySelector("#fd-pilot")).length, 3);
});

test("Show everyone's and Everyone both go back to the Category and the Kind a pilot pick left", async () => {
  for (const how of ["menu", "line"]) {
    const p = await open(SHARED(), { search: "?group=weapons&kind=bombs", pilots: PILOTS });
    const pilot = p.root.querySelector("#fd-pilot");
    pilot.value = "Lyra";
    await pilot.fire("change");
    await settle();
    assert.equal(p.location.search, "?by=Lyra");
    if (how === "menu") { pilot.value = ""; await pilot.fire("change"); }
    else await p.root.querySelector("#fd-byline").button("Show everyone's").click();
    await settle();
    assert.equal(p.root.querySelector("#fd-kind").value, "graphic:weapons", how);
    assert.equal(p.root.querySelector("#fd-sheet").value, "bombs", how);
    assert.equal(p.location.search, "?group=weapons&kind=bombs", how);
    assert.equal(p.root.querySelector("#fd-byline").hidden, true, how);
  }
});

test("Show everyone's from a pilot the address named keeps the Category shown, as before", async () => {
  const p = await open(SHARED(), { search: "?by=Lyra&group=graphics", pilots: PILOTS });
  await p.root.querySelector("#fd-byline").button("Show everyone's").click();
  await settle();
  assert.equal(p.location.search, "?group=graphics");
});

test("words typed while a search is read, and that read fails, stay in the box", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const p = await open(SHARED(), { search: "?group=graphics&q=ice", pilots: PILOTS, listFails: (q) => q.get("q") === "fire", hold: (q) => (q.get("q") === "fire" ? held : null) });
  const box = p.root.querySelector("#fd-q");
  box.value = "fire";
  await p.root.querySelector("#fd-search").fire("submit");
  await settle();
  box.value = "half typ";
  release();
  await settle();
  assert.equal(box.value, "half typ", "not the search put back over them");
  assert.deepEqual(p.names(), ["Ice duel", "Ice ship"]);
  assert.equal(p.location.search, "?group=graphics&q=ice");
});

test("a Category, Kind or page change reads the pilots list again, and its words stay through each change", async () => {
  const p = await open(SHARED(), { search: "?group=weapons", pilots: PILOTS, pilotsFail: 3, next: 2 });
  const msg = p.root.querySelector("#fd-msg");
  assert.match(msg._text, WORDS);
  const sheet = p.root.querySelector("#fd-sheet");
  sheet.value = "bombs";
  await sheet.fire("change");
  assert.match(msg._text, WORDS, "the change's read doesn't clear them");
  await settle();
  assert.equal(pilotReads(p), 2, "the Kind reads it again");
  const kind = p.root.querySelector("#fd-kind");
  kind.value = "graphic";
  await kind.fire("change");
  assert.match(msg._text, WORDS);
  await settle();
  assert.equal(pilotReads(p), 3, "the Category reads it again");
  assert.equal(p.root.querySelector("#fd-older").hidden, false);
  await p.root.querySelector("#fd-older").click();
  await settle();
  assert.equal(pilotReads(p), 4, "a page turn reads it again");
  assert.equal(options(p.root.querySelector("#fd-pilot")).length, 3);
  assert.equal(msg._text, "");
  const feature = p.root.querySelector("#fd-feature");
  feature.fire("change");
  await settle();
  assert.equal(pilotReads(p), 4, "read, it isn't read again");
});

test("a Show change reads the pilots list again", async () => {
  const p = await open(SHARED(), { pilots: PILOTS, pilotsFail: 1 });
  await p.root.querySelector("#fd-feature").fire("change");
  await settle();
  assert.equal(pilotReads(p), 2);
  assert.equal(options(p.root.querySelector("#fd-pilot")).length, 3);
});

test("Everyone and Show everyone's read the pilots list again too", async () => {
  for (const how of ["menu", "line"]) {
    const p = await open(SHARED(), { search: "?by=Lyra", pilots: PILOTS, pilotsFail: 1 });
    assert.equal(pilotReads(p), 1);
    if (how === "menu") { const pilot = p.root.querySelector("#fd-pilot"); pilot.value = ""; await pilot.fire("change"); }
    else await p.root.querySelector("#fd-byline").button("Show everyone's").click();
    await settle();
    assert.equal(pilotReads(p), 2, how);
    assert.equal(options(p.root.querySelector("#fd-pilot")).length, 3, how);
  }
});
