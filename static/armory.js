/* My Armory (/armory/): this site's own sections of it (armory-files.js SECTIONS): tilesets, maps
   and game modes, a section at a time, picked from the nav or the address's #hash.

   Game modes: see them, rename,
   delete and download them, import a mode file, and open one in the game mode wizard on My zones.
   Share one in the Foundry (/foundry/), update the shared copy, or stop sharing it; a shared one
   shows its state, and one staff took down says why.
   site.js imports this module on the page that has [data-armory]; nothing else loads it.

   It talks to the site service through armory-api.js (site-service docs/api.md, "Armory"), and reads
   the account (/api/me, for its pilot names) and its zones (/api/me/zones, for where a mode opens).
   Nothing in the Armory is public. Text from the service is only ever set as textContent.

   Hosted (website#333): My Armory is the maintainer's Dare zone Armory, ported (static/armory/). This
   module runs only its Tilesets, Maps and Game modes sections there, in [data-armory][data-hosted]: it draws no
   nav of its own (the Dare page's picks the section, through window.FoundationArmory.show), leaves a
   signed-out visitor to the Dare page's own sign-in note, and says when its lists change with a
   "foundation-armory-changed" event, so the Dare nav's counts follow. */

import { api, messageFor, forgetPilot, dateWords, PATHS } from "./account.js";
import { armory, armoryMessage, readModeFile, modeFile, LIMITS } from "./armory-api.js";
import { mountFiles, RENAME_FILES, SECTIONS, sectionOf, sectionNamed } from "./armory-files.js";
import { isEditorMode } from "./gamemode-armory.js";

export const ARMORY_PATH = "/armory/";
export const ZONES_PATH = "/zones/";
export const MY_ARENAS_PATH = "/my-arenas/";
export const FOUNDRY_PATH = "/foundry/";

/** A Foundry item's own address on the Foundry page. */
export const foundryHref = (fid) => `${FOUNDRY_PATH}#${new URLSearchParams({ item: fid })}`;

/** Where Add to an arena goes on My arenas, in zone `zone`: the game mode wizard on an arena's Game
    mode tab, which fills itself in from the mode's Armory id (`mode`). It opens your one open arena
    there, or asks which. Never the zone-wide Bundles tab: a saved mode is an arena owner's setup. */
export function modeHref(zone, item) {
  const p = new URLSearchParams({ zone, add: item.feature.id, mode: item.id });
  return `${MY_ARENAS_PATH}#${p.toString()}`;
}

/** A zone as the picker names it: its id, and the player you have bound there. */
export function zoneWords(z) {
  const b = Array.isArray(z.bindings) && z.bindings[0] ? ` (as ${z.bindings[0].name})` : "";
  return `${z.owner ? "Your zone" : "Zone"} ${z.zone_id}${b}${z.online ? "" : ", offline"}`;
}

/** What a card says under the name: who made it, for which feature, and when it changed. */
export function itemWords(item) {
  const f = isEditorMode(item) ? "made in the game mode editor" : item.feature ? `for ${item.feature.id} ${item.feature.version}` : "";
  return [`Made by ${item.made_by}`, f, `changed ${dateWords(item.updated_at)}`].filter(Boolean).join(" · ");
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-armory]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const store = env.store;
  const client = armory(fetchImpl);
  const call = (path, opts) => api(path, opts, fetchImpl);
  /** Saves `file` ({ name, text }) on the visitor's computer. */
  const download = env.download || ((file) => {
    const url = URL.createObjectURL(new Blob([file.bytes || file.text], { type: file.type || "application/json" }));
    const a = doc.createElement("a");
    a.href = url;
    a.download = file.name;
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  /** The text of a file the visitor picked. */
  const readFile = env.readFile || ((file) => file.text());
  /** The bytes of a file the visitor picked. */
  const readBytes = env.readBytes || (async (file) => new Uint8Array(await file.arrayBuffer()));
  const $ = (s) => root.querySelector(s);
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

  const state = $("#armory-state");
  const home = $("#armory-home");
  const list = $("#modes-list");
  const empty = $("#modes-empty");
  const count = $("#modes-count");
  const msg = $("#modes-msg");
  const pick = $("#am-zone-pick");
  const noZones = $("#am-nozones");
  const file = $("#am-file");
  const importMsg = $("#import-msg");
  let items = [];
  let names = [];
  let zones = [];
  let limits = LIMITS;

  const hosted = root.dataset.hosted !== undefined;
  function signedOut() {
    forgetPilot(store, doc);
    if (hosted) return; // the Dare page says to sign in
    loc.assign(`${PATHS.signIn}?next=${encodeURIComponent(ARMORY_PATH)}`);
  }
  /** True when the caller should stop (signed out). */
  const out = (r) => {
    if (r.error && r.error.code === "not_signed_in") { signedOut(); return true; }
    return false;
  };

  const zone = () => zones.find((z) => z.zone_id === (pick ? pick.value : "")) || zones[0] || null;

  function render() {
    count.textContent = `${items.length} of ${limits.modes}`;
    empty.hidden = items.length > 0;
    list.replaceChildren(...items.map(card));
    if (nav) drawNav();
  }

  function card(item) {
    const li = el("li", "am-card");
    li.dataset.item = item.id;
    const head = el("h3", "am-name", item.name);
    const meta = el("p", "am-meta", itemWords(item));
    const acts = el("div", "acts am-acts");
    const z = zone();
    if (z) {
      // an editor mode's link goes the same way: the wizard opens the game mode editor with it
      const add = el("a", "btn btn-primary btn-sm", isEditorMode(item) ? "Open in the game mode editor" : "Add to an arena");
      add.href = modeHref(z.zone_id, item);
      acts.append(add);
    }
    const note = el("p", "formmsg am-note");
    note.setAttribute("role", "status");
    const shareBits = sharing(item, acts, note);
    const dl = button("Download");
    const rn = button("Rename");
    const del = button("Delete");
    acts.append(dl, rn, del);
    const extra = el("div", "am-extra");
    li.append(head, meta, ...shareBits, acts, extra, note);

    dl.addEventListener("click", async () => {
      dl.disabled = true;
      const r = await client.get(item.id);
      dl.disabled = false;
      if (out(r)) return;
      if (!r.ok || !r.data || !r.data.mode) { say(note, armoryMessage(r)); return; }
      download(modeFile(r.data.mode));
      say(note, "");
    });

    rn.addEventListener("click", () => {
      const form = el("form", "acct-form am-rename");
      form.setAttribute("novalidate", "");
      const id = `am-rn-${item.id}`;
      const label = el("label", "sr-only", `New name for ${item.name}`);
      label.setAttribute("for", id);
      const input = el("input", "input");
      input.id = id;
      input.value = item.name;
      input.setAttribute("maxlength", String(limits.name_chars));
      input.setAttribute("autocomplete", "off");
      const ok = el("button", "btn btn-primary btn-sm", "Save name");
      ok.type = "submit";
      const cancel = button("Cancel");
      cancel.addEventListener("click", () => { extra.replaceChildren(); say(note, ""); });
      form.append(label, input, ok, cancel);
      extra.replaceChildren(form);
      input.focus?.();
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) { say(note, "A game mode needs a name."); return; }
        if ([...name].length > limits.name_chars) { say(note, `At most ${limits.name_chars} characters.`); return; }
        if (name === item.name) { extra.replaceChildren(); return; }
        ok.disabled = true;
        // A rename is a replace with the new name: the service keeps the id and when it was made.
        const got = await client.get(item.id);
        if (out(got)) return;
        if (!got.ok || !got.data || !got.data.mode) { ok.disabled = false; say(note, armoryMessage(got)); return; }
        const r = await client.replace(item.id, { ...got.data.mode, name });
        ok.disabled = false;
        if (out(r)) return;
        if (!r.ok) { say(note, armoryMessage(r)); return; }
        Object.assign(item, pickItem(r.data, item), { name });
        render();
        say(msg, `Renamed to ${name}.`, "ok");
      });
    });

    del.addEventListener("click", () => {
      const sure = el("div", "am-sure");
      sure.append(el("p", "", `Delete ${item.name}? It goes from your Armory for good; download it first to keep a copy.`));
      const yes = el("button", "btn btn-secondary btn-sm am-danger", "Delete it");
      yes.type = "button";
      const no = button("Keep it");
      no.addEventListener("click", () => { extra.replaceChildren(); });
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        const r = await client.remove(item.id);
        yes.disabled = false;
        if (out(r)) return;
        if (!r.ok && r.error.code !== "no_such_item") { say(note, armoryMessage(r)); return; }
        items = items.filter((x) => x !== item);
        render();
        say(msg, `Deleted ${item.name}.`, "ok");
      });
      const row = el("div", "acts");
      row.append(yes, no);
      sure.append(row);
      extra.replaceChildren(sure);
    });
    return li;
  }

  /** The card's Foundry part: its badges and notes (returned, for under the meta line), and its
      share buttons (added to `acts`). Only a mode credited to one of the account's own names can
      be shared; a copy kept from someone else says so. */
  function sharing(item, acts, note) {
    const out2 = [];
    const badges = el("p", "am-badges");
    const badge = (words, kind) => { const b = el("span", `am-badge am-${kind}`, words); badges.append(b); };
    const sh = item.shared && typeof item.shared === "object" ? item.shared : null;
    const own = names.some((n) => n.toLowerCase() === String(item.made_by || "").toLowerCase());
    if (item.kept_from) badge("Kept from the Foundry", "kept");
    if (sh && sh.state === "shared") badge("Shared", "shared");
    if (sh && sh.state === "under_review") badge("Under review", "review");
    if (sh && sh.state === "taken_down") badge("Taken down", "down");
    if (badges.children.length) out2.push(badges);
    const what = item.kind && item.kind !== "mode" ? item.kind : "game mode";
    if (sh && sh.state === "taken_down") {
      out2.push(el("p", "am-taken", `Staff took this ${what} down from the Foundry, and it can't be shared again.${sh.reason ? ` Their reason: ${sh.reason}` : ""}`));
      return out2;
    }
    if (sh && sh.state === "under_review") out2.push(el("p", "hint am-hint", "Players reported it, so it's hidden from the Foundry until staff look."));
    else if (sh && item.updated_at > sh.updated_at) out2.push(el("p", "hint am-hint", "Changed since you shared it: update the shared copy to show the changes."));
    if (!sh && item.kept_from && !own) {
      out2.push(el("p", "hint am-hint", `Kept from the Foundry, made by ${item.made_by}. Only what you make yourself can be shared.`));
      return out2;
    }
    const go = async (b, ask, done) => {
      b.disabled = true;
      const r = await ask();
      b.disabled = false;
      if (out(r)) return;
      if (!r.ok && !(r.error && r.error.code === "not_shared" && ask === unshare)) { say(note, armoryMessage({ ...r, file: what !== "game mode" })); return; }
      done(r);
      rerender();
    };
    const share = () => client.share(item.id);
    const unshare = () => client.unshare(item.id);
    if (!sh) {
      const b = button("Share to the Foundry");
      b.addEventListener("click", () => go(b, share, (r) => {
        item.shared = r.data;
        say(msg, `Shared ${item.name} in the Foundry: everyone can see it now.`, "ok");
      }));
      acts.append(b);
      return out2;
    }
    if (sh.state === "shared") {
      const see = el("a", "btn btn-text btn-sm", "See it in the Foundry");
      see.href = foundryHref(sh.fid);
      acts.append(see);
    }
    const up = button("Update the shared copy");
    up.addEventListener("click", () => go(up, share, (r) => {
      item.shared = r.data;
      say(msg, `Updated the shared copy of ${item.name}.`, "ok");
    }));
    const stop = button("Stop sharing");
    stop.addEventListener("click", () => go(stop, unshare, () => {
      item.shared = null;
      say(msg, `${item.name} is no longer shared.`, "ok");
    }));
    acts.append(up, stop);
    return out2;
  }

  function button(words) {
    const b = el("button", "btn btn-secondary btn-sm", words);
    b.type = "button";
    return b;
  }

  /** The list fields of an answer that holds an item (with or without its mode). */
  function pickItem(d, fallback = {}) {
    const keys = ["id", "kind", "name", "made_by", "feature", "size", "created_at", "updated_at", "kept_from", "shared", "file", "url", "sha256", "sheet"];
    return Object.fromEntries(keys.map((k) => [k, d && d[k] !== undefined ? d[k] : fallback[k]]));
  }

  // --- import a mode file
  if (file) {
    file.disabled = false;
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      say(importMsg, "");
      let text;
      try { text = await readFile(f); } catch { say(importMsg, "The file could not be read."); return; }
      const got = readModeFile(text, { names, limits });
      if (got.problem) { say(importMsg, `${f.name}: ${got.problem}`); return; }
      if (items.length >= limits.modes) { say(importMsg, armoryMessage({ error: { code: "armory_full" } })); return; }
      say(importMsg, `Importing ${got.mode.name}…`, "info");
      const r = await client.save(got.mode);
      if (out(r)) return;
      if (!r.ok) { say(importMsg, armoryMessage(r)); return; }
      items.unshift(pickItem(r.data));
      render();
      say(importMsg, got.madeBy
        ? `Imported ${got.mode.name}. It was made by ${got.madeBy}; your Armory keeps it as made by ${got.mode.made_by}.`
        : `Imported ${got.mode.name}.`, "ok");
    });
  }

  if (pick) pick.addEventListener("change", render);

  // --- files: tilesets and maps (armory-files.js)
  let fileItems = [];
  const filesHome = $("#files-home");
  const nav = filesHome ? $("#am-nav") || el("nav", "am-nav") : null;
  if (filesHome) {
    nav.setAttribute("aria-label", "Armory sections");
    if (!nav.parent && !nav.parentNode) filesHome.append(nav);
  }
  const filesPart = filesHome ? mountFiles({
    doc, home: filesHome, fetchImpl, client, el, say, button, out, download, readBytes, msg,
    sharing: (item, acts, note) => sharing(item, acts, note),
    names: () => names, limits: () => limits, decodePng: env.decodePng,
    renameFiles: env.renameFiles ?? RENAME_FILES,
    onRender: () => drawNav(),
  }) : null;
  /** After a share change: draws whichever list the item is in again. */
  function rerender() { render(); if (filesPart) filesPart.render(); }

  // --- the sections: one shown at a time, picked from the nav (and kept in the address)
  const fromHash = () => { const h = String((loc && loc.hash) || "").replace(/^#/, "").toLowerCase(); return sectionNamed(h) ? h : ""; };
  let shown = hosted ? "maps" : fromHash() || "maps";
  function countOf(id) {
    if (id === "modes") return items.length;
    return (filesPart ? filesPart.files() : []).filter((f) => sectionOf(f) === id).length;
  }
  function drawNav() {
    if (!nav) return;
    if (hosted) { nav.hidden = true; showSection(); changed(); return; }
    nav.replaceChildren(...SECTIONS.map((sec) => {
      const b = el("button", "am-navbtn");
      b.type = "button";
      b.dataset.sec = sec.id;
      b.setAttribute("aria-pressed", String(sec.id === shown));
      const n = countOf(sec.id);
      b.append(el("span", "", sec.label), el("i", "num", String(n)));
      b.addEventListener("click", () => { shown = sec.id; if (loc && "hash" in loc) { try { loc.hash = sec.id; } catch { /* a test's location */ } } showSection(); });
      return b;
    }));
    showSection();
  }
  function showSection() {
    for (const b of nav.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.sec === shown));
    for (const sec of root.querySelectorAll("section")) if (sec.dataset && sec.dataset.sec) sec.hidden = sec.dataset.sec !== shown;
    const up = filesHome.querySelector(".am-upload");
    if (up) up.hidden = shown === "modes";
  }

  /** Hosted: the Dare page's nav counts these sections, so it hears when they change. */
  function changed() {
    if (!hosted) return;
    const view = doc.defaultView;
    if (view && typeof view.CustomEvent === "function") view.dispatchEvent(new view.CustomEvent("foundation-armory-changed"));
  }
  if (hosted && doc.defaultView) {
    doc.defaultView.FoundationArmory = {
      show(id) { if (sectionNamed(id)) { shown = id; if (nav) showSection(); } },
      count: (id) => countOf(id),
    };
  }

  async function load() {
    say(state, "Loading your Armory…", "info");
    const [me, r, zs] = await Promise.all([call("/api/me"), client.listAll(), call("/api/me/zones")]);
    if (out(me) || out(r)) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) { say(state, armoryMessage(r)); return; }
    const acct = me.ok && me.data ? me.data.account || me.data : null;
    names = acct && Array.isArray(acct.names) ? acct.names.map((n) => n && n.name).filter(Boolean) : [];
    if (r.data.limits) limits = { ...LIMITS, ...r.data.limits };
    items = r.data.items.filter((x) => x && x.kind === "mode" && x.feature);
    fileItems = r.data.items.filter((x) => x && x.kind !== "mode");
    zones = zs.ok && zs.data && Array.isArray(zs.data.zones) ? zs.data.zones.filter((z) => z && z.zone_id) : [];
    // Owned zones first: a mode is most often added to a zone you run.
    zones.sort((a, b) => (b.owner === true) - (a.owner === true));
    if (pick) {
      pick.replaceChildren(...zones.map((z) => { const o = el("option", "", zoneWords(z)); o.value = z.zone_id; return o; }));
      $("#am-zone").hidden = zones.length < 2;
    }
    if (noZones) noZones.hidden = zones.length > 0;
    say(state, "");
    home.hidden = false;
    render();
    if (filesPart) filesPart.show(fileItems);
  }
  load();
  return { reload: load };
}
