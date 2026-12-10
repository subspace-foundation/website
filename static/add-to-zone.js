/* Add to my zone: the button on a feature's page (/features/<id>/), and on the page of a pack that
   a published feature carries. A signed-in player sees, for each linked zone, the arenas they own
   there (list_my_arenas), each with whether the feature can go in it; Add opens that arena's editors
   on My zones at the feature's Add (Owned arenas). The zone's staff also see the whole-zone install,
   "Add to every arena in <zone> (staff)", which opens the zone's Features tab at the feature's Add
   (or Update), the same steps as My zones' own Add. Where the feature is in already, Edit opens it.

   site.js imports this module on a page that has [data-add-feature]. The page itself holds only the
   feature's id and name, so the static build never holds anything about a person; everything
   about the person's zones comes from the site service when the button is pressed:
   GET /api/me/zones and, per zone that could take it, GET /api/me/zones/<id>/catalogue and the ops
   zone_info, list_my_arenas and arena_content (site-service docs/api.md). Text from a zone is only ever set as textContent. */

import { api, signInHref } from "./account.js";
import { zoneMessage, routeHash, ZONES_PATH } from "./zones.js";
import { cmpVersion, unmetWords } from "./zone-features.js";
import { zoneHasOwnerFeatures, featuresMax, ownerList, ownerOf } from "./zone-owner-features.js";

/** The zone link op that says a zone's server knows the feature ops (spec zone-link 0.2.0). */
const FEATURE_OP = "install_feature";

/** Where linking a zone and binding a player are explained: My zones' own sections. */
export const LINK_GUIDE = `${ZONES_PATH}`;

/** Whether a zone is worth asking for its catalogue: online, with feature ops, the features scope
    and a player of this account bound in it. Otherwise the answer is known already. */
export function needsCatalogue(z) {
  return Boolean(z && z.online && hasFeatureOps(z) !== false && hasScope(z) !== false && bound(z));
}

const hasFeatureOps = (z) => (Array.isArray(z.ops) ? z.ops.includes(FEATURE_OP) : null);
const hasScope = (z) => (Array.isArray(z.scopes) ? z.scopes.includes("features") : null);
const bound = (z) => Array.isArray(z.bindings) && z.bindings.length > 0;

/** What one zone can do with the feature `id`: { kind, text, reasons, href, action }.
    `cat` is the zone's catalogue answer (from api()), or null when it was not asked.
    kind: ready, update, installed, offline, old, scope, unbound, denied, blocked, cannot, missing,
    error. Only ready and update have an href: the zone's Features tab, opened at the feature. */
export function zoneChoice(z, cat, id) {
  const out = (kind, text, extra = {}) => ({ kind, text, reasons: [], href: "", action: "", ...extra });
  if (!z.online) return out("offline", "Offline. The zone reconnects to the site on its own; try again later.");
  if (hasFeatureOps(z) === false) {
    return out("old", "Its server is too old for features. Update the zone's server to a version that installs features, then try again.");
  }
  if (hasScope(z) === false) {
    return out("scope", "The zone's operator needs to allow features on its link first.");
  }
  if (!bound(z)) return out("unbound", "You have no player bound here. Bind one on My zones first.", { href: ZONES_PATH, action: "My zones" });
  if (!cat) return out("error", "The zone was not asked.");
  if (!cat.ok || !cat.data) return out("error", zoneMessage(cat));
  const d = cat.data;
  if (d.installed_known === false) {
    return out("denied", "The zone's staff haven't given you the right to add features.");
  }
  if (d.blocked) {
    return out("blocked", "The zone is blocked: a change could not be undone. Its operator has to repair it on the server first.");
  }
  const e = (Array.isArray(d.features) ? d.features : []).find((x) => x && x.id === id);
  if (!e) return out("missing", "This zone's catalogue does not list it yet. Try again in a few minutes.");
  if (e.installed) {
    if (cmpVersion(e.version, e.installed) > 0) {
      return out("update", `Version ${e.installed} is installed. ${e.version} is newer.`, {
        href: `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "features", update: id })}`, action: `Update to ${e.version}`,
      });
    }
    return out("installed", `Installed in the zone: version ${e.installed}.`, {
      href: `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "features", manage: id })}`, action: "Edit",
    });
  }
  if (e.runnable === false) {
    return out("cannot", e.reason || "It cannot run in this zone.", { reasons: (Array.isArray(e.unmet) ? e.unmet : []).map(unmetWords) });
  }
  const text = e.runnable === true ? "Ready. It can run here." : "Ready. The zone does not say what it can run, so it checks when you add it.";
  return out("ready", text, { href: `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "features", add: id })}`, action: "Add" });
}

/** What one of the player's arenas can do with the feature `id`: { kind, text, href, action }.
    `rec` is a list_my_arenas record; `content` its features (arena_content), or null when the zone
    didn't say; `policy` zone_info's `arenas`; `entry` the catalogue's entry, or null.
    kind: ready, added, closed, unlisted, staff, full. Ready and added have an href: the arena's
    editors on My zones, at the feature's Add, or at its Features part to edit it. */
export function arenaChoice(zid, rec, content, policy, entry, id) {
  const name = rec.name;
  const out = (kind, text, extra = {}) => ({ kind, text, href: "", action: "", ...extra });
  const own = (v) => `${ZONES_PATH}${routeHash({ zone: zid, tab: "owned", own: name, ...v })}`;
  if (rec.state !== "active") return out("closed", "The arena isn't open, so nothing can be added to it.");
  const have = Array.isArray(content) ? content : null;
  if (have && have.some((f) => f && f.id === id)) {
    return out("added", "Added already.", { href: own({ edit: "features" }), action: `Edit ${name}` });
  }
  if (!ownerList(policy).has(id)) return out("unlisted", "Not on this zone's list of features arena owners may add.");
  if (entry && !ownerOf(entry, entry.version)) return out("staff", "Only the zone's staff add this one.");
  const max = featuresMax(policy);
  if (have && have.length >= max) {
    return out("full", `The arena is full: it has ${have.length} of the ${max} features the zone allows in one arena.`);
  }
  return out("ready", have ? "Ready." : "Ready. The zone checks when you add it.", { href: own({ add: id }), action: "Add" });
}

/** A zone's own name from its zone_info answer, as My zones shows it; "" when it gave none. */
export function zoneName(info) {
  const n = info && info.ok && info.data && info.data.ok ? info.data.ok.name : "";
  return typeof n === "string" ? n.trim().slice(0, 64) : "";
}

/** The order zones are listed in: those with an arena or the zone that can take it first, then by
    id. A row's `arenas` are its { rec, choice }, when the zone has owner features. */
const RANK = { ready: 0, update: 1, installed: 2 };
const rankOf = (row) => Math.min(RANK[row.choice.kind] ?? 3,
  ...(row.arenas || []).map((a) => (a.choice.kind === "ready" ? 0 : a.choice.kind === "added" ? 2 : 3)));
export function sortChoices(rows) {
  return rows.slice().sort((a, b) => rankOf(a) - rankOf(b) || String(a.zone.zone_id).localeCompare(String(b.zone.zone_id)));
}

/** Whether the whole-zone install is shown for a zone: not where only staff could use it and the
    zone says this player isn't, or has no feature ops, while its arenas take owner features. */
export function showsZoneInstall(choice, ownerOn) {
  return !(ownerOn && ["denied", "old", "scope"].includes(choice.kind));
}

/** Wires up every [data-add-feature] in `doc`. `env` is for tests: { fetch, location }. */
export function mount(doc = document, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const call = (path, opts = {}) => api(path, opts, fetchImpl);
  let boxN = 0;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const boxes = doc.querySelectorAll("[data-add-feature]");
  for (const box of boxes) wire(box);
  return boxes.length;

  function wire(box) {
    const id = box.dataset.addFeature;
    const name = box.dataset.name || id;
    const btn = el("button", "btn btn-primary add-zone-btn", "Add to my zone");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    const panel = el("div", "add-zone-panel");
    panel.hidden = true;
    panel.id = `add-zone-panel-${++boxN}`;
    btn.setAttribute("aria-controls", panel.id);
    // Only a short status is read out ("Looking at your zones…", "3 zones"), never the whole list.
    const status = el("p", "sr-only add-zone-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    // The no-script line goes; an intro ("It comes with the feature …") stays.
    const keep = Array.from(box.children).filter((c) => !String(c.className).split(/\s+/).includes("add-zone-nojs"));
    box.replaceChildren(...keep, btn, status, panel);
    let busy = false;
    btn.addEventListener("click", async () => {
      if (!panel.hidden) { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); return; }
      if (busy) return;
      busy = true;
      btn.disabled = true;
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      panel.replaceChildren(el("p", "hint", "Looking at your zones…"));
      status.textContent = "Looking at your zones…";
      try { status.textContent = await pick(id, name, panel); } finally { busy = false; btn.disabled = false; }
    });
  }

  async function pick(id, name, panel) {
    const r = await call("/api/me/zones");
    if (r.error && r.error.code === "not_signed_in") {
      const p = el("p", "add-zone-msg", `Sign in to add ${name} to one of your zones. `);
      const a = el("a", "link", "Sign in");
      a.href = signInHref(String(loc.href));
      p.append(a);
      panel.replaceChildren(p);
      return "Sign in first.";
    }
    if (!r.ok || !r.data || !Array.isArray(r.data.zones)) {
      const text = zoneMessage(r);
      panel.replaceChildren(el("p", "formmsg", text));
      return text;
    }
    const zones = r.data.zones.filter((z) => z && typeof z.zone_id === "string");
    if (!zones.length) {
      const p = el("p", "add-zone-msg", "You have no linked zones yet. A zone is linked from My zones, with a code its operator types in the zone. ");
      const a = el("a", "link", "Go to My zones");
      a.href = ZONES_PATH;
      p.append(a);
      panel.replaceChildren(p, guide());
      return "No linked zones.";
    }
    const zid = (z) => encodeURIComponent(z.zone_id);
    // Each zone's own name, as My zones shows it, from zones that can answer (online, a player bound).
    const [cats, infos] = await Promise.all([
      Promise.all(zones.map((z) => (needsCatalogue(z) ? call(`/api/me/zones/${zid(z)}/catalogue`) : null))),
      Promise.all(zones.map((z) => (z.online && bound(z)
        ? call(`/api/me/zones/${zid(z)}/ops`, { method: "POST", body: { op: "zone_info" } }) : null))),
    ]);
    // The player's own arenas, where the zone has owner features: each with what is in it.
    const arenas = await Promise.all(zones.map((z, i) => ownArenas(z, infos[i], cats[i], id)));
    const rows = sortChoices(zones.map((z, i) => ({ zone: z, name: zoneName(infos[i]), choice: zoneChoice(z, cats[i], id), arenas: arenas[i] })));
    const ul = el("ul", "add-zone-list");
    for (const r of rows) ul.append(row(r.zone, r.name, r.choice, r.arenas));
    const head = el("p", "add-zone-head", `Add ${name} to:`);
    const parts = [head, ul];
    if (rows.some(({ choice, arenas: a }) => (choice.kind === "unbound" || (!a && ["old", "scope"].includes(choice.kind))))) parts.push(guide());
    panel.replaceChildren(...parts);
    const ready = rows.reduce((n, r) => n + (r.arenas || []).filter((a) => a.choice.kind === "ready").length
      + (["ready", "update"].includes(r.choice.kind) && showsZoneInstall(r.choice, !!r.arenas) ? 1 : 0), 0);
    return `${rows.length === 1 ? "1 zone" : `${rows.length} zones`}, ${ready} ready.`;
  }

  /** The player's arenas in zone `z` with what each can do, or null when the zone has no owner
      features (or can't be asked). */
  async function ownArenas(z, info, cat, id) {
    const i = info && info.ok && info.data && info.data.ok ? info.data.ok : null;
    if (!i || !zoneHasOwnerFeatures(Array.isArray(i.ops) ? i : z)) return null;
    const zid = encodeURIComponent(z.zone_id);
    const op = (o, args) => call(`/api/me/zones/${zid}/ops`, { method: "POST", body: args ? { op: o, args } : { op: o } });
    const my = await op("list_my_arenas");
    const recs = my && my.ok && my.data && my.data.ok && Array.isArray(my.data.ok.arenas)
      ? my.data.ok.arenas.filter((r) => r && typeof r.name === "string") : [];
    const entries = cat && cat.ok && cat.data && Array.isArray(cat.data.features) ? cat.data.features : [];
    const entry = entries.find((e) => e && e.id === id) || null;
    return Promise.all(recs.filter((r) => r.state !== "archived").map(async (rec) => {
      let content = null;
      if (rec.state === "active") {
        const r = await op("arena_content", { name: rec.name });
        content = r && r.ok && r.data && r.data.ok && Array.isArray(r.data.ok.features) ? r.data.ok.features : null;
      }
      return { rec, choice: arenaChoice(z.zone_id, rec, content, i.arenas, entry, id) };
    }));
  }

  function row(z, zn, c, arenas) {
    const li = el("li", `add-zone-row add-zone-${c.kind}`);
    li.dataset.zone = z.zone_id;
    li.dataset.kind = c.kind;
    const main = el("div", "add-zone-main");
    const label = zn || z.zone_id;
    const title = el("span", "add-zone-name", label);
    if (zn) title.append(el("span", "add-zone-id", z.zone_id));
    main.append(title);
    li.append(main);
    if (arenas) {
      // Your arenas first: where a game mode usually goes.
      const ul = el("ul", "add-zone-arenas");
      for (const { rec, choice } of arenas) {
        const ali = el("li", `add-zone-arena add-zone-${choice.kind}`);
        ali.dataset.arena = rec.name;
        ali.dataset.kind = choice.kind;
        const m = el("div", "add-zone-main");
        m.append(el("span", "add-zone-name", rec.name), el("span", "add-zone-state", choice.text));
        ali.append(m);
        if (choice.href) {
          const a = el("a", "btn btn-secondary btn-sm", choice.action);
          a.href = choice.href;
          a.setAttribute("aria-label", choice.kind === "ready" ? `Add to ${rec.name} in ${label}` : `${choice.action} in ${label}`);
          ali.append(a);
        }
        ul.append(ali);
      }
      if (!arenas.length) {
        const p = el("li", "hint add-zone-none", "You own no arenas here. ");
        const a = el("a", "link", "Start an arena");
        a.href = `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "owned" })}`;
        p.append(a);
        ul.append(p);
      }
      main.append(ul);
    }
    if (!showsZoneInstall(c, !!arenas)) return li;
    const staffRow = c.kind === "ready" || c.kind === "update" || c.kind === "installed";
    const zoneBox = el("div", staffRow ? "add-zone-whole" : "add-zone-zone");
    zoneBox.append(el("span", "add-zone-state", c.text));
    if (c.reasons.length) {
      const ul = el("ul", "add-zone-reasons");
      for (const t of c.reasons) ul.append(el("li", "", t));
      zoneBox.append(ul);
    }
    main.append(zoneBox);
    if (c.href) {
      const words = c.kind === "ready" ? `Add to every arena in ${label} (staff)`
        : c.kind === "update" ? `${c.action} (staff)` : c.kind === "installed" ? `Edit in ${label} (staff)` : c.action;
      const a = el("a", c.kind === "unbound" ? "btn btn-text btn-sm" : "btn btn-secondary btn-sm", words);
      a.href = c.href;
      a.setAttribute("aria-label", c.kind === "unbound" ? `Bind a player in ${label} on My zones`
        : c.kind === "update" ? `${c.action} in ${label} (staff)` : words);
      if (staffRow) zoneBox.append(a); else li.append(a);
    }
    return li;
  }

  function guide() {
    const p = el("p", "hint add-zone-guide", "My zones explains how to link a zone and bind a player: ");
    const a = el("a", "link", "My zones");
    a.href = LINK_GUIDE;
    p.append(a, ".");
    return p;
  }
}
