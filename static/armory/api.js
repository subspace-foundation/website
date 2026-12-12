// The Dare zone Armory's API, answered from the site service: the one adapter of the Armory port
// (website#333). The ported page (armory.js, armory-kit.js, armory-sets.js, armory-icons.js, as the
// maintainer's Dare zone has them) asks the Dare zone's routes, /account/api/... and
// /arena/api/tilesets...; this module answers those requests on this page from the site service's
// Armory (site-service docs/api.md: "Armory", "Armory files", "Wearing Armory items"), so the
// ported code runs as it is. Every other request goes to the network untouched.
//
// What the two disagree on, and how it is bridged:
//  - Ids: the service's are 16-character strings; the Dare page compares numbers. Each id seen gets
//    a small number for the life of the page (`ids`), and the number goes back as the string.
//  - Ships: the Dare zone keeps them in a shipyard of their own; the service keeps them as graphics
//    of the sheet `ship1` (any of ship1..ship8, which share a layout) worn on the `ship` slot.
//  - The game's own pictures ("Default"): the classic sheets the build copies to
//    /create/classic/graphics/ (index.json names each sheet's file; from the pinned oss-client source's assets/classic, never kept in this
//    repository: ASSET_POLICY.md), as the Dare zone shows them. A build without them (public CI, a
//    local build) answers the Foundation base set (static/create/lab/base/), and a see-through sheet
//    of the stock size for the screen and HUD tables the base set has no picture of.
//  - New pictures (Random, Prompt, From a picture, Turn, Restyle) need the ship service
//    (site-service#71), which this site doesn't have yet: those answer 503 with the message below,
//    as the Dare zone does when its ship service is down.
// Text from the service is only ever passed on as data; the ported page sets it with textContent.
"use strict";
(function (root, make) {
  const api = make();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DareArmoryApi = api; // boot.js installs it
})(typeof self !== "undefined" ? self : this, () => {
  const NO_GENERATORS = "Making new pictures needs the Ship Lab service, which this site doesn't have yet. Upload one, or draw one in the Ship Lab.";
  const CLASSIC = "/create/classic/graphics/";
  const BASE = "/static/create/lab/base/";
  const BASE_SHEETS = new Set(["bullets", "bombs", "mines", "shrapnel", "repel", "rocket", "prizes", "powerb", "flag", "goal", "explode0", "explode1",
    "explode2", "empburst", "warp", "warppnt", "exhaust", "shield", "super", "over1", "over2", "over3", "over4", "over5", "wall", "engyfont"]);
  const SHIP_SHEET = /^ship[1-8]$/;
  const SHIPS = 8;

  // The Dare zone's Armory kinds (dare-zone AccountStore.Armory.cs ArmoryKinds and GameGraphics.cs),
  // in its order: name, label, group, width, height, the hint, and what Generate offers there.
  // Prompt drawing is on (the maintainer's decision for website#333): its menu items, the type editor's
  // Edit… and the reference and palette guide show, and answer NO_GENERATORS until site-service#71.
  const SPRITE = ["random", "prompt"], DRAWN = ["random", "prompt"], RECOLOR = ["random"], NONE = [];
  const K = (name, label, group, width, height, hint, generate, perShip = false) => ({ name, label, hint, width, height, perShip, group, generate });
  const KINDS = [
    K("bullets", "Bullets", "Weapons", 20, 50, "5×5 frames, 4 to a row. Rows: levels 1–4, burst item, bouncing levels 1–4, burst going off.", SPRITE, true),
    K("bombs", "Bombs", "Weapons", 160, 208, "16×16 frames, 10 to a row. Rows: levels 1–4, EMP 1–4, bouncing 1–4, then thor.", SPRITE, true),
    K("mines", "Mines", "Weapons", 160, 128, "16×16 frames, 10 to a row. Rows: levels 1–4 (tumbling), then EMP 1–4.", SPRITE, true),
    K("shrapnel", "Shrapnel", "Weapons", 80, 48, "8×8 frames, 10 to a row. Rows: levels 1–3, then bouncing 1–3.", SPRITE, true),
    K("repel", "Repel", "Weapons", 480, 192, "96×96 frames: the repel's ring, growing frame by frame. Every ship's repel looks the same.", SPRITE),
    K("rocket", "Rocket", "Weapons", 312, 48, "24×24 frames: the rocket's trail, a flash, a glow, then smoke. Every ship's rocket looks the same.", SPRITE),
    K("banner", "Banner", "Banners", 12, 8, "12×8 pixels in the game's 256 colours, shown beside your name in the game.", NONE),
    K("prizes", "Greens", "Items", 160, 16, "16×16 frames, 10 to a row: the prize tumbling like a coin.", SPRITE),
    K("powerb", "Powerball", "Items", 160, 48, "16×16 frames: normal, phased and trail (burning out), a row each.", SPRITE),
    K("flag", "Flag", "Items", 160, 32, "16×16 frames, 10 to a row, tumbling: the enemy's row, then yours.", SPRITE),
    K("goal", "Goal", "Items", 144, 32, "16×16 frames, 9 to a row: the enemy's goal, then yours.", DRAWN),
    K("explode0", "Bullet hit", "Effects", 112, 16, "The small explosion.", SPRITE),
    K("explode1", "Explosion", "Effects", 288, 288, "Bomb and ship explosion.", SPRITE),
    K("explode2", "Big explosion", "Effects", 320, 880, "The large ship explosion.", SPRITE),
    K("empburst", "EMP burst", "Effects", 400, 160, "EMP bomb explosion.", SPRITE),
    K("warp", "Warp", "Effects", 288, 144, "Warping in and out.", SPRITE),
    K("warppnt", "Warp point", "Effects", 160, 16, "16×16 frames.", SPRITE),
    K("exhaust", "Exhaust", "Effects", 304, 32, "Thruster puffs, played once along each row.", SPRITE),
    K("shield", "Shield", "Effects", 160, 16, "The shields effect, tumbling like a coin.", SPRITE),
    K("super", "Super", "Effects", 160, 16, "The super effect, spinning flat.", SPRITE),
    K("over1", "Small asteroid", "Map", 240, 32, "16×16 frames: one small asteroid turning through all 30.", DRAWN),
    K("over2", "Large asteroid", "Map", 320, 96, "32×32 frames: one large asteroid turning through all 30.", DRAWN),
    K("over3", "Small asteroid 2", "Map", 240, 32, "16×16 frames: the other small asteroid, turning through all 30.", DRAWN),
    K("over4", "Space station", "Map", 480, 192, "96×96 frames: the space station turning through all 10.", DRAWN),
    K("over5", "Wormhole", "Map", 320, 480, "80×80 frames: the wormhole swirling through all 24.", DRAWN),
    K("wall", "Bricks", "Map", 160, 32, "16×16 tiles, 10 to a row: the enemy's bricks, then your team's.", DRAWN),
    K("gradient", "Gradient", "Screen", 14, 8, "Colour gradient.", RECOLOR),
    K("hlthbar", "Energy bar", "HUD", 232, 28, "The frame over the middle of the energy bar: two halves, 116×28 each.", RECOLOR),
    K("engyfont", "Energy digits", "HUD", 160, 24, "The energy readout's digits 0–9, 16×24 each.", SPRITE),
    K("icons", "Item icons", "HUD", 234, 144, "The icons down the side for items you carry, 26×24 each, 9 to a row.", RECOLOR),
    K("icondoor", "Item counts", "HUD", 132, 26, "The small numbers beside an item icon, 11×13 each.", RECOLOR),
    K("tallfont", "Text font", "HUD", 384, 192, "The game's text: letters 8×12 from the space on, a row per text colour.", RECOLOR),
    K("colors", "UI colours", "HUD", 128, 40, "The colours of panels and borders, a row each; read as colours, not drawn.", RECOLOR),
    K("object", "Map object", "Map objects", 0, 0, "A strip of square frames side by side, played left to right: placed on an arena's map by its owner.", NONE),
  ];
  const kindNamed = (name) => KINDS.find((k) => k.name === name) || null;

  // ---- ids: the service's strings as small numbers, for the life of the page ----
  function idTable() {
    const toNum = new Map(), toStr = [null];
    return {
      num(s) { if (s == null) return 0; if (!toNum.has(s)) { toNum.set(s, toStr.length); toStr.push(s); } return toNum.get(s); },
      str(n) { return toStr[Number(n)] ?? null; },
    };
  }

  // ---- the Dare listing, from the service's ----
  /** The Dare page's kind for a service item, or null when this page doesn't list it (maps, modes, the ships sheet). */
  function dareKind(item) {
    if (!item) return null;
    if (item.kind === "banner") return "banner";
    if (item.kind === "mapobject") return "object";
    if (item.kind === "graphic" && item.sheet && !SHIP_SHEET.test(item.sheet) && item.sheet !== "ships" && kindNamed(item.sheet)) return item.sheet;
    return null;
  }
  const isShip = (item) => item && item.kind === "graphic" && SHIP_SHEET.test(item.sheet || "");
  /** How the Dare page names where a picture came from. */
  const sourceOf = (credit) => (!credit ? "uploaded" : credit.source === "prompt" || credit.source === "restyle" ? "generated" : credit.source === "procedural" ? "random" : "uploaded");
  const created = (t) => (t ? new Date(t * 1000).toISOString() : null);

  /**
   * The Dare page's /account/api/armory and /shipyard answers from the service's lists: `files`
   * (GET /api/me/armory items), `wearing` (GET /api/me/armory/slots), `sets` (GET /api/me/armory/sets).
   */
  function listings(ids, files, wearing, sets, limits = {}) {
    const setOf = new Map(), posOf = new Map();
    for (const s of sets?.sets ?? []) (s.items ?? []).forEach((id, i) => { setOf.set(id, ids.num(s.id)); posOf.set(id, i); });
    const cellsOf = wearing?.cells ?? {};
    const items = [], ships = [];
    for (const it of files ?? []) {
      const base = { id: ids.num(it.id), name: it.name, source: sourceOf(it.credit), created: created(it.created_at), prompt: it.credit?.prompt ?? "",
        set: setOf.get(it.id) ?? 0, setPos: posOf.get(it.id) ?? 0 };
      if (isShip(it)) { ships.push(base); continue; }
      const kind = dareKind(it);
      if (!kind) continue;
      const cells = Array.isArray(cellsOf[it.id]) && cellsOf[it.id].length < 54 ? cellsOf[it.id] : [];
      items.push({ ...base, kind, cells });
    }
    const slots = Object.fromEntries(KINDS.filter((k) => k.name !== "object").map((k) => [k.name, new Array(SHIPS + 1).fill(0)]));
    const shipSlots = new Array(SHIPS).fill(0);
    for (const s of wearing?.slots ?? []) {
      if (s.slot === "ship") { if (s.ship >= 1 && s.ship <= SHIPS) shipSlots[s.ship - 1] = ids.num(s.item); }
      else if (slots[s.slot] && s.ship >= 0 && s.ship <= SHIPS) slots[s.slot][s.ship] = ids.num(s.item);
    }
    const patches = (wearing?.patches ?? []).map((p) => ids.num(p.item));
    const max = limits.files ?? 300;
    return {
      armory: { ok: true, kinds: KINDS, items, slots, patches, max, sets: (sets?.sets ?? []).map((s) => ({ id: ids.num(s.id), name: s.name })), maxSets: sets?.limits?.sets ?? 50 },
      shipyard: { ok: true, ships, slots: shipSlots, max },
    };
  }

  /** The service's credit for a new picture from the Dare page's `source` and `prompt` (none for uploads). */
  function creditFor(source, prompt) {
    if (source === "random") return { source: "procedural", provider: "shiplab" };
    if (source === "generated") return { source: "prompt", provider: "pixellab", ...(prompt ? { prompt: String(prompt).slice(0, 500) } : {}) };
    return null;
  }

  // ---- answering ----
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fail = (status, message) => json(status, { ok: false, message });
  const fromB64 = (text) => Uint8Array.from(atob(String(text || "")), (c) => c.charCodeAt(0));
  const message = (body, fallback) => body?.error?.message || fallback;

  /** A see-through PNG of `w`×`h`: the Default for a sheet neither the build nor the base set has. */
  const blankPng = (w, h) => pngOf(canvasOf(w, h));
  const canvasOf = (w, h) => (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h }));
  async function pngOf(c) {
    const blob = c.convertToBlob ? await c.convertToBlob({ type: "image/png" }) : await new Promise((done) => c.toBlob(done, "image/png"));
    return new Response(blob, { status: 200, headers: { "Content-Type": "image/png" } });
  }
  /** The classic sheets this build has: { name: file } from its index.json, fetched once per page. */
  const classicIndex = new WeakMap();
  function classicFiles(net) {
    if (!classicIndex.has(net)) {
      classicIndex.set(net, net(`${CLASSIC}index.json`).then(async (r) => {
        if (!r.ok) return {};
        try { const j = await r.json(); return j && typeof j.sheets === "object" && j.sheets ? j.sheets : {}; } catch { return {}; }
      }).catch(() => ({})));
    }
    return classicIndex.get(net);
  }
  /** The classic sheet `name` as a response, or null when this build has none. */
  async function classicSheet(net, name) {
    const file = (await classicFiles(net))[name];
    if (typeof file !== "string" || !/^[a-z0-9]+\.(png|bmp)$/.test(file)) return null;
    const r = await net(CLASSIC + file);
    return r.ok ? r : null;
  }
  /** The classic sheet of all eight ships (360×1152: a 144-pixel band per ship), or null without one. */
  async function classicShips(net) {
    const r = await classicSheet(net, "ships");
    if (!r) return null;
    try { const img = await createImageBitmap(await r.blob()); return img.width === 360 && img.height === 1152 ? img : null; } catch { return null; }
  }
  /** Ship `n`'s own sheet (360×144): its band of the classic sheet, else the base set's ship. */
  async function stockShip(net, n) {
    const all = await classicShips(net);
    if (!all) return net(`${BASE}ship${n}.png`);
    const c = canvasOf(360, 144);
    c.getContext("2d").drawImage(all, 0, (n - 1) * 144, 360, 144, 0, 0, 360, 144);
    return pngOf(c);
  }
  /** The eight stock ships nose up, 36×36 each side by side: the Dare page's /account/default-ships.png. */
  async function defaultShips(net) {
    const c = canvasOf(36 * SHIPS, 36), g = c.getContext("2d");
    const all = await classicShips(net);
    for (let i = 0; i < SHIPS; i++) {
      if (all) { g.drawImage(all, 0, i * 144, 36, 36, i * 36, 0, 36, 36); continue; }
      const r = await net(`${BASE}ship${i + 1}.png`);
      if (r.ok) g.drawImage(await createImageBitmap(await r.blob()), 0, 0, 36, 36, i * 36, 0, 36, 36);
    }
    return pngOf(c);
  }

  /** The adapter: `net` is the real fetch. Returns fetch(url, init) answering the Dare routes. */
  function adapter(net) {
    const ids = idTable();
    let names = null;
    const call = async (method, path, body, raw = false) => {
      const init = { method, credentials: "same-origin", cache: "no-store", headers: {} };
      if (body !== undefined) {
        if (raw) { init.body = body; init.headers["Content-Type"] = "application/octet-stream"; }
        else { init.body = JSON.stringify(body); init.headers["Content-Type"] = "application/json"; }
      }
      const r = await net(path, init);
      const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, data };
    };
    const signedOut = (r) => r.status === 401;
    async function pilotName() {
      if (!names) { const r = await call("GET", "/api/me"); const acct = r.ok ? r.data.account ?? r.data : null; names = (acct?.names ?? []).map((n) => n && n.name).filter(Boolean); }
      return names[0] || "";
    }
    async function lists() {
      const [f, w, s] = await Promise.all([call("GET", "/api/me/armory"), call("GET", "/api/me/armory/slots"), call("GET", "/api/me/armory/sets")]);
      if ([f, w, s].some(signedOut)) return { out: true };
      if (!f.ok) return { error: message(f.data, "Couldn't read your Armory.") };
      return listings(ids, f.data.items, w.ok ? w.data : {}, s.ok ? s.data : {}, f.data.limits);
    }
    const sid = (n) => ids.str(n);
    const done = (r, ok) => (r.ok ? json(200, { ok: true, ...ok(r.data) }) : signedOut(r) ? fail(401, "Sign in first.") : fail(r.status || 500, message(r.data, "That didn't work.")));

    /** The game's own picture of `slot`: the build's classic sheet, else the base set's, else see-through. */
    async function stock(slot) {
      if (SHIP_SHEET.test(slot)) return stockShip(net, Number(slot.slice(4)));
      const k = kindNamed(slot);
      if (!k || !k.width) return fail(404, "Not found.");
      const classic = await classicSheet(net, slot);
      if (classic) return classic;
      if (BASE_SHEETS.has(slot)) { const base = await net(`${BASE}${slot}.png`); if (base.ok) return base; }
      return blankPng(k.width, k.height);
    }

    /** Keeps `sheet` (base64) as a new item; `sheetName` is the service's stock sheet. */
    async function add({ kind, sheetName, name, source, prompt, sheet, cells }) {
      const what = kind === "banner" ? "banner" : kind === "object" ? "mapobject" : "graphic";
      const q = new URLSearchParams({ kind: what, name: String(name || "My picture").slice(0, 48), made_by: await pilotName() });
      if (what === "graphic") q.set("sheet", sheetName);
      const credit = creditFor(source, prompt);
      if (credit) q.set("credit", JSON.stringify(credit));
      const r = await call("POST", `/api/me/armory/files?${q}`, fromB64(sheet), true);
      if (!r.ok) return r;
      if (Array.isArray(cells) && cells.length) {
        const c = await call("PUT", `/api/me/armory/${encodeURIComponent(r.data.id)}/cells`, { cells });
        if (!c.ok) return c;
      }
      return r;
    }
    /** The item's set now (the service's id), from the sets list. */
    async function setOf(itemId) {
      const r = await call("GET", "/api/me/armory/sets");
      return (r.data.sets ?? []).find((s) => (s.items ?? []).includes(itemId))?.id ?? null;
    }

    const routes = {
      "GET /account/api/armory": async () => { const l = await lists(); return l.out ? fail(401, "Sign in first.") : l.error ? fail(500, l.error) : json(200, l.armory); },
      "GET /account/api/shipyard": async () => { const l = await lists(); return l.out ? fail(401, "Sign in first.") : l.error ? fail(500, l.error) : json(200, l.shipyard); },
      "GET /account/api/armory/sheet": (q) => net(`/api/me/armory/${encodeURIComponent(sid(q.get("id")) ?? "")}/file`, { credentials: "same-origin" }),
      "GET /account/api/shipyard/sheet": (q) => net(`/api/me/armory/${encodeURIComponent(sid(q.get("id")) ?? "")}/file`, { credentials: "same-origin" }),
      "GET /account/api/graphics/image": (q) => stock(q.get("slot") || ""),
      "GET /account/default-ships.png": () => defaultShips(net),
      "POST /account/api/armory/add": async (q, b) => {
        const k = kindNamed(b.kind);
        if (!k) return fail(422, "That isn't something the armory keeps.");
        return done(await add({ ...b, sheetName: b.kind }), (d) => ({ id: ids.num(d.id), message: `${d.name} is in your Armory.` }));
      },
      "POST /account/api/shipyard/add": async (q, b) => done(await add({ ...b, kind: "ship", sheetName: "ship1" }), (d) => ({ id: ids.num(d.id), message: `${d.name} is in your Armory.` })),
      "POST /account/api/armory/rename": async (q, b) => done(await call("PATCH", `/api/me/armory/${encodeURIComponent(sid(b.id))}`, { name: b.name }), (d) => ({ message: `Renamed to ${d.name}.` })),
      "POST /account/api/shipyard/rename": async (q, b) => done(await call("PATCH", `/api/me/armory/${encodeURIComponent(sid(b.id))}`, { name: b.name }), (d) => ({ message: `Renamed to ${d.name}.` })),
      "POST /account/api/armory/remove": async (q, b) => done(await call("DELETE", `/api/me/armory/${encodeURIComponent(sid(b.id))}`), () => ({ message: "Removed." })),
      "POST /account/api/shipyard/remove": async (q, b) => done(await call("DELETE", `/api/me/armory/${encodeURIComponent(sid(b.id))}`), () => ({ message: "Removed." })),
      "POST /account/api/armory/slot": async (q, b) => {
        const item = b.id ? sid(b.id) : null;
        const l = await lists();
        const patch = item && l.armory?.items.find((i) => i.id === Number(b.id) && i.cells.length);
        if (patch) return done(await call("POST", `/api/me/armory/${encodeURIComponent(item)}/wear`), () => ({ message: `You wear ${patch.name} now, over the icons you use.` }));
        return done(await call("PUT", "/api/me/armory/slots", { slot: b.kind, ship: Number(b.ship) || 0, item }), () => ({}));
      },
      "POST /account/api/shipyard/slot": async (q, b) => done(await call("PUT", "/api/me/armory/slots", { slot: "ship", ship: Number(b.slot), item: b.id ? sid(b.id) : null }), () => ({})),
      "POST /account/api/armory/patch/off": async (q, b) => done(await call("POST", `/api/me/armory/${encodeURIComponent(sid(b.id))}/off`), () => ({ message: "Taken off." })),
      "POST /account/api/armory/sets/new": async (q, b) => done(await call("POST", "/api/me/armory/sets", { name: b.name }), (d) => ({ id: ids.num(d.id), message: `Made ${d.name}.` })),
      "POST /account/api/armory/sets/rename": async (q, b) => done(await call("PATCH", `/api/me/armory/sets/${encodeURIComponent(sid(b.id))}`, { name: b.name }), (d) => ({ message: `Renamed to ${d.name}.` })),
      "POST /account/api/armory/sets/delete": async (q, b) => done(await call("DELETE", `/api/me/armory/sets/${encodeURIComponent(sid(b.id))}`), () => ({ message: "Deleted the set." })),
      "POST /account/api/armory/sets/put": async (q, b) => {
        const item = sid(b.id);
        if (!Number(b.set)) {
          const cur = await setOf(item);
          if (!cur) return json(200, { ok: true, message: "It's in no set." });
          return done(await call("PUT", `/api/me/armory/sets/${encodeURIComponent(cur)}/items`, { item, in: false }), () => ({ message: "Taken out." }));
        }
        return done(await call("PUT", `/api/me/armory/sets/${encodeURIComponent(sid(b.set))}/items`, { item, in: true }), (d) => ({ message: `it's in ${d.name} now.` }));
      },
      "POST /account/api/gallery/add": async (q, b) => done(await call("POST", `/api/me/armory/${encodeURIComponent(sid(b.id))}/share`), (d) => ({ id: d.fid, message: `${b.name || "It"} is on the Foundry.` })),
      "POST /account/api/armory/generate": () => fail(503, NO_GENERATORS),
      "POST /account/api/shipyard/generate": () => fail(503, NO_GENERATORS),
      "POST /account/api/armory/picture": () => fail(503, NO_GENERATORS),
      "POST /account/api/armory/turn": () => fail(503, NO_GENERATORS),
      "POST /account/api/armory/restyle": () => fail(503, NO_GENERATORS),
      // The Tile Editor's library: tilesets in the Armory.
      "GET /arena/api/tilesets": async () => {
        const r = await call("GET", "/api/me/armory?kind=tileset");
        return done(r, (d) => ({ tilesets: (d.items ?? []).map((t) => ({ id: ids.num(t.id), name: t.name })), max: d.limits?.files ?? 300 }));
      },
      "GET /arena/api/tilesets/file": (q) => net(`/api/me/armory/${encodeURIComponent(sid(q.get("id")) ?? "")}/file`, { credentials: "same-origin" }),
      "POST /arena/api/tilesets/remove": async (q, b) => done(await call("DELETE", `/api/me/armory/${encodeURIComponent(sid(b.id))}`), () => ({ message: "Removed." })),
      "POST /arena/api/tilesets/save": async (q, b) => {
        const p = new URLSearchParams({ kind: "tileset", name: String(q.get("name") || "tileset").slice(0, 48), made_by: await pilotName() });
        return done(await call("POST", `/api/me/armory/files?${p}`, fromB64(b.bmp), true), (d) => ({ id: ids.num(d.id), message: `${d.name} is in your tilesets.` }));
      },
    };

    return async function fetchDare(input, init = {}) {
      const url = new URL(typeof input === "string" ? input : input.url, (typeof location !== "undefined" && location.href) || "http://localhost/");
      const method = String(init.method || (typeof input === "object" && input.method) || "GET").toUpperCase();
      const route = routes[`${method} ${url.pathname}`];
      if (!route) {
        if (url.pathname.startsWith("/account/") || url.pathname.startsWith("/arena/api/")) return fail(404, "That isn't on this site.");
        return net(input, init);
      }
      let body = {};
      if (init.body && typeof init.body === "string") { try { body = JSON.parse(init.body); } catch { return fail(400, "Bad request."); } }
      try { return await route(url.searchParams, body); }
      catch { return fail(502, "Couldn't reach the site service. Try again."); }
    };
  }

  /** Answers the Dare routes on this page: wraps the page's fetch once. */
  function install(root) {
    if (!root || typeof root.fetch !== "function" || root.fetch.dareArmory) return;
    const fetchDare = adapter(root.fetch.bind(root));
    fetchDare.dareArmory = true;
    root.fetch = fetchDare;
  }

  return { adapter, install, listings, creditFor, idTable, KINDS, NO_GENERATORS };
});
