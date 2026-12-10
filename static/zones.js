/* My zones (/zones/): link a zone to this site, bind a player, see linked zones, and look at a
   zone's arenas, settings, map and level files through the zone link.
   site.js imports this module on the page that has [data-zones]; nothing else loads it.

   It talks to the site service under /api/me/ (site-service docs/api.md, "The zone link"). Every
   read of a zone is a request the site relays to the zone, which checks it against its own staff
   groups, so what a person may see is the zone's decision, not this page's.
   Text that comes from a zone (names, settings, file names) is only ever set as textContent. */

import { api, messageFor, forgetPilot, dateWords, PATHS } from "./account.js";
import { decodeLvl, drawLvl } from "./lvl-view.js";
import { showFeatures } from "./zone-features.js";
import { showArenas } from "./zone-arenas.js";
import { showBots, zoneHasBots } from "./zone-bots.js";

export const ZONES_PATH = "/zones/";
/** How long a code works, in minutes (site-service CODE_SECONDS). */
export const CODE_MINUTES = 10;
/** The public page of a zone's owned arenas and arena log. */
export const ARENAS_PATH = "/arenas/";

/* ------------------------------------------------------------ pure parts */

/** A feature id as feature.toml has it (spec feature-bundle), for "&add=" and "&update=". */
const FEATURE_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;
/** An Armory item's id (site-service: 16 base64url characters), for "&mode=". */
const ARMORY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The view a hash names: "#zone=z1&arena=pub" → { zone: "z1", arena: "pub", tab: "" };
    "#zone=z1&tab=features" → the zone's Features tab ("&tab=owned": its Owned arenas tab;
    "&tab=bots": its Bots tab);
    "&add=<feature id>" (or "&update=", "&manage=") on the Features tab
    opens that feature's Add (or Update, or its settings) at once, as the Add to my zone button on a
    feature's page asks. "#zone=z1&tab=owned&arena=duel-pit" opens the editors of an arena you own
    or help with (`own`); "&edit=features" goes to their Features part, and "&add=<feature id>" opens
    that feature's Add there. "&mode=<armory id>" with "&add=" starts the game mode wizard from a mode
    saved in the account's Armory (`mode`; only present when given): with no arena named, the page
    opens it in your one open arena, or asks which. "#zone-name=Wormhole&tab=owned" names a zone by the name it gives
    itself, for links that cannot know its id (the Hub's "Build an arena"): the page finds which of
    your zones it is, and keeps the rest of the hash. */
export function parseRoute(hash) {
  const none = { zone: "", arena: "", tab: "", add: "", update: "", manage: "", own: "", edit: "" };
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return none; }
  const zone = /^[A-Za-z0-9_-]{1,64}$/.test(p.get("zone") || "") ? p.get("zone") : "";
  const named = (p.get("zone-name") || "").trim();
  const zoneName = !zone && named && named.length <= 64 && !/[\u0000-\u001f]/.test(named) ? named : "";
  const asked = ["owned", "features", "bots"].includes(p.get("tab")) ? p.get("tab") : "";
  // Arena names: letters and digits, and since zone-link 0.3.0 `-` (owned arenas like duel-pit).
  const arena = /^[A-Za-z0-9-]{1,15}$/.test(p.get("arena") || "") ? p.get("arena").toLowerCase() : "";
  const fid = (k) => (FEATURE_ID.test(p.get(k) || "") ? p.get(k) : "");
  // On the Owned arenas tab, `arena` is the arena whose editors open; elsewhere, the arena to look at.
  if (asked === "owned" && (zone || zoneName)) {
    const own = arena;
    const add = fid("add");
    const mode = add && ARMORY_ID.test(p.get("mode") || "") ? p.get("mode") : "";
    const edit = own && (p.get("edit") === "features" || mode) ? "features" : "";
    let view = { ...none, zone, tab: "owned", own, edit, add: own || mode ? add : "" };
    if (mode) view = { ...view, mode };
    return zoneName ? { ...view, zoneName } : view;
  }
  const a = zone ? arena : "";
  const tab = (zone || zoneName) && !a ? asked : "";
  const add = tab === "features" ? fid("add") : "";
  const update = tab === "features" && !add ? fid("update") : "";
  const manage = tab === "features" && !add && !update ? fid("manage") : "";
  const view = { ...none, zone, arena: a, tab, add, update, manage };
  return zoneName ? { ...view, zoneName } : view;
}

/** Which of `zones` (from /api/me/zones) is the zone called `name`, or "". The public arena
    directory says the names of zones with open arenas (`directory`: its entries); a zone it does not
    name is asked with `ask(zoneId)`, which answers zone_info's name or "", online zones only,
    one at a time, stopping at the first match. Names match without regard to case. */
export async function findZoneByName(zones, name, { directory = [], ask = async () => "" } = {}) {
  const want = String(name || "").trim().toLowerCase();
  if (!want || !Array.isArray(zones)) return "";
  const mine = new Set(zones.map((z) => z && z.zone_id).filter(Boolean));
  for (const a of Array.isArray(directory) ? directory : []) {
    const z = a && a.zone;
    if (z && mine.has(z.id) && typeof z.name === "string" && z.name.trim().toLowerCase() === want) return z.id;
  }
  for (const z of zones) {
    if (!z || !z.online || !z.zone_id) continue;
    const got = await ask(z.zone_id);
    if (typeof got === "string" && got.trim().toLowerCase() === want) return z.zone_id;
  }
  return "";
}

/** The hash for a view. */
export function routeHash({ zone = "", zoneName = "", arena = "", tab = "", add = "", update = "", manage = "", own = "", edit = "", mode = "" } = {}) {
  if (!zone && !zoneName) return "";
  const p = new URLSearchParams(zone ? { zone } : { "zone-name": zoneName });
  if (tab === "owned") {
    p.set("tab", tab);
    if (own) {
      p.set("arena", own);
      if (edit === "features" || add) p.set("edit", "features");
    }
    if (add && (own || mode)) p.set("add", add);
    if (add && mode) p.set("mode", mode);
  } else if (arena && zone) p.set("arena", arena);
  else if (tab === "features") {
    p.set("tab", tab);
    if (add) p.set("add", add);
    else if (update) p.set("update", update);
    else if (manage) p.set("manage", manage);
  } else if (tab === "bots") p.set("tab", tab);
  return `#${p}`;
}

/** "1.4 MB", "820 KB", "512 bytes". */
export function sizeWords(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} byte${n === 1 ? "" : "s"}`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** What to tell a person who has a code, by kind. */
export function codeSteps(kind, code) {
  if (kind === "claim") {
    return [
      `In your zone, logged in as a sysop, type ?link ${code}`,
      `Or put it in the zone's configuration, under [ZoneLink], as Claim = ${code}, and restart the zone.`,
      `It works once, within ${CODE_MINUTES} minutes. The zone then shows up below.`,
    ];
  }
  return [
    `In a zone linked to this site, logged in with your password, type ?link ${code}`,
    `It works once, within ${CODE_MINUTES} minutes. The zone then knows that player is you, and it shows up below.`,
  ];
}

/** The sentence for a failed zone request. The zone's own words are used when it gave a reason. */
export function zoneMessage(r) {
  const code = r && r.error ? r.error.code : "";
  switch (code) {
    case "link_off":
      return "Zone links are not available on this site yet.";
    case "zone_offline":
      return "The zone is not connected to the site right now. It reconnects on its own; try again in a minute.";
    case "no_binding":
      return "You have no player bound in this zone. Get a bind code above and type ?link with it in the zone.";
    case "zone_busy":
      return "The zone is busy with other requests. Try again in a moment.";
    case "zone_timeout":
      return "The zone did not answer in time. Try again in a moment.";
    case "zone_error": {
      const z = r.data && r.data.error ? r.data.error.zone_code : "";
      const fallback = {
        forbidden: "The zone does not let your player see this. Its staff list decides who may.",
        scope_denied: "The zone does not allow this through the link.",
        not_found: "The zone has no such arena.",
        unknown_binding: "The zone no longer knows your binding. Get a bind code above and bind again.",
        too_large: "That is too large for the zone to send.",
      }[z];
      return fallback || (r.error.message ? `The zone said: ${r.error.message}` : "The zone refused the request.");
    }
    default:
      return messageFor(r);
  }
}

/** Settings grouped by section, in the order the zone sent them: [[section, [{key, value}]]]. */
export function groupSettings(settings) {
  const groups = new Map();
  for (const s of Array.isArray(settings) ? settings : []) {
    if (!s || typeof s.section !== "string" || typeof s.key !== "string") continue;
    if (!groups.has(s.section)) groups.set(s.section, []);
    groups.get(s.section).push({ key: s.key, value: typeof s.value === "string" ? s.value : String(s.value ?? "") });
  }
  return Array.from(groups.entries());
}

/** Base64 (with padding) to bytes, or null. */
export function fromBase64(b64) {
  if (typeof b64 !== "string") return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** A zone's status line: "Online · oss-server 0.1.0" or "Offline · last seen 6 December 2026". */
export function statusLine(z) {
  const sw = z.software ? ` · ${z.software}` : "";
  if (z.online) return `Online${sw}`;
  return z.seen_at ? `Offline · last seen ${dateWords(z.seen_at)}${sw}` : `Offline · not connected since it was linked${sw}`;
}

/* ------------------------------------------------------------- the page */

/** Wires up the page in `doc`. `env` is for tests: { fetch, location, store, confirm }. */
export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-zones]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const store = env.store;
  const call = (path, opts) => api(path, opts, fetchImpl);
  const $ = (s, r = root) => r.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => {
    if (!node) return;
    node.textContent = text || "";
    node.dataset.kind = text ? kind : "";
  };

  const state = $("#zones-state");
  const home = $("#zones-home");
  const view = $("#zone-view");
  let zones = [];
  let shown = "";
  let loaded = false;
  let loadError = "";
  /** Counts route() calls: a view whose number is no longer the latest was left; it stops. */
  let seq = 0;
  /** Zone names from zone_info, for the heading. */
  const zoneNames = new Map();
  /** Object URLs made for the shown view; revoked when the view changes. */
  let urls = [];

  function signedOut() {
    forgetPilot(store, doc);
    loc.assign(`${PATHS.signIn}?next=${encodeURIComponent(ZONES_PATH)}`);
  }

  /** Handles the answers every call shares; true when the caller should stop. */
  function common(r) {
    if (r.error && r.error.code === "not_signed_in") { signedOut(); return true; }
    return false;
  }

  // --- codes

  root.querySelectorAll("button[data-code]").forEach((btn) => {
    const kind = btn.dataset.code;
    const box = $(`#code-${kind}`);
    btn.disabled = false;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const r = await call("/api/me/link-codes", { method: "POST", body: { kind } });
      btn.disabled = false;
      if (common(r)) return;
      const msg = $(`#code-${kind}-msg`);
      if (!r.ok || !r.data || typeof r.data.code !== "string") {
        box.hidden = true;
        say(msg, zoneMessage(r));
        return;
      }
      say(msg, "");
      const code = r.data.code;
      $(".mz-code", box).textContent = code;
      $(".copy", box).dataset.copy = code;
      const steps = $(".mz-steps", box);
      steps.replaceChildren(...codeSteps(kind, code).map((s) => el("li", "", s)));
      box.hidden = false;
      btn.textContent = kind === "claim" ? "Get another link code" : "Get another bind code";
    });
  });

  // --- the list

  async function load() {
    say(state, "Loading your zones…", "info");
    const r = await call("/api/me/zones");
    if (common(r)) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.zones)) {
      loadError = zoneMessage(r);
      say(state, loadError);
      return;
    }
    zones = r.data.zones;
    loaded = true;
    loadError = "";
    say(state, "");
    renderList();
    shown = ""; // a view opened while the list was loading is shown again, now with the list
    route();
  }

  function renderList() {
    const list = $("#zones-list");
    $("#zones-empty").hidden = zones.length > 0;
    list.replaceChildren(...zones.map(zoneRow));
    home.hidden = false;
  }

  function zoneRow(z) {
    const li = el("li", "mz-zone");
    const head = el("div", "mz-zone-head");
    const title = el("a", "mz-zone-name", z.zone_id);
    title.href = routeHash({ zone: z.zone_id });
    const badge = el("span", `badge ${z.online ? "badge-ok" : "badge-warn"}`, z.online ? "Online" : "Offline");
    head.append(title, badge);
    if (z.owner) head.append(el("span", "mz-tag", "You linked it"));
    const status = el("p", "mz-status", statusLine(z));
    const facts = el("p", "mz-facts", `Linked ${dateWords(z.linked_at)}`);
    li.append(head, status, facts);

    const players = el("ul", "mz-bindings");
    for (const b of z.bindings || []) {
      const row = el("li", "mz-binding");
      row.append(el("span", "mz-player", b.name));
      const drop = el("button", "btn btn-text btn-sm", "Unbind");
      drop.type = "button";
      drop.setAttribute("aria-label", `Unbind ${b.name}`);
      drop.addEventListener("click", async () => {
        drop.disabled = true;
        const r = await call(`/api/me/bindings/${encodeURIComponent(b.binding)}`, { method: "DELETE" });
        if (common(r)) return;
        if (!r.ok) { drop.disabled = false; say(msg, zoneMessage(r)); return; }
        z.bindings = z.bindings.filter((x) => x.binding !== b.binding);
        renderList();
      });
      row.append(drop);
      players.append(row);
    }
    if (!(z.bindings || []).length) {
      players.append(el("li", "mz-binding mz-none", "No player bound here. Get a bind code above to see this zone's arenas."));
    }
    li.append(el("p", "mz-sub", "Your players here"), players);

    const acts = el("div", "acts mz-acts");
    const open = el("a", "btn btn-secondary btn-sm", "Open");
    open.href = routeHash({ zone: z.zone_id });
    acts.append(open);
    if (Array.isArray(z.scopes) && z.scopes.includes("arenas")) {
      const pub = el("a", "btn btn-text btn-sm", "Public arena page");
      pub.href = `${ARENAS_PATH}?${new URLSearchParams({ zone: z.zone_id })}`;
      acts.append(pub);
    }
    const msg = el("p", "formmsg");
    msg.setAttribute("role", "alert");
    if (z.owner) {
      const revoke = el("button", "btn btn-text btn-sm", "Unlink this zone");
      revoke.type = "button";
      revoke.addEventListener("click", async () => {
        const ask = env.confirm || globalThis.confirm;
        if (!ask(`Unlink ${z.zone_id}? The site forgets it and every binding in it. The zone has to be linked again with a new code.`)) return;
        revoke.disabled = true;
        const r = await call(`/api/me/zones/${encodeURIComponent(z.zone_id)}`, { method: "DELETE" });
        if (common(r)) return;
        if (!r.ok) { revoke.disabled = false; say(msg, zoneMessage(r)); return; }
        zones = zones.filter((x) => x.zone_id !== z.zone_id);
        renderList();
        say($("#zones-msg"), `${z.zone_id} was unlinked.`, "ok");
      });
      acts.append(revoke);
    }
    li.append(acts, msg);
    return li;
  }

  // --- one zone

  async function ask(zoneId, op, args = {}) {
    const r = await call(`/api/me/zones/${encodeURIComponent(zoneId)}/ops`, { method: "POST", body: { op, args } });
    if (common(r)) return null;
    return r;
  }

  /** "#zone-name=…": once the list is in, open the zone of that name, or say none of yours is. */
  async function byName(name, want, mine) {
    if (!loaded) { if (loadError) say(state, loadError); return; }
    say(state, `Finding ${name} among your zones…`, "info");
    const dir = await call("/api/arenas?limit=100");
    const directory = dir.ok && dir.data && Array.isArray(dir.data.arenas) ? dir.data.arenas : [];
    const id = await findZoneByName(zones, name, {
      directory,
      ask: async (zoneId) => {
        const info = await ask(zoneId, "zone_info");
        const n = info && info.ok && info.data && info.data.ok && typeof info.data.ok.name === "string"
          ? info.data.ok.name.trim().slice(0, 64) : "";
        if (n) zoneNames.set(zoneId, n);
        return n;
      },
    });
    if (mine !== seq) return;
    if (!id) {
      say(state, `None of your zones is ${name} yet. Bind your player there with a bind code below, then come back.`, "info");
      return;
    }
    say(state, "");
    loc.hash = routeHash({ ...want, zone: id, zoneName: "" });
    route();
  }

  async function route() {
    const want = parseRoute(loc.hash);
    const { zone, arena, tab, add, update, manage, own, edit, zoneName, mode = "" } = want;
    const key = `${zone}/${arena}/${tab}/${add}/${update}/${manage}/${own}/${edit}/${zoneName || ""}/${mode}`;
    if (key === shown) return;
    shown = key;
    const mine = ++seq;
    const left = () => mine !== seq;
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    if (!zone) {
      view.hidden = true;
      home.hidden = false;
      if (zoneName) await byName(zoneName, want, mine);
      return;
    }
    const z = zones.find((x) => x.zone_id === zone);
    home.hidden = true;
    view.hidden = false;
    const body = $("#zone-body");
    const back = $("#zone-back");
    const title = (name) => {
      // The zone's own name when it gave one, with its id small underneath; both as text.
      const t = $("#zone-title");
      t.className = name ? "h2 mz-title mz-named" : "h2 mz-title";
      t.replaceChildren(arena ? `${name || zone} · ${arena}` : name || zone);
      if (name) t.append(el("span", "mz-title-id", zone));
      back.textContent = arena ? `Back to ${name || zone}` : "Back to My zones";
    };
    title(zoneNames.get(zone) || "");
    back.href = arena ? routeHash({ zone }) : ZONES_PATH;
    const vstate = $("#zone-state");
    body.replaceChildren();
    if (!z) { say(vstate, loaded ? "You have no zone with that id." : loadError || "Your zones are still loading…"); return; }
    say(vstate, `Asking ${zone}…`, "info");
    const info = await ask(z.zone_id, "zone_info");
    if (left() || !info) return;
    const name = info.ok && info.data.ok && typeof info.data.ok.name === "string" ? info.data.ok.name.trim().slice(0, 64) : "";
    if (name) zoneNames.set(zone, name);
    title(name);
    if (arena) { await showArena(z, arena, body, vstate, left); return; }
    const scopes = info.ok && info.data.ok && Array.isArray(info.data.ok.scopes) ? info.data.ok.scopes : z.scopes || [];
    const owned = scopes.includes("arenas");
    // The Bots tab, for a zone whose link serves bots (zone-link 0.6.0 lists list_bots and set_bots).
    const bots = owned && info.ok && zoneHasBots(info.data.ok);
    body.append(tabs(z.zone_id, tab, owned, bots));
    if (tab === "owned") {
      if (!owned) { say(vstate, "This zone does not let players ask for arenas through the site."); return; }
      if (!info.ok) { say(vstate, zoneMessage(info)); return; }
      await showArenas(z, body, { doc, el, say, ask, zoneMessage, left, vstate, info, fetchImpl, open: { own, edit, add, mode }, setHash, routeHash });
    } else if (tab === "bots") {
      if (!bots) { say(vstate, info.ok ? "This zone does not manage bots through the site." : zoneMessage(info)); return; }
      await showBots(z, body, { doc, el, say, ask, zoneMessage, left, vstate, info, fromBase64 });
    } else if (tab === "features") {
      await showFeatures(z, body, { doc, el, say, ask, call, fetchImpl, common, zoneMessage, left, vstate, open: { add, update, manage } });
    } else {
      await showZone(z, info, body, vstate, left);
    }
  }

  /** The zone's views: its arenas, its features, and (when it allows them) owned arenas and bots. */
  function tabs(zoneId, tab, owned, bots) {
    const nav = el("nav", "mz-tabs");
    nav.setAttribute("aria-label", "This zone");
    const views = [["", "Arenas"], ["features", "Features"]];
    if (owned) views.push(["owned", "Owned arenas"]);
    if (bots) views.push(["bots", "Bots"]);
    for (const [t, words] of views) {
      const a = el("a", "mz-tab", words);
      a.href = routeHash({ zone: zoneId, tab: t });
      if (t === tab) a.setAttribute("aria-current", "page");
      nav.append(a);
    }
    return nav;
  }

  async function showZone(z, info, body, vstate, left) {
    const arenas = await ask(z.zone_id, "list_arenas");
    if (left() || !info || !arenas) return;
    if (!info.ok) { say(vstate, zoneMessage(info)); return; }
    say(vstate, "");
    const i = info.data.ok || {};
    const dl = el("dl", "dl acct-dl mz-info");
    const row = (k, v) => dl.append(el("dt", "", k), el("dd", "", v));
    row("Name", i.name || "(none)");
    row("Software", i.software ? `${i.software.name} ${i.software.version}` : z.software);
    row("Players", String(i.players ?? 0));
    row("Allows", Array.isArray(i.scopes) && i.scopes.length ? i.scopes.join(", ") : "nothing");
    body.append(dl);

    const sec = el("section", "set-sec");
    const h = el("h2", "h2", "Arenas");
    h.id = "arenas-h";
    sec.setAttribute("aria-labelledby", "arenas-h");
    sec.append(h);
    if (!arenas.ok) {
      sec.append(el("p", "formmsg", zoneMessage(arenas)));
      body.append(sec);
      return;
    }
    const list = (arenas.data.ok && arenas.data.ok.arenas) || [];
    if (!list.length) sec.append(el("p", "hint", "The zone lists no arenas."));
    const table = el("table", "mz-table");
    const thead = el("thead");
    const tr = el("tr");
    ["Arena", "Players", "Map", "You may edit"].forEach((t) => tr.append(el("th", "", t)));
    thead.append(tr);
    const tbody = el("tbody");
    for (const a of list) {
      const r = el("tr");
      const name = el("td");
      const link = el("a", "", a.name);
      link.href = routeHash({ zone: z.zone_id, arena: a.name });
      name.append(link);
      r.append(
        name,
        el("td", "num", a.live ? String(a.players ?? 0) : "not running"),
        el("td", "", a.map ? `${a.map.name} · ${sizeWords(a.map.size)}` : "none"),
        el("td", "", a.may_edit ? "Yes" : "No"),
      );
      tbody.append(r);
    }
    if (list.length) { table.append(thead, tbody); sec.append(table); }
    body.append(sec);
  }

  async function showArena(z, arena, body, vstate, left) {
    const settings = await ask(z.zone_id, "get_settings", { arena });
    if (left() || !settings) return;
    if (!settings.ok) { say(vstate, zoneMessage(settings)); return; }
    say(vstate, "");

    const set = el("section", "set-sec");
    const h = el("h2", "h2", "Settings");
    set.append(h, el("p", "hint", "What this arena's configuration holds, as the zone sent it. Modules, the map and level files, and anything else the zone keeps to itself are left out. Editing comes next."));
    const groups = groupSettings(settings.data.ok && settings.data.ok.settings);
    if (!groups.length) set.append(el("p", "hint", "No settings."));
    for (const [section, rows] of groups) {
      const d = el("details", "mz-section");
      const sum = el("summary", "", section);
      sum.append(el("span", "aside num", ` ${rows.length}`));
      const dl = el("dl", "dl mz-settings");
      for (const { key, value } of rows) dl.append(el("dt", "", key), el("dd", "v", value));
      d.append(sum, dl);
      set.append(d);
    }
    body.append(set);

    const map = await ask(z.zone_id, "get_map", { arena });
    if (left()) return;
    const files = await ask(z.zone_id, "list_files", { arena });
    if (left() || !map || !files) return;
    const ms = el("section", "set-sec");
    ms.append(el("h2", "h2", "Map"));
    if (!map.ok) ms.append(el("p", "formmsg", zoneMessage(map)));
    else if (!map.data.ok || !map.data.ok.map) ms.append(el("p", "hint", "This arena has no map file."));
    else {
      const m = map.data.ok.map;
      const dl = el("dl", "dl acct-dl");
      dl.append(el("dt", "", "File"), el("dd", "", m.name), el("dt", "", "Size"), el("dd", "", sizeWords(m.size)),
        el("dt", "", "SHA-256"), el("dd", "v mz-hash", m.sha256));
      ms.append(dl);
      const bytes = fromBase64(m.data);
      const lvl = bytes && decodeLvl(bytes);
      if (!lvl) ms.append(el("p", "hint", "The map file could not be read as a map."));
      else {
        const fig = el("figure", "mz-map");
        const canvas = doc.createElement("canvas");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `The map: ${lvl.tiles.length} tiles`);
        if (drawLvl(canvas, lvl.tiles)) {
          fig.append(canvas, el("figcaption", "hint", `${lvl.tiles.length} tiles. Walls grey, doors yellow, safe zones green, goals blue, flags orange.`));
          ms.append(fig);
        }
      }
      if (bytes && globalThis.Blob && globalThis.URL && URL.createObjectURL) {
        const a = el("a", "btn btn-secondary btn-sm", "Download the map");
        a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
        urls.push(a.href);
        // A fixed name: the file name the zone sends is not trusted for the person's disk.
        a.download = `${arena}.lvl`;
        const acts = el("div", "acts");
        acts.append(a);
        ms.append(acts);
      }
    }
    body.append(ms);

    const fs = el("section", "set-sec");
    fs.append(el("h2", "h2", "Level files"));
    if (!files.ok) fs.append(el("p", "formmsg", zoneMessage(files)));
    else {
      const list = (files.data.ok && files.data.ok.files) || [];
      if (!list.length) fs.append(el("p", "hint", "This arena has no level files."));
      const ul = el("ul", "mz-files");
      for (const f of list) {
        ul.append(el("li", "", f.size == null ? `${f.name} · missing on the zone` : `${f.name} · ${sizeWords(f.size)}`));
      }
      if (list.length) fs.append(ul);
    }
    body.append(fs);
  }

  /** Puts `view` in the address without showing it again: the page already shows it (an Edit
      opened in place). A later Back or reload shows the same thing. */
  function setHash(view) {
    const h = routeHash(view);
    const v = parseRoute(h);
    shown = `${v.zone}/${v.arena}/${v.tab}/${v.add}/${v.update}/${v.manage}/${v.own}/${v.edit}/${v.zoneName || ""}/${v.mode || ""}`;
    const hist = env.history || globalThis.history;
    if (hist && typeof hist.replaceState === "function") hist.replaceState(null, "", h);
    else loc.hash = h;
  }

  (env.window || globalThis).addEventListener?.("hashchange", () => { route(); });
  root.classList.add("mz-on");
  load();
  return { load, route };
}
