/* Add to my zone: the button on a bundle's page (/bundles/<id>/), and on the page of a pack that
   a published bundle carries. A signed-in player sees, for each linked zone, the arenas they own
   there and the ones they help in (list_my_arenas), each with one state: already has it, Add, not
   allowed (and why), or, after an Add, added or failed. Add puts the bundle in that arena from this
   page (install_arena_feature, website#327); a bundle with settings to place on the map opens the
   arena's Game mode tab at its Add instead. The zone's staff also see the whole-zone install,
   "Add to every arena in <zone> (staff)", which opens the zone's Bundles tab at the bundle's Add
   (or Update). Pressing the button again checks again; Close folds the list away.

   site.js imports this module on a page that has [data-add-feature]. The page itself holds only the
   feature's id and name, so the static build never holds anything about a person; everything
   about the person's zones comes from the site service when the button is pressed:
   GET /api/me/zones and, per zone that could take it, GET /api/me/zones/<id>/catalogue and the ops
   zone_info, list_my_arenas and arena_content (site-service docs/api.md). Text from a zone is only ever set as textContent. */

import { api, signInHref, bundleTerms } from "./account.js";
import { zoneMessage, routeHash, arenaPage, ZONES_PATH } from "./zones.js";
import { cmpVersion, unmetWords } from "./zone-features.js";
import { zoneHasOwnerFeatures, featuresMax, ownerList, ownerOf, ownerFields, needsPlacing } from "./zone-owner-features.js";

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
    return out("old", "Its server is too old for bundles. Update the zone's server to a version that installs bundles, then try again.");
  }
  if (hasScope(z) === false) {
    return out("scope", "The zone's operator needs to allow bundles on its link first.");
  }
  if (!bound(z)) return out("unbound", "You have no player bound here. Bind one on My zones first.", { href: ZONES_PATH, action: "My zones" });
  if (!cat) return out("error", "The zone was not asked.");
  if (!cat.ok || !cat.data) return out("error", catalogueMessage(cat));
  const d = cat.data;
  if (d.installed_known === false) {
    return out("denied", "The zone's staff haven't given you the right to add bundles.");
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
    return out("cannot", e.reason ? bundleTerms(e.reason) : "It cannot run in this zone.", { reasons: (Array.isArray(e.unmet) ? e.unmet : []).map(unmetWords) });
  }
  const text = e.runnable === true ? "Ready. It can run here." : "Ready. The zone does not say what it can run, so it checks when you add it.";
  return out("ready", text, { href: `${ZONES_PATH}${routeHash({ zone: z.zone_id, tab: "features", add: id })}`, action: "Add" });
}

/** The words for a catalogue that could not be read: the site's own wording for its codes. */
export function catalogueMessage(r) {
  if (r && r.error && r.error.code === "catalogue_off") {
    return "This site has no bundle catalogue yet, so it can't say what this zone can take.";
  }
  return zoneMessage(r);
}

/** What one of the player's arenas can do with the feature `id`: { kind, text, href, action }.
    `rec` is a list_my_arenas record; `content` its features (arena_content), or null when the zone
    didn't say; `policy` zone_info's `arenas`; `entry` the catalogue's entry, or null.
    `helping`: the player helps in this arena (a co-moderator) rather than owning it.
    kind: ready, setup, added, comod, closed, unlisted, staff, full. Every kind but ready and setup
    is one the player can't add to, and its text says why. Ready has `install` true when this page
    can add it itself (the catalogue gave a version and no setting needs placing on the map), with
    the Game mode tab's Add as its href either way; setup is ready with settings to place first, so
    it opens the tab. Added has an href to the tab, to edit what runs there. */
export function arenaChoice(zid, rec, content, policy, entry, id, helping = false) {
  const name = rec.name;
  const out = (kind, text, extra = {}) => ({ kind, text, href: "", action: "", install: false, ...extra });
  const own = (v) => arenaPage({ zone: zid, arena: name, tab: "mode", ...v });
  const have = Array.isArray(content) ? content : null;
  const there = have && have.find((f) => f && f.id === id);
  if (there) {
    const v = typeof there.version === "string" && there.version ? ` (${there.version})` : "";
    return out("added", `Already has it${v}.`, helping ? {} : { href: own({}), action: `Edit ${name}` });
  }
  if (helping) return out("comod", "Not allowed: you help in this arena, and only its owner adds bundles.");
  if (rec.state !== "active") return out("closed", "Not allowed: the arena isn't open, so nothing can be added to it.");
  if (!ownerList(policy).has(id)) return out("unlisted", "Not allowed: it isn't on this zone's list of bundles arena owners may add.");
  if (entry && !ownerOf(entry, entry.version)) return out("staff", "Not allowed: only the zone's staff add this one.");
  const max = featuresMax(policy);
  if (have && have.length >= max) {
    return out("full", `Not allowed: the arena is full. It has ${have.length} of the ${max} bundles the zone allows in one arena.`);
  }
  const href = own({ add: id });
  const fields = entry ? ownerFields(entry, entry.version) : null;
  if (fields && fields.fields.some(needsPlacing)) {
    return out("setup", "Ready, with settings to place on the map first.", { href, action: "Set it up" });
  }
  return out("ready", have ? "Ready." : "Ready. The zone checks when you add it.",
    { href, action: "Add", install: Boolean(entry && typeof entry.version === "string" && entry.version) });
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
  ...(row.arenas || []).map((a) => (["ready", "setup"].includes(a.choice.kind) ? 0 : a.choice.kind === "added" ? 2 : 3)));
export function sortChoices(rows) {
  return rows.slice().sort((a, b) => rankOf(a) - rankOf(b) || String(a.zone.zone_id).localeCompare(String(b.zone.zone_id)));
}

/** Whether the whole-zone install is shown for a zone: not where only staff could use it and the
    zone says this player isn't, or has no feature ops, while its arenas take owner features. */
export function showsZoneInstall(choice, ownerOn) {
  return !(ownerOn && ["denied", "old", "scope"].includes(choice.kind));
}

/** "Checked at 14:05": when the list was last read, in the visitor's own clock. */
export function checkedWords(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `Checked at ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}.`;
}

/** Wires up every [data-add-feature] in `doc`. `env` is for tests: { fetch, location, now }. */
export function mount(doc = document, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const now = env.now || (() => new Date());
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
    // Under a row of the Bundles list (website#328) the button is a small one.
    const inline = String(box.className).split(/\s+/).includes("add-zone-inline");
    const btn = el("button", inline ? "btn btn-secondary btn-sm add-zone-btn" : "btn btn-primary add-zone-btn", "Add to my zone");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    const panel = el("div", "add-zone-panel");
    panel.hidden = true;
    panel.id = `add-zone-panel-${++boxN}`;
    btn.setAttribute("aria-controls", panel.id);
    // Only a short status is read out ("Looking at your zones…", "3 zones"), never the whole list.
    // It is shown too, with when the list was read, so a second press visibly checks again.
    const status = el("p", "add-zone-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.hidden = true;
    const close = el("button", "btn btn-text btn-sm add-zone-close", "Close");
    close.type = "button";
    close.hidden = true;
    // The no-script line goes; an intro ("It comes with the bundle …") stays.
    const keep = Array.from(box.children).filter((c) => !String(c.className).split(/\s+/).includes("add-zone-nojs"));
    box.replaceChildren(...keep, btn, status, panel, close);
    let busy = false;
    close.addEventListener("click", () => {
      panel.hidden = true;
      close.hidden = true;
      status.hidden = true;
      btn.textContent = "Add to my zone";
      btn.setAttribute("aria-expanded", "false");
      btn.focus?.();
    });
    // The first press opens the list; every later press reads it again (website#327).
    btn.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      btn.disabled = true;
      panel.hidden = false;
      close.hidden = false;
      status.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      panel.replaceChildren(el("p", "hint", "Looking at your zones…"));
      status.textContent = "Looking at your zones…";
      try {
        status.textContent = `${checkedWords(now())} ${await pick(id, name, panel)}`;
      } finally {
        busy = false;
        btn.disabled = false;
        btn.textContent = "Check again";
      }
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
    const ready = rows.reduce((n, r) => n + (r.arenas || []).filter((a) => ["ready", "setup"].includes(a.choice.kind)).length
      + (["ready", "update"].includes(r.choice.kind) && showsZoneInstall(r.choice, !!r.arenas) ? 1 : 0), 0);
    const nArenas = rows.reduce((n, r) => n + (r.arenas || []).length, 0);
    const plural = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    return `${plural(rows.length, "zone")}, ${nArenas ? `${plural(nArenas, "arena")}, ` : ""}${ready} ready.`;
  }

  /** The player's arenas in zone `z` with what each can do, or null when the zone has no owner
      features (or can't be asked). */
  async function ownArenas(z, info, cat, id) {
    const i = info && info.ok && info.data && info.data.ok ? info.data.ok : null;
    if (!i || !zoneHasOwnerFeatures(Array.isArray(i.ops) ? i : z)) return null;
    const zid = encodeURIComponent(z.zone_id);
    const op = (o, args) => call(`/api/me/zones/${zid}/ops`, { method: "POST", body: args ? { op: o, args } : { op: o } });
    const my = await op("list_my_arenas");
    const ok = my && my.ok && my.data && my.data.ok ? my.data.ok : {};
    const named = (xs) => (Array.isArray(xs) ? xs.filter((r) => r && typeof r.name === "string") : []);
    // Your own arenas first, then the ones you help in (a co-moderator), which say why not.
    const recs = [...named(ok.arenas).map((r) => ({ ...r, helping: false })),
      ...named(ok.helping).map((r) => ({ ...r, helping: true }))];
    const entries = cat && cat.ok && cat.data && Array.isArray(cat.data.features) ? cat.data.features : [];
    const entry = entries.find((e) => e && e.id === id) || null;
    return Promise.all(recs.filter((r) => r.state !== "archived").map(async (rec) => {
      let content = null;
      if (rec.state === "active") {
        const r = await op("arena_content", { name: rec.name });
        content = r && r.ok && r.data && r.data.ok && Array.isArray(r.data.ok.features) ? r.data.ok.features : null;
      }
      return { rec, entry, choice: arenaChoice(z.zone_id, rec, content, i.arenas, entry, id, rec.helping) };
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
      for (const a of arenas) ul.append(arenaRow(z, label, a));
      if (!arenas.some((a) => !a.rec.helping)) {
        const p = el("li", "hint add-zone-none", "You own no arenas here. ");
        const a = el("a", "link", "Start an arena");
        a.href = arenaPage({ zone: z.zone_id });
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

  /** One arena's line: its name, its state, and what can be done. Add, where this page can, adds
      it here and the line then says added or failed. */
  function arenaRow(z, label, { rec, entry, choice }) {
    const ali = el("li", "add-zone-arena");
    ali.dataset.arena = rec.name;
    const m = el("div", "add-zone-main");
    const state = el("span", "add-zone-state");
    m.append(el("span", "add-zone-name", rec.name), state);
    ali.append(m);
    const show = (kind, text, act) => {
      ali.className = `add-zone-arena add-zone-${kind}`;
      ali.dataset.kind = kind;
      state.textContent = text;
      for (const old of ali.querySelectorAll(".add-zone-act")) old.remove();
      if (act) ali.append(act);
    };
    const link = (c) => {
      if (!c.href) return null;
      const a = el("a", "btn btn-secondary btn-sm add-zone-act", c.action);
      a.href = c.href;
      a.setAttribute("aria-label", c.kind === "ready" || c.kind === "setup"
        ? `${c.action === "Add" ? "Add" : c.action} to ${rec.name} in ${label}` : `${c.action} in ${label}`);
      return a;
    };
    const addButton = () => {
      const b = el("button", "btn btn-secondary btn-sm add-zone-act", "Add");
      b.type = "button";
      b.setAttribute("aria-label", `Add to ${rec.name} in ${label}`);
      b.addEventListener("click", () => install(b));
      return b;
    };
    async function install(b) {
      b.disabled = true;
      show("adding", "Adding… The zone fetches the bundle, checks it and starts it, which can take a minute.", null);
      const zid = encodeURIComponent(z.zone_id);
      const r = await call(`/api/me/zones/${zid}/ops`, {
        method: "POST", body: { op: "install_arena_feature", args: { name: rec.name, id: entry.id, version: entry.version } },
      });
      if (r && r.ok) {
        const f = r.data && r.data.ok && r.data.ok.feature;
        const v = f && typeof f.version === "string" ? f.version : entry.version;
        show("added", `Added (${v}). Players get it when they next enter the arena.`,
          link({ kind: "added", href: arenaPage({ zone: z.zone_id, arena: rec.name, tab: "mode" }), action: `Edit ${rec.name}` }));
      } else {
        show("failed", `Failed: ${zoneMessage(r)}`, addButton());
      }
    }
    show(choice.kind, choice.text, choice.install ? addButton() : link(choice));
    return ali;
  }

  function guide() {
    const p = el("p", "hint add-zone-guide", "My zones explains how to link a zone and bind a player: ");
    const a = el("a", "link", "My zones");
    a.href = LINK_GUIDE;
    p.append(a, ".");
    return p;
  }
}
