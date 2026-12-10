/* My Armory (/armory/): the game modes a pilot keeps for themselves on the site. See them, rename,
   delete and download them, import a mode file, and open one in the game mode wizard on My zones.
   site.js imports this module on the page that has [data-armory]; nothing else loads it.

   It talks to the site service through armory-api.js (site-service docs/api.md, "Armory"), and reads
   the account (/api/me, for its pilot names) and its zones (/api/me/zones, for where a mode opens).
   Nothing in the Armory is public. Text from the service is only ever set as textContent. */

import { api, messageFor, forgetPilot, dateWords, PATHS } from "./account.js";
import { armory, armoryMessage, readModeFile, modeFile, LIMITS } from "./armory-api.js";

export const ARMORY_PATH = "/armory/";
export const ZONES_PATH = "/zones/";

/** Where a saved mode opens on My zones, in zone `zone`: the game mode wizard is the Add part of an
    owned arena's Features (the Owned arenas tab), and the zone-wide Add is the Features tab. The
    mode's Armory id goes along (`mode`), for the wizard to fill itself in from. */
export function modeHref(zone, item, tab = "owned") {
  const p = new URLSearchParams({ zone, tab, add: item.feature.id, mode: item.id });
  return `${ZONES_PATH}#${p.toString()}`;
}

/** A zone as the picker names it: its id, and the player you have bound there. */
export function zoneWords(z) {
  const b = Array.isArray(z.bindings) && z.bindings[0] ? ` (as ${z.bindings[0].name})` : "";
  return `${z.owner ? "Your zone" : "Zone"} ${z.zone_id}${b}${z.online ? "" : ", offline"}`;
}

/** What a card says under the name: who made it, for which feature, and when it changed. */
export function itemWords(item) {
  const f = item.feature ? `${item.feature.id} ${item.feature.version}` : "";
  return [`Made by ${item.made_by}`, f && `for ${f}`, `changed ${dateWords(item.updated_at)}`].filter(Boolean).join(" · ");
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
    const url = URL.createObjectURL(new Blob([file.text], { type: "application/json" }));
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

  function signedOut() {
    forgetPilot(store, doc);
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
  }

  function card(item) {
    const li = el("li", "am-card");
    li.dataset.item = item.id;
    const head = el("h3", "am-name", item.name);
    const meta = el("p", "am-meta", itemWords(item));
    const acts = el("div", "acts am-acts");
    const z = zone();
    if (z) {
      const open = el("a", "btn btn-primary btn-sm", "Open in the wizard");
      open.href = modeHref(z.zone_id, item, "owned");
      acts.append(open);
      if (z.owner) {
        const add = el("a", "btn btn-secondary btn-sm", "Add to my zone");
        add.href = modeHref(z.zone_id, item, "features");
        acts.append(add);
      }
    }
    const dl = button("Download");
    const rn = button("Rename");
    const del = button("Delete");
    acts.append(dl, rn, del);
    const note = el("p", "formmsg am-note");
    note.setAttribute("role", "status");
    const extra = el("div", "am-extra");
    li.append(head, meta, acts, extra, note);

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

  function button(words) {
    const b = el("button", "btn btn-secondary btn-sm", words);
    b.type = "button";
    return b;
  }

  /** The list fields of an answer that holds an item (with or without its mode). */
  function pickItem(d, fallback = {}) {
    const keys = ["id", "kind", "name", "made_by", "feature", "size", "created_at", "updated_at"];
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

  async function load() {
    say(state, "Loading your Armory…", "info");
    const [me, r, zs] = await Promise.all([call("/api/me"), client.list(), call("/api/me/zones")]);
    if (out(me) || out(r)) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) { say(state, armoryMessage(r)); return; }
    const acct = me.ok && me.data ? me.data.account || me.data : null;
    names = acct && Array.isArray(acct.names) ? acct.names.map((n) => n && n.name).filter(Boolean) : [];
    if (r.data.limits) limits = { ...LIMITS, ...r.data.limits };
    items = r.data.items.filter((x) => x && x.kind === "mode" && x.feature);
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
  }
  load();
  return { reload: load };
}
