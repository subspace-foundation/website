/* Add to my zone: the button on a feature's page (/features/<id>/), and on the page of a pack that
   a published feature carries. A signed-in zone owner picks one of their linked zones, and that
   zone's Features tab on My zones opens straight at the feature's Add (or Update): where it runs,
   its settings, the zone's check and the install with live progress, the same steps as My zones'
   own Add.

   site.js imports this module on a page that has [data-add-feature]. The page itself holds only the
   feature's id and name, so the static build never holds anything about a person; everything
   about the person's zones comes from the site service when the button is pressed:
   GET /api/me/zones and, per zone that could take it, GET /api/me/zones/<id>/catalogue
   (site-service docs/api.md). Text from a zone is only ever set as textContent. */

import { api, signInHref } from "./account.js";
import { zoneMessage, routeHash, ZONES_PATH } from "./zones.js";
import { cmpVersion, unmetWords } from "./zone-features.js";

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
    return out("installed", `Installed: version ${e.installed}.`);
  }
  if (e.runnable === false) {
    return out("cannot", e.reason || "It cannot run in this zone.", { reasons: (Array.isArray(e.unmet) ? e.unmet : []).map(unmetWords) });
  }
  const text = e.runnable === true ? "Ready. It can run here." : "Ready. The zone does not say what it can run, so it checks when you add it.";
  return out("ready", text, { href: `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "features", add: id })}`, action: "Add" });
}

/** A zone's own name from its zone_info answer, as My zones shows it; "" when it gave none. */
export function zoneName(info) {
  const n = info && info.ok && info.data && info.data.ok ? info.data.ok.name : "";
  return typeof n === "string" ? n.trim().slice(0, 64) : "";
}

/** The order zones are listed in: those that can take it first, then by id. */
const RANK = { ready: 0, update: 1, installed: 2 };
export function sortChoices(rows) {
  return rows.slice().sort((a, b) => (RANK[a.choice.kind] ?? 3) - (RANK[b.choice.kind] ?? 3)
    || String(a.zone.zone_id).localeCompare(String(b.zone.zone_id)));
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
    const rows = sortChoices(zones.map((z, i) => ({ zone: z, name: zoneName(infos[i]), choice: zoneChoice(z, cats[i], id) })));
    const ul = el("ul", "add-zone-list");
    for (const { zone, name: zn, choice } of rows) ul.append(row(zone, zn, choice));
    const head = el("p", "add-zone-head", `Add ${name} to:`);
    const parts = [head, ul];
    if (rows.some(({ choice }) => ["old", "scope", "unbound"].includes(choice.kind))) parts.push(guide());
    panel.replaceChildren(...parts);
    const ready = rows.filter(({ choice }) => choice.href && choice.kind !== "unbound").length;
    return `${rows.length === 1 ? "1 zone" : `${rows.length} zones`}, ${ready} ready.`;
  }

  function row(z, zn, c) {
    const li = el("li", `add-zone-row add-zone-${c.kind}`);
    li.dataset.zone = z.zone_id;
    li.dataset.kind = c.kind;
    const main = el("div", "add-zone-main");
    const label = zn || z.zone_id;
    const title = el("span", "add-zone-name", label);
    if (zn) title.append(el("span", "add-zone-id", z.zone_id));
    main.append(title, el("span", "add-zone-state", c.text));
    if (c.reasons.length) {
      const ul = el("ul", "add-zone-reasons");
      for (const t of c.reasons) ul.append(el("li", "", t));
      main.append(ul);
    }
    li.append(main);
    if (c.href) {
      const a = el("a", c.kind === "unbound" ? "btn btn-text btn-sm" : "btn btn-secondary btn-sm", c.action);
      a.href = c.href;
      a.setAttribute("aria-label", c.kind === "unbound" ? `Bind a player in ${label} on My zones` : `${c.action} in ${label}`);
      li.append(a);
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
