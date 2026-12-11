/* The Foundry (/foundry/): game modes accounts share from their Armory, for anyone to browse.
   site.js imports this module on the page that has [data-foundry]; nothing else loads it.

   Browsing is public (site-service docs/api.md, "Foundry"): a gallery of shared game modes, newest
   share first, a filter by feature, and pages. Each card can show its settings, in the game mode
   wizard's own words, from the site's /features/features.json. Signed in, a card can be kept (a copy
   in your Armory, which then goes to an arena of yours through the wizard) and reported; signed out,
   those two ask you to sign in. An address with #item=<fid> shows that one item first, as My Armory
   links to it. Text from the service is only ever set as textContent.

   For a site admin (GET /api/me says "admin": true) it loads foundry-staff.js, the staff tools:
   a Reports tab and Take down. Nobody else downloads that module.

   Shared files (maps, tilesets, graphics and banners, website#145) have a kind filter of their own:
   each card shows a preview drawn from the file's bytes (/api/foundry/{fid}/file), and can be kept
   or downloaded. */

import { api, PATHS, dateWords } from "./account.js";
import { foundry, armoryMessage, REPORT_REASONS, REPORT_NOTE_CHARS } from "./armory-api.js";
import { modePicture, modeSteps, modeSummary, fillFrom } from "./mode-wizard.js";
import { ownerFields } from "./zone-owner-features.js";
import { modeHref } from "./armory.js";
import { previewBox, previewQueue, standardTileset, fileWords, saveName, editorHref } from "./armory-files.js";
import { kindOf } from "./sheet-preview.js";

export const FOUNDRY_PATH = "/foundry/";
export const FEATURES_JSON = "/features/features.json";
/** The feature ids the service takes in ?feature= (spec feature-bundle). */
const FEATURE_ID = /^[a-z0-9._-]{1,64}$/;
/** The service's Foundry ids are base64url. */
const FID = /^[A-Za-z0-9_-]{1,64}$/;

/** The item an address names: "#item=<fid>" → "<fid>", or "". */
export function itemOf(hash) {
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return ""; }
  return FID.test(p.get("item") || "") ? p.get("item") : "";
}

/** A card's line under its name: who made it, for which feature, and when it was shared. */
export function sharedWords(item, entry) {
  const f = item.feature || {};
  const what = entry && entry.name ? `${entry.name} ${f.version || ""}`.trim() : `${f.id || ""} ${f.version || ""}`.trim();
  return [`Made by ${item.made_by}`, what && `for ${what}`, item.shared_at ? `shared ${dateWords(item.shared_at)}` : ""].filter(Boolean).join(" · ");
}

/** A kept value in words, for a feature the site doesn't know. */
function rawWords(v) {
  if (Array.isArray(v)) return v.map((x) => (Array.isArray(x) ? `(${x.join(", ")})` : String(x))).join(", ");
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

/** A shared mode's settings in words: { lead, parts: [{ title, lines }], placed }. With the
    feature's entry from features.json (`entry`), as the wizard's Review says them; without it,
    each setting as it is kept. */
export function settingsWords(mode, entry) {
  const placed = mode.placed && mode.placed.settings && Object.keys(mode.placed.settings).length
    ? "Its map settings were placed on its maker's arena map. On an arena with another map, the wizard asks for those places again."
    : "";
  const of = entry ? ownerFields(entry, entry.version) : null;
  if (of && of.fields.length) {
    const { now, dropped } = fillFrom(mode, of.fields, { mapSha: mode.placed ? String(mode.placed.map_sha256 || "") : "" });
    const steps = modeSteps(of.fields);
    const sum = modeSummary(entry, steps, now);
    const name = entry.name || entry.id;
    const lead = sum.changed === 0 ? `Every setting at ${name}'s own values.`
      : `${sum.changed} ${sum.changed === 1 ? "setting" : "settings"} changed from ${name}'s own values.`;
    const parts = sum.parts.slice();
    const all = { ...(mode.settings || {}), ...(mode.placed && mode.placed.settings ? mode.placed.settings : {}) };
    if (dropped.length) parts.push({ title: "Also", lines: dropped.map((k) => `${k}: ${rawWords(all[k])}`) });
    return { lead, parts, placed };
  }
  const lines = (src) => Object.entries(src || {}).map(([k, v]) => `${k}: ${rawWords(v)}`);
  const parts = [{ title: "Settings", lines: lines(mode.settings) }];
  if (mode.placed && mode.placed.settings) parts.push({ title: "On the map", lines: lines(mode.placed.settings) });
  return { lead: "", parts: parts.filter((p) => p.lines.length), placed };
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-foundry]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const client = foundry(fetchImpl);
  const call = (path, opts) => api(path, opts, fetchImpl);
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
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };

  const state = $("#foundry-state");
  const home = $("#foundry-home");
  const msg = $("#fd-msg");
  const list = $("#fd-list");
  const empty = $("#fd-empty");
  const pick = $("#fd-feature");
  const pageWords = $("#fd-page-words");
  const newer = $("#fd-newer");
  const older = $("#fd-older");
  const one = $("#fd-one");
  const kindPick = $("#fd-kind");
  const featureField = $("#fd-feature-field");
  const listHead = $("#fd-modes-h");
  const queue = previewQueue(3);
  const tileset = standardTileset(fetchImpl);
  /** Saves `file` ({ name, bytes }) on the visitor's computer. */
  const download = env.download || ((file) => {
    const url = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
    const a = doc.createElement("a");
    a.href = url;
    a.download = file.name;
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const oneList = $("#fd-item");

  /** features.json's entries, by id. */
  const catalogue = new Map();
  /** null: not signed in; else the account's pilot names. */
  let signedIn = null;
  /** Where Add to an arena goes: the account's first zone (zones you run first), or null. */
  let zone = null;
  let page = 1;
  let feature = "";
  let kind = "mode";
  /** The staff tools, for an admin: { itemTools(li, item, note) }; else null. */
  let staff = null;

  /** Says, in `note`, that `what` needs an account, with a link to sign in and come back. */
  function askSignIn(note, what) {
    note.dataset.kind = "info";
    const a = el("a", "link", "Sign in");
    a.href = `${PATHS.signIn}?next=${encodeURIComponent(FOUNDRY_PATH)}`;
    note.replaceChildren(`${what} needs an account. `, a, " or ");
    const b = el("a", "link", "create one");
    b.href = PATHS.signUp;
    note.append(b, ".");
  }
  const signedOutNow = (r) => r && r.error && r.error.code === "not_signed_in";

  function card(item) {
    if (item.kind && item.kind !== "mode" && kindOf(item.kind)) return fileCard(item);
    const li = el("li", "fd-card");
    li.dataset.fid = item.fid;
    const entry = item.feature ? catalogue.get(item.feature.id) : null;
    const top = el("div", "fd-top");
    const img = el("img", "fd-pic");
    img.setAttribute("src", modePicture(item.feature ? item.feature.id : ""));
    img.setAttribute("alt", "");
    img.setAttribute("width", "96");
    img.setAttribute("height", "54");
    const words = el("div");
    words.append(el("h3", "fd-name", item.name), el("p", "fd-meta", sharedWords(item, entry)));
    top.append(img, words);
    li.append(top);
    const badges = el("p", "fd-badges");
    if (item.mine) badges.append(el("span", "fd-badge", "Yours"));
    if (item.kept) badges.append(el("span", "fd-badge", "In your Armory"));
    if (badges.children.length) li.append(badges);
    const acts = el("div", "fd-acts");
    const extra = el("div", "fd-extra");
    const note = el("p", "formmsg fd-note");
    note.setAttribute("role", "status");
    li.append(acts, extra, note);

    const see = button("See the settings");
    see.setAttribute("aria-expanded", "false");
    see.addEventListener("click", async () => {
      if (see.getAttribute("aria-expanded") === "true") {
        extra.replaceChildren();
        see.setAttribute("aria-expanded", "false");
        see.textContent = "See the settings";
        return;
      }
      see.disabled = true;
      const r = await client.get(item.fid);
      see.disabled = false;
      if (!r.ok || !r.data || !r.data.mode) { say(note, armoryMessage(r)); return; }
      extra.replaceChildren(details(r.data.mode, entry));
      see.setAttribute("aria-expanded", "true");
      see.textContent = "Hide the settings";
    });

    if (item.kept) {
      if (zone) {
        const add = el("a", "btn btn-primary btn-sm", "Add to an arena");
        add.href = modeHref(zone.zone_id, { id: item.kept, feature: item.feature });
        acts.append(add);
      } else {
        const a = el("a", "btn btn-primary btn-sm", "See My Armory");
        a.href = "/armory/";
        acts.append(a);
      }
      acts.append(see);
    } else if (!item.mine) {
      const keep = button("Keep a copy", "btn btn-primary btn-sm");
      keep.addEventListener("click", async () => {
        if (!signedIn) { askSignIn(note, "Keeping a copy"); return; }
        keep.disabled = true;
        const r = await client.keep(item.fid);
        keep.disabled = false;
        if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Keeping a copy"); return; }
        if (!r.ok) { say(note, armoryMessage(r)); return; }
        item.kept = r.data && r.data.id ? r.data.id : true;
        li.replaceChildren(...Array.from(card(item).children));
        say(msg, `Kept a copy of ${item.name}: it's in your Armory now.`, "ok");
      });
      acts.append(keep, see);
    } else {
      acts.append(see);
    }
    if (!item.mine) {
      const rep = button("Report", "btn btn-text btn-sm");
      rep.addEventListener("click", () => {
        if (!signedIn) { askSignIn(note, "Reporting"); return; }
        extra.replaceChildren(reportForm(item, extra, note));
        see.setAttribute("aria-expanded", "false");
        see.textContent = "See the settings";
      });
      acts.append(rep);
    }
    return li;
  }

  /** A shared file's card: its preview, Keep a copy (or a way to it once kept), Download, Report. */
  function fileCard(item) {
    const li = el("li", "fd-card fd-filecard");
    li.dataset.fid = item.fid;
    const top = el("div", "fd-top");
    const pv = previewBox(doc, item, () => client.fileBytes(item.fid), { queue, tileset, decodePng: env.decodePng });
    const words = el("div");
    words.append(el("h3", "fd-name", item.name), el("p", "fd-meta", fileWords(item, { shared: true })));
    top.append(pv, words);
    li.append(top);
    const badges = el("p", "fd-badges");
    if (item.mine) badges.append(el("span", "fd-badge", "Yours"));
    if (item.kept) badges.append(el("span", "fd-badge", "In your Armory"));
    if (badges.children.length) li.append(badges);
    const acts = el("div", "fd-acts");
    const extra = el("div", "fd-extra");
    const note = el("p", "formmsg fd-note");
    note.setAttribute("role", "status");
    li.append(acts, extra, note);
    const k = kindOf(item.kind);
    if (item.kept) {
      if (item.kind === "map" && typeof item.kept === "string") {
        const ed = el("a", "btn btn-primary btn-sm", "Open in the map editor");
        ed.href = editorHref(item.kept);
        acts.append(ed);
      }
      const a = el("a", "btn btn-secondary btn-sm", "See My Armory");
      a.href = "/armory/";
      acts.append(a);
    } else if (!item.mine) {
      const keep = button("Keep a copy", "btn btn-primary btn-sm");
      keep.addEventListener("click", async () => {
        if (!signedIn) { askSignIn(note, "Keeping a copy"); return; }
        keep.disabled = true;
        const r = await client.keep(item.fid);
        keep.disabled = false;
        if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Keeping a copy"); return; }
        if (!r.ok) { say(note, armoryMessage({ ...r, file: true })); return; }
        item.kept = r.data && r.data.id ? r.data.id : true;
        li.replaceChildren(...Array.from(fileCard(item).children));
        say(msg, `Kept a copy of ${item.name}: it's in your Armory's ${k.many.toLowerCase()} now.`, "ok");
      });
      acts.append(keep);
    }
    const dl = button("Download");
    dl.addEventListener("click", async () => {
      dl.disabled = true;
      const r = await client.fileBytes(item.fid);
      dl.disabled = false;
      if (!r.ok) { say(note, armoryMessage({ ...r, file: true })); return; }
      download({ name: saveName(item), bytes: r.bytes });
      say(note, "");
    });
    acts.append(dl);
    if (!item.mine) {
      const rep = button("Report", "btn btn-text btn-sm");
      rep.addEventListener("click", () => {
        if (!signedIn) { askSignIn(note, "Reporting"); return; }
        extra.replaceChildren(reportForm(item, extra, note));
      });
      acts.append(rep);
    }
    return li;
  }

  /** A mode's settings, in words. */
  function details(mode, entry) {
    const box = el("div", "fd-details");
    const w = settingsWords(mode, entry);
    if (w.lead) box.append(el("p", "", w.lead));
    for (const p of w.parts) {
      box.append(el("h4", "", p.title));
      const ul = el("ul");
      for (const l of p.lines) ul.append(el("li", "", l));
      box.append(ul);
    }
    if (!w.parts.length) box.append(el("p", "", "Every setting at the mode's own values."));
    if (w.placed) box.append(el("p", "hint", w.placed));
    return box;
  }

  /** The report form: a reason and an optional note. */
  function reportForm(item, extra, note) {
    const form = el("form", "acct-form fd-report");
    form.setAttribute("novalidate", "");
    const rid = `fd-rp-${item.fid}`;
    const rl = el("label", "", `Why should ${item.name} go?`);
    rl.setAttribute("for", rid);
    const reason = el("select", "select");
    reason.id = rid;
    const none = el("option", "", "Pick a reason");
    none.value = "";
    reason.append(none);
    for (const x of REPORT_REASONS) { const o = el("option", "", x.words); o.value = x.id; reason.append(o); }
    const sw = el("span", "select-wrap");
    sw.append(reason);
    const nl = el("label", "", "Anything staff should know (optional)");
    nl.setAttribute("for", `${rid}-note`);
    const text = el("textarea", "input");
    text.id = `${rid}-note`;
    text.setAttribute("maxlength", String(REPORT_NOTE_CHARS));
    text.setAttribute("rows", "3");
    const sendB = el("button", "btn btn-primary btn-sm", "Send the report");
    sendB.type = "submit";
    const cancel = button("Cancel", "btn btn-text btn-sm");
    cancel.addEventListener("click", () => extra.replaceChildren());
    const row = el("div", "fd-acts");
    row.append(sendB, cancel);
    const f1 = el("div", "field");
    f1.append(rl, sw);
    const f2 = el("div", "field");
    f2.append(nl, text);
    form.append(f1, f2, el("p", "hint", "Staff read every report. Three reports from different players hide it until they look."), row);
    form.addEventListener("submit", async (e) => {
      e.preventDefault?.();
      if (!reason.value) { say(note, "Pick a reason for the report."); return; }
      const words = text.value.trim();
      if ([...words].length > REPORT_NOTE_CHARS) { say(note, `The note can be ${REPORT_NOTE_CHARS} characters at most.`); return; }
      sendB.disabled = true;
      const r = await client.report(item.fid, reason.value, words);
      sendB.disabled = false;
      if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Reporting"); return; }
      if (!r.ok) { say(note, armoryMessage(r)); return; }
      extra.replaceChildren();
      say(note, "Reported. Thank you: staff will look at it.", "ok");
    });
    return form;
  }

  async function showPage() {
    say(msg, "");
    const r = await client.list({ kind, feature, page });
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) {
      say(state, armoryMessage(r));
      return false;
    }
    say(state, "");
    const items = r.data.items.filter((x) => x && typeof x.fid === "string");
    list.replaceChildren(...items.map(card));
    empty.hidden = items.length > 0;
    const k = kindOf(kind);
    empty.textContent = k ? `No ${k.many.toLowerCase()} shared yet.` : feature ? "Nothing shared for this game yet." : "Nothing shared here yet.";
    newer.hidden = page <= 1;
    older.hidden = !r.data.next;
    pageWords.textContent = page > 1 || r.data.next ? `Page ${page}` : "";
    return true;
  }

  async function showOne(fid) {
    one.hidden = true;
    if (!fid) return;
    const r = await client.get(fid);
    if (!r.ok || !r.data) { say(msg, armoryMessage(r)); return; }
    const li = card(r.data);
    if (staff) staff.itemTools(li, r.data);
    oneList.replaceChildren(li);
    one.hidden = false;
  }

  pick.addEventListener("change", () => { feature = FEATURE_ID.test(pick.value) ? pick.value : ""; page = 1; showPage(); });
  if (kindPick) kindPick.addEventListener("change", () => {
    kind = kindOf(kindPick.value) ? kindPick.value : "mode";
    const k = kindOf(kind);
    if (featureField) featureField.hidden = !!k;
    if (listHead) listHead.textContent = k ? k.many : "Game modes";
    page = 1;
    showPage();
  });
  newer.addEventListener("click", () => { if (page > 1) { page--; showPage(); } });
  older.addEventListener("click", () => { page++; showPage(); });

  async function load() {
    say(state, "Reading the Foundry…", "info");
    const [cat, me] = await Promise.all([
      fetchImpl(FEATURES_JSON, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
      call("/api/me"),
    ]);
    for (const e of cat && Array.isArray(cat.features) ? cat.features : []) if (e && typeof e.id === "string") catalogue.set(e.id, e);
    // The filter: the features owners can add, by name.
    const modes = [...catalogue.values()].filter((e) => e.owner).sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id)));
    for (const e of modes) { const o = el("option", "", e.name || e.id); o.value = e.id; pick.append(o); }
    if (me.ok && me.data) {
      const a = me.data.account || me.data;
      signedIn = Array.isArray(a.names) ? a.names.map((n) => n && n.name).filter(Boolean) : [];
      const zs = await call("/api/me/zones");
      const list2 = zs.ok && zs.data && Array.isArray(zs.data.zones) ? zs.data.zones.filter((z) => z && z.zone_id) : [];
      zone = list2.find((z) => z.owner) || list2[0] || null;
      if (a.admin === true) staff = await loadStaff();
    }
    home.hidden = false;
    if (!(await showPage())) return;
    await showOne(itemOf(loc.hash));
  }
  /** The staff tools' module, mounted on the page; null if it can't be loaded. */
  async function loadStaff() {
    try {
      const m = await (env.importStaff || (() => import("./foundry-staff.js")))();
      return m.mount(root, { fetch: fetchImpl, doc, onTakenDown: (fid) => {
        for (const li of [...list.children, ...oneList.children]) if (li.dataset.fid === fid) li.remove?.();
        if (!oneList.children.length) one.hidden = true;
      } });
    } catch {
      return null;
    }
  }
  (env.window || globalThis).addEventListener?.("hashchange", () => showOne(itemOf(loc.hash)));
  load();
  return { reload: load };
}
