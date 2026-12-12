/* My zones (/zones/): link a zone to this site, bind a player, see linked zones, a zone's arenas,
   its bundles and its arena requests, through the zone link. Each arena has its own page on My
   arenas (my-arenas.js): the zone's Arenas table links there, and the older addresses of an arena's
   views here (oldRoute) go there.
   site.js imports this module on the page that has [data-zones]; nothing else loads it.

   It talks to the site service under /api/me/ (site-service docs/api.md, "The zone link"). Every
   read of a zone is a request the site relays to the zone, which checks it against its own staff
   groups, so what a person may see is the zone's decision, not this page's.
   Text that comes from a zone (names, settings, file names) is only ever set as textContent. */

import { api, messageFor, forgetPilot, dateWords, PATHS, bundleTerms } from "./account.js";
import { showFeatures } from "./zone-features.js";
import { showArenas } from "./zone-arenas.js";

export const ZONES_PATH = "/zones/";
/** One page per arena, for every arena a player may change (my-arenas.js). */
export const MY_ARENAS_PATH = "/my-arenas/";
/** How long a code works, in minutes (site-service CODE_SECONDS). */
export const CODE_MINUTES = 10;
/** The public page of a zone's owned arenas and arena log. */
export const ARENAS_PATH = "/arenas/";

/* ------------------------------------------------------------ pure parts */

/** A feature id as feature.toml has it (spec feature-bundle), for "&add=" and "&update=". */
const FEATURE_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;
/** An Armory item's id (site-service: 16 base64url characters), for "&mode=". */
const ARMORY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The view a hash names: "#zone=z1" → the zone's Arenas tab; "&tab=features" its Bundles tab, where
    "&add=<feature id>" (or "&update=", "&manage=") opens that feature's Add (or Update, or its
    settings) at once, as the Add to my zone button on a feature's page asks; "&tab=requests" its
    Arena requests tab. "#zone-name=Wormhole" names a zone by the name it gives itself, for links that
    cannot know its id: the page finds which of your zones it is, and keeps the rest of the hash.
    An arena's own views are on My arenas: oldRoute says where an older address goes. */
export function parseRoute(hash) {
  const none = { zone: "", arena: "", tab: "", add: "", update: "", manage: "" };
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return none; }
  const zone = /^[A-Za-z0-9_-]{1,64}$/.test(p.get("zone") || "") ? p.get("zone") : "";
  const named = (p.get("zone-name") || "").trim();
  const zoneName = !zone && named && named.length <= 64 && !/[\u0000-\u001f]/.test(named) ? named : "";
  const tab = (zone || zoneName) && ["features", "requests"].includes(p.get("tab")) ? p.get("tab") : "";
  const fid = (k) => (FEATURE_ID.test(p.get(k) || "") ? p.get(k) : "");
  const add = tab === "features" ? fid("add") : "";
  const update = tab === "features" && !add ? fid("update") : "";
  const manage = tab === "features" && !add && !update ? fid("manage") : "";
  const view = { ...none, zone, tab, add, update, manage };
  return zoneName ? { ...view, zoneName } : view;
}

/** The address of an arena's page, or of the My arenas list (perhaps of one zone):
    { zone | zoneName, arena, tab, add, mode }. The Overview tab is left out. */
export function arenaPage({ zone = "", zoneName = "", arena = "", tab = "", add = "", mode = "" } = {}) {
  const p = new URLSearchParams();
  if (zone) p.set("zone", zone);
  else if (zoneName) p.set("zone-name", zoneName);
  else return MY_ARENAS_PATH;
  if (arena) p.set("arena", arena);
  if (tab && tab !== "overview" && !(arena && add)) p.set("tab", tab);
  if (add) { p.set("add", add); if (mode) p.set("mode", mode); }
  return `${MY_ARENAS_PATH}#${p}`;
}

/** Where an older My zones address goes now, or "" for one this page still shows. An arena's views
    ("#zone=Z&arena=A", the Owned arenas tab's editors, its saved-mode links, the Bots tab) are on My
    arenas; the Owned arenas tab itself is the Arena requests tab. */
export function oldRoute(hash) {
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return ""; }
  const zone = /^[A-Za-z0-9_-]{1,64}$/.test(p.get("zone") || "") ? p.get("zone") : "";
  const named = (p.get("zone-name") || "").trim();
  const zoneName = !zone && named && named.length <= 64 && !/[\u0000-\u001f]/.test(named) ? named : "";
  if (!zone && !zoneName) return "";
  const where = zone ? { zone } : { zoneName };
  const tab = p.get("tab") || "";
  const arena = /^[A-Za-z0-9-]{1,15}$/.test(p.get("arena") || "") ? p.get("arena").toLowerCase() : "";
  const add = FEATURE_ID.test(p.get("add") || "") ? p.get("add") : "";
  const mode = add && ARMORY_ID.test(p.get("mode") || "") ? p.get("mode") : "";
  if (tab === "owned") {
    if (arena) {
      const features = p.get("edit") === "features" || !!mode;
      return arenaPage({ ...where, arena, tab: features ? "mode" : "", add: features ? add : "", mode: features ? mode : "" });
    }
    if (mode) return arenaPage({ ...where, add, mode });
    return zone ? `${ZONES_PATH}#${new URLSearchParams({ zone, tab: "requests" })}` : arenaPage(where);
  }
  if (tab === "bots") return arenaPage({ ...where, tab: "bots" });
  if (arena && zone && !tab) return arenaPage({ zone, arena });
  return "";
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
export function routeHash({ zone = "", zoneName = "", tab = "", add = "", update = "", manage = "" } = {}) {
  if (!zone && !zoneName) return "";
  const p = new URLSearchParams(zone ? { zone } : { "zone-name": zoneName });
  if (tab === "features") {
    p.set("tab", tab);
    if (add) p.set("add", add);
    else if (update) p.set("update", update);
    else if (manage) p.set("manage", manage);
  } else if (tab === "requests") p.set("tab", tab);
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

/** The sentence for a failed zone request. The zone's own words are used when it gave a reason,
    put in the site's words (bundleTerms); the zone codes that only bundles have get the site's own
    sentences, as do busy and the per-arena bundle limits. */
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
      const d = r.data && r.data.error && r.data.error.detail && typeof r.data.error.detail === "object" ? r.data.error.detail : {};
      if (z === "limit_reached" && d.limit === "features") return "The arena has as many bundles as the zone allows. Remove one first.";
      if (z === "limit_reached" && d.limit === "arenas") return "This bundle runs in as many arenas as the zone allows.";
      const fallback = {
        forbidden: "The zone does not let your player see this. Its staff list decides who may.",
        scope_denied: "The zone does not allow this through the link.",
        not_found: "The zone has no such arena.",
        unknown_binding: "The zone no longer knows your binding. Get a bind code above and bind again.",
        too_large: "That is too large for the zone to send.",
        busy: "The zone is still finishing another change. Try again in a moment.",
        already_installed: "The zone has this bundle installed already.",
        not_installed: "The zone does not have this bundle installed.",
        in_use: "Another bundle the zone runs needs this one, so it can't be removed.",
        wrong_version: "The zone runs another version of this bundle. Its staff update it; try again once they have.",
      }[z];
      return fallback || (r.error.message ? `The zone said: ${bundleTerms(r.error.message)}` : "The zone refused the request.");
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
    // An older address (an arena's view, the Owned arenas tab, the Bots tab) goes where it lives now.
    const go = oldRoute(loc.hash);
    if (go) {
      if (typeof loc.replace === "function") loc.replace(go);
      else loc.assign(go);
      if (!go.startsWith(MY_ARENAS_PATH)) route();
      return;
    }
    const want = parseRoute(loc.hash);
    const { zone, tab, add, update, manage, zoneName } = want;
    const key = `${zone}/${tab}/${add}/${update}/${manage}/${zoneName || ""}`;
    if (key === shown) return;
    shown = key;
    const mine = ++seq;
    const left = () => mine !== seq;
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
      t.replaceChildren(name || zone);
      if (name) t.append(el("span", "mz-title-id", zone));
      back.textContent = "Back to My zones";
    };
    title(zoneNames.get(zone) || "");
    back.href = ZONES_PATH;
    const vstate = $("#zone-state");
    body.replaceChildren();
    if (!z) { say(vstate, loaded ? "You have no zone with that id." : loadError || "Your zones are still loading…"); return; }
    say(vstate, `Asking ${zone}…`, "info");
    const info = await ask(z.zone_id, "zone_info");
    if (left() || !info) return;
    const name = info.ok && info.data.ok && typeof info.data.ok.name === "string" ? info.data.ok.name.trim().slice(0, 64) : "";
    if (name) zoneNames.set(zone, name);
    title(name);
    const scopes = info.ok && info.data.ok && Array.isArray(info.data.ok.scopes) ? info.data.ok.scopes : z.scopes || [];
    const owned = scopes.includes("arenas");
    body.append(tabs(z.zone_id, tab, owned));
    if (tab === "requests") {
      if (!owned) { say(vstate, "This zone does not let players ask for arenas through the site."); return; }
      if (!info.ok) { say(vstate, zoneMessage(info)); return; }
      await showArenas(z, body, { doc, el, say, ask, zoneMessage, left, vstate, info, fetchImpl });
    } else if (tab === "features") {
      await showFeatures(z, body, { doc, el, say, ask, call, fetchImpl, common, zoneMessage, left, vstate, open: { add, update, manage } });
    } else {
      await showZone(z, info, body, vstate, left);
    }
  }

  /** The zone's views: its arenas, its bundles, and (when it allows owned arenas) arena requests.
      An arena's own views, bots included, are on My arenas. */
  function tabs(zoneId, tab, owned) {
    const nav = el("nav", "mz-tabs");
    nav.setAttribute("aria-label", "This zone");
    const views = [["", "Arenas"], ["features", "Bundles"]];
    if (owned) views.push(["requests", "Arena requests"]);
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
      // Each arena's page on My arenas, which says what the player may do there.
      if (/^[A-Za-z0-9-]{1,15}$/.test(String(a.name))) {
        const link = el("a", "", a.name);
        link.href = arenaPage({ zone: z.zone_id, arena: a.name.toLowerCase() });
        name.append(link);
      } else name.textContent = a.name;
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

  (env.window || globalThis).addEventListener?.("hashchange", () => { route(); });
  root.classList.add("mz-on");
  load();
  return { load, route };
}
