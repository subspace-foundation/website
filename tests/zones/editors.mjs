// The owner editors (static/zone-owner.js) on their own, as an arena's page on My arenas shows them,
// for the tests of their parts: asks the zone's zone_info for its policy, then fills a box.
import { El, tick } from "./dom.mjs";
import { api } from "../../static/account.js";
import { zoneMessage } from "../../static/zones.js";
import { showOwnerEditors } from "../../static/zone-owner.js";
import { zoneHasOwnerFeatures } from "../../static/zone-owner-features.js";

/** The editors of `arena` in zone `zid` (all parts, or `parts`), for an owner or (`comod`) a
    co-moderator, against `fetch`. Returns the box, class ow-editors, once it has settled. */
export async function ownerEditors(fetch, zid, { arena = "duel-pit", comod = false, parts, settle = 60, random, rights } = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { if (!node) return; node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const ask = (z, op, args = {}) => api(`/api/me/zones/${encodeURIComponent(z)}/ops`, { method: "POST", body: { op, args } }, fetch);
  const info = await ask(zid, "zone_info");
  const i = info && info.ok && info.data && info.data.ok ? info.data.ok : {};
  const box = el("div", "ow-editors");
  const top = el("body");
  top.append(box);
  doc.querySelector = (s) => top.querySelector(s);
  await showOwnerEditors(arena, box, { el, say, ask, zoneMessage, left: () => false, policy: i.arenas || null, fetchImpl: fetch, zid, comod, features: zoneHasOwnerFeatures(i), parts, ...(random ? { random } : {}), ...(rights ? { rights } : {}) });
  for (let n = 0; n < settle; n++) await tick();
  return box;
}

/** The bots part (static/zone-bots.js) on its own, as an arena's Bots tab on My arenas shows it
    before it opens on the arena: a stand-in for the page with #zone-body (the part) and
    #zone-state (what it says), once it has settled. */
export async function botsPart(fetch, zid, { settle = 60 } = {}) {
  const { showBots } = await import("../../static/zone-bots.js");
  const { fromBase64 } = await import("../../static/zones.js");
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { if (!node) return; node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const ask = (z, op, args = {}) => api(`/api/me/zones/${encodeURIComponent(z)}/ops`, { method: "POST", body: { op, args } }, fetch);
  const root = el("div");
  const vstate = el("p");
  vstate.id = "zone-state";
  const body = el("div");
  body.id = "zone-body";
  root.append(vstate, body);
  doc.querySelector = (s) => root.querySelector(s);
  const info = await ask(zid, "zone_info");
  const zones = await api("/api/me/zones", {}, fetch);
  const z = (zones.ok && zones.data && zones.data.zones || []).find((x) => x.zone_id === zid) || { zone_id: zid, bindings: [] };
  await showBots(z, body, { doc, el, say, ask, zoneMessage, left: () => false, vstate, info, fromBase64 });
  for (let n = 0; n < settle; n++) await tick();
  return root;
}
