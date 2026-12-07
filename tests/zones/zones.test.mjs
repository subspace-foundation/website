// Unit tests for My zones' module. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseRoute, routeHash, sizeWords, codeSteps, zoneMessage, groupSettings, fromBase64, statusLine, mount,
  ZONES_PATH,
} from "../../static/zones.js";

test("routes: a zone and an arena in the hash, checked against the spec's alphabets", () => {
  assert.deepEqual(parseRoute("#zone=z1a2&arena=Pub"), { zone: "z1a2", arena: "pub" });
  assert.deepEqual(parseRoute("#zone=z1a2"), { zone: "z1a2", arena: "" });
  assert.deepEqual(parseRoute(""), { zone: "", arena: "" });
  assert.deepEqual(parseRoute("#zone=../x"), { zone: "", arena: "" }, "not an identifier");
  assert.deepEqual(parseRoute("#zone=z1&arena=../maps"), { zone: "z1", arena: "" }, "never a path");
  assert.deepEqual(parseRoute("#arena=pub"), { zone: "", arena: "" }, "an arena needs a zone");
  assert.equal(routeHash({ zone: "z1", arena: "pub" }), "#zone=z1&arena=pub");
  assert.equal(routeHash({ zone: "z1" }), "#zone=z1");
  assert.equal(routeHash({}), "");
  assert.deepEqual(parseRoute(routeHash({ zone: "b_-9", arena: "duel2" })), { zone: "b_-9", arena: "duel2" });
});

test("sizes in words", () => {
  assert.equal(sizeWords(1), "1 byte");
  assert.equal(sizeWords(512), "512 bytes");
  assert.equal(sizeWords(820 * 1024), "820 KB");
  assert.equal(sizeWords(1.4 * 1024 * 1024), "1.4 MB");
  assert.equal(sizeWords(null), "");
});

test("code steps say where to type the code, once, and for how long", () => {
  const claim = codeSteps("claim", "7KQ2-M9XD").join(" ");
  assert.match(claim, /\?link 7KQ2-M9XD/);
  assert.match(claim, /\[ZoneLink\], as Claim = 7KQ2-M9XD/);
  assert.match(claim, /once, within 10 minutes/);
  const bind = codeSteps("bind", "ABCD-1234").join(" ");
  assert.match(bind, /logged in with your password, type \?link ABCD-1234/);
  assert.doesNotMatch(bind, /Claim =/);
});

test("zone errors in the site's words, and the zone's own reason when it gave one", () => {
  const r = (code, data, message = "") => ({ ok: false, error: { code, message }, data });
  assert.match(zoneMessage(r("zone_offline")), /not connected/);
  assert.match(zoneMessage(r("no_binding")), /bind code/);
  assert.match(zoneMessage(r("zone_timeout")), /did not answer/);
  assert.match(zoneMessage(r("link_off")), /not available/);
  const forbidden = r("zone_error", { error: { code: "zone_error", zone_code: "forbidden" } }, "x");
  assert.match(zoneMessage(forbidden), /staff list decides/);
  const odd = r("zone_error", { error: { code: "zone_error", zone_code: "internal" } }, "disk full");
  assert.equal(zoneMessage(odd), "The zone said: disk full");
  assert.match(zoneMessage({ ok: false, error: { code: "network", message: "" } }), /did not answer/);
});

test("settings are grouped by section in the zone's order", () => {
  const g = groupSettings([
    { section: "Bullet", key: "BulletDamageLevel", value: "200" },
    { section: "Bullet", key: "BulletSpeed", value: "2000" },
    { section: "Misc", key: "TimerWarning", value: "60" },
    { section: 3, key: "x", value: "y" },
  ]);
  assert.deepEqual(g.map(([s, rows]) => [s, rows.length]), [["Bullet", 2], ["Misc", 1]]);
  assert.deepEqual(groupSettings(null), []);
});

test("base64 to bytes", () => {
  assert.deepEqual(Array.from(fromBase64("AAEC/w==")), [0, 1, 2, 255]);
  assert.equal(fromBase64("not base64!"), null);
});

test("a zone's status line", () => {
  assert.equal(statusLine({ online: true, software: "oss-server 0.1.0" }), "Online · oss-server 0.1.0");
  assert.equal(statusLine({ online: false, seen_at: 1800000000, software: "" }), "Offline · last seen 15 January 2027");
  assert.match(statusLine({ online: false, seen_at: null, software: "" }), /not connected since/);
});

// --- mount, with a small DOM stand-in --------------------------------------------------------

class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.doc = doc; this.children = []; this.attrs = {};
    this.dataset = {}; this.className = ""; this.hidden = false; this.disabled = false; this._text = "";
    this.listeners = {}; this.classList = { add: (c) => { this.className += ` ${c}`; } };
  }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set id(v) { this.attrs.id = v; } get id() { return this.attrs.id; }
  set href(v) { this.attrs.href = v; } get href() { return this.attrs.href; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...cs) { for (const c of cs) this.children.push(typeof c === "string" ? Object.assign(new El("#text", this.doc), { _text: c }) : c); }
  replaceChildren(...cs) { this.children = []; this._text = ""; this.append(...cs); }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  async click() { for (const f of this.listeners.click || []) await f({}); }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  matches(sel) {
    if (sel.startsWith("#")) return this.attrs.id === sel.slice(1);
    if (sel.startsWith(".")) return this.className.split(/\s+/).includes(sel.slice(1));
    const m = /^(\w+)?\[([\w-]+)(?:=(\w+))?\]$/.exec(sel);
    if (m) {
      const [, tag, attr, val] = m;
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      const key = attr.startsWith("data-") ? attr.slice(5) : attr;
      const v = attr.startsWith("data-") ? this.dataset[key] : this.attrs[attr];
      return v !== undefined && (val === undefined || v === val);
    }
    return this.tagName === sel.toUpperCase();
  }
  querySelector(sel) { return this.all().slice(1).find((e) => e.matches(sel)) || null; }
  querySelectorAll(sel) { return this.all().slice(1).filter((e) => e.matches(sel)); }
}

/** The page's skeleton as templates/account/zones.html has it (the parts zones.js uses). */
function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) {
      if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v;
    }
    e.append(...kids);
    return e;
  };
  const codebox = (kind) => mk("div", { id: `code-${kind}`, hidden: true }, [mk("span", { className: "mz-code" }), mk("button", { className: "copy" }), mk("ol", { className: "mz-steps" })]);
  const root = mk("div", { data: { zones: "" } }, [
    mk("p", { id: "zones-state" }),
    mk("div", { id: "zones-home", hidden: true }, [
      mk("p", { id: "zones-msg" }), mk("p", { id: "zones-empty", hidden: true }), mk("ul", { id: "zones-list" }),
      mk("button", { data: { code: "claim" }, disabled: true }), mk("p", { id: "code-claim-msg" }), codebox("claim"),
      mk("button", { data: { code: "bind" }, disabled: true }), mk("p", { id: "code-bind-msg" }), codebox("bind"),
    ]),
    mk("div", { id: "zone-view", hidden: true }, [
      mk("a", { id: "zone-back" }), mk("h2", { id: "zone-title" }), mk("p", { id: "zone-state" }), mk("div", { id: "zone-body" }),
    ]),
  ]);
  const top = mk("body", {}, [root]);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

/** A fetch that answers by "METHOD path" from `routes` (a value or a function of the body). */
function router(routes) {
  const calls = [];
  const f = async (path, init) => {
    const key = `${init.method} ${path}`;
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    let [status, body] = routes[key] || [404, { error: { code: "not_found", message: "" } }];
    if (typeof body === "function") body = body(init.body ? JSON.parse(init.body) : undefined);
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const ZONE = { zone_id: "z0011223344556677", owner: true, online: true, software: "oss-server 0.1.0", ops: [], scopes: ["read"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };

test("mount lists the account's zones and hands out codes", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    "POST /api/me/link-codes": [200, (b) => ({ kind: b.kind, code: "7KQ2-M9XD", expires_at: 1 })],
  });
  const loc = { hash: "", assign() { throw new Error("no navigation"); } };
  mount(doc, { fetch, location: loc, window: {} });
  await tick(); await tick();
  assert.equal(root.querySelector("#zones-home").hidden, false);
  const list = root.querySelector("#zones-list");
  assert.equal(list.children.length, 1);
  assert.match(list.textContent, /z0011223344556677/);
  assert.match(list.textContent, /Nova/);
  assert.match(list.textContent, /Unlink this zone/, "the owner may unlink");

  const btn = root.querySelector("button[data-code=claim]");
  assert.equal(btn.disabled, false, "enabled once the module runs");
  await btn.click();
  assert.deepEqual(fetch.calls.at(-1), { key: "POST /api/me/link-codes", body: { kind: "claim" } });
  const box = root.querySelector("#code-claim");
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector(".mz-code").textContent, "7KQ2-M9XD");
  assert.match(box.querySelector(".mz-steps").textContent, /\?link 7KQ2-M9XD/);
});

test("mount opens a zone from the hash and shows its arenas, with zone text as text", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({
      ok: b.op === "zone_info"
        ? { name: "<b>Test</b> Zone", software: { name: "oss-server", version: "0.1.0" }, players: 3, scopes: ["read"] }
        : { arenas: [{ name: "pub", live: true, players: 2, may_edit: true, map: { name: "pub.lvl", size: 2048, sha256: "ab" } }] },
    })],
  });
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}` }, window: {} });
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(root.querySelector("#zone-view").hidden, false);
  assert.equal(root.querySelector("#zones-home").hidden, true);
  const body = root.querySelector("#zone-body");
  assert.match(body.textContent, /<b>Test<\/b> Zone/, "a zone's name is shown as text, never as markup");
  assert.match(body.textContent, /pub\.lvl · 2 KB/);
  const ops = fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => c.body.op);
  assert.deepEqual(ops, ["zone_info", "list_arenas"]);
});

test("mount: a zone's refusal is said in words; signed out goes to sign in and back", async () => {
  const { doc, root } = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [503, { error: { code: "zone_offline", message: "" } }],
  });
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}` }, window: {} });
  for (let i = 0; i < 6; i++) await tick();
  assert.match(root.querySelector("#zone-state").textContent, /not connected/);

  const out = page();
  let went = "";
  mount(out.doc, {
    fetch: router({ "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] }),
    location: { hash: "", assign: (p) => { went = p; } },
    window: {},
    store: null,
  });
  for (let i = 0; i < 3; i++) await tick();
  assert.equal(went, `/sign-in/?next=${encodeURIComponent(ZONES_PATH)}`);
});

test("mount opens an arena: grouped settings, the map's file, and level files", async () => {
  const { doc, root } = page();
  const lvlBytes = Buffer.from([1, 0, 0, 1]).toString("base64"); // one wall tile at (1, 0)
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: {
      zone_info: { name: "Test Zone" },
      get_settings: { settings: [{ section: "Bullet", key: "BulletSpeed", value: "2000" }] },
      get_map: { map: { name: "pub.lvl", size: 4, sha256: "cd", data: lvlBytes } },
      list_files: { files: [{ name: "pub.lvz", size: 2048 }, { name: "gone.lvz", size: null }] },
    }[b.op] })],
  });
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}&arena=pub` }, window: {} });
  for (let i = 0; i < 12; i++) await tick();
  const text = root.querySelector("#zone-body").textContent;
  assert.match(text, /Bullet/);
  assert.match(text, /BulletSpeed/);
  assert.match(text, /pub\.lvl/);
  assert.match(text, /pub\.lvz · 2 KB/);
  assert.match(text, /gone\.lvz · missing on the zone/);
  assert.doesNotMatch(text, /could not be read as a map/);
  const ops = fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => [c.body.op, c.body.args?.arena]);
  assert.deepEqual(ops.filter(([op]) => op !== "zone_info"), [["get_settings", "pub"], ["get_map", "pub"], ["list_files", "pub"]]);
});

test("mount: a view that was left stops; its late answers add nothing", async () => {
  const { doc, root } = page();
  let release;
  const gate = new Promise((r) => { release = r; });
  const loc = { hash: `#zone=${ZONE.zone_id}` };
  const base = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: {
      zone_info: { name: "Slow Zone" },
      list_arenas: { arenas: [{ name: "pub", live: true, players: 1 }] },
      get_settings: { settings: [{ section: "Misc", key: "Fast", value: "1" }] },
      get_map: { map: null },
      list_files: { files: [] },
    }[b.op] })],
  });
  const fetch = async (path, init) => {
    if (init.method === "POST" && JSON.parse(init.body).op === "zone_info") await gate;
    return base(path, init);
  };
  const ui = mount(doc, { fetch, location: loc, window: {} });
  for (let i = 0; i < 4; i++) await tick();
  loc.hash = `#zone=${ZONE.zone_id}&arena=pub`;
  await ui.route();
  release();
  for (let i = 0; i < 8; i++) await tick();
  const text = root.querySelector("#zone-body").textContent;
  assert.match(text, /Fast/, "the arena is shown");
  assert.doesNotMatch(text, /Slow Zone|Arenas/, "the zone view that was left added nothing");
});

test("mount: when the list fails to load, a zone link says why, not that there is no such zone", async () => {
  const { doc, root } = page();
  const loc = { hash: "" };
  const ui = mount(doc, { fetch: router({ "GET /api/me/zones": [503, { error: { code: "link_off", message: "" } }] }), location: loc, window: {} });
  for (let i = 0; i < 3; i++) await tick();
  loc.hash = `#zone=${ZONE.zone_id}`;
  await ui.route();
  const said = root.querySelector("#zone-state").textContent;
  assert.match(said, /not available on this site yet/);
  assert.doesNotMatch(said, /no zone with that id/);
});

test("mount: the map downloads as <arena>.lvl, whatever the zone calls it, and its URL is revoked on leaving", async () => {
  const { doc, root } = page();
  const lvlBytes = Buffer.from([1, 0, 0, 1]).toString("base64");
  const loc = { hash: `#zone=${ZONE.zone_id}&arena=pub` };
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: {
      zone_info: { name: "Z" }, list_arenas: { arenas: [] },
      get_settings: { settings: [] },
      get_map: { map: { name: "../../evil.exe", size: 4, sha256: "cd", data: lvlBytes } },
      list_files: { files: [] },
    }[b.op] })],
  });
  const made = [], revoked = [];
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = () => { const u = `blob:test/${made.length}`; made.push(u); return u; };
  URL.revokeObjectURL = (u) => { revoked.push(u); };
  try {
    const ui = mount(doc, { fetch, location: loc, window: {} });
    for (let i = 0; i < 12; i++) await tick();
    const a = root.querySelector("#zone-body").all().find((e) => e.tagName === "A" && e.download !== undefined);
    assert.ok(a, "a download link");
    assert.equal(a.download, "pub.lvl");
    loc.hash = `#zone=${ZONE.zone_id}`;
    await ui.route();
    assert.deepEqual(revoked, made, "every object URL of the left view is revoked");
  } finally {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  }
});
