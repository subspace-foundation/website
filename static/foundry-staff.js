/* The Foundry's staff tools (website#144): for the site's admins only. foundry.js imports this
   module when GET /api/me says "admin": true, so nobody else downloads it; the service's staff
   routes answer anyone else with a plain 404 anyway (site-service docs/api.md, "Foundry").

   - A Reports tab beside Game modes: every shared item with open reports, grouped by item, with
     each report's reason, note and date. Dismiss closes one report; Take down takes the item down.
   - Take down on an item's own view (#item=<fid>) too.
   Take down asks for a reason (staff's words, shown to the item's owner) and, off by default, to
   remove every copy pilots kept. Text from the service is only ever set as textContent. */

import { api, dateWords } from "./account.js";
import { armoryMessage, REPORT_REASONS } from "./armory-api.js";
import { isEditorMode } from "./gamemode-armory.js";

export const STAFF = "/api/admin/foundry";
/** The longest takedown reason, in characters (the service's NOTE_MAX). */
export const TAKEDOWN_CHARS = 280;

/** The staff routes' client. */
export function staffApi(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  return {
    reports: () => call(`${STAFF}/reports`),
    dismiss: (rid) => call(`${STAFF}/reports/${encodeURIComponent(rid)}/dismiss`, { method: "POST" }),
    takeDown: (fid, reason, removeCopies = false) =>
      call(`${STAFF}/${encodeURIComponent(fid)}/takedown`, { method: "POST", body: { reason, remove_copies: !!removeCopies } }),
  };
}

/** A staff route's refusal in plain words. */
export function staffMessage(r) {
  const code = r && r.error && r.error.code;
  switch (code) {
    case "not_found": return "Only staff can do that, and this account isn't staff any more. Reload the page.";
    case "no_such_report": return "That report is closed already.";
    case "not_shared": return "That game mode isn't shared any more.";
    case "taken_down": return "That game mode is taken down already.";
    case "invalid_report": return r.error.message ? `The takedown was refused: ${r.error.message}` : "Say why it's taken down.";
    default: return armoryMessage(r || {});
  }
}

/** A report's reason in the words the report form uses. */
export const reasonWords = (id) => (REPORT_REASONS.find((x) => x.id === id) || { words: id }).words;

/** "1 open report", "3 open reports". */
export const reportCount = (n) => `${n} open ${n === 1 ? "report" : "reports"}`;

/** Mounts the staff tools on the Foundry page `root`. env: { fetch, doc, card(item) → the page's
    own card, onTakenDown(fid) }. Returns { itemTools(li, item), showReports(), reload() }. */
export function mount(root, env = {}) {
  const doc = env.doc || root.ownerDocument || globalThis.document;
  const client = staffApi(env.fetch || globalThis.fetch);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => {
    node.textContent = text || "";
    node.dataset.kind = text ? kind : "";
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };

  const host = $("#fd-staff");
  const modes = $("#fd-modes");
  const one = $("#fd-one");
  const msg = $("#fd-msg");

  // The tabs: Game modes (the page as it is) and Reports.
  const tabs = el("div", "fd-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Foundry");
  const tabModes = button("Game modes", "fd-tab");
  const tabReports = button("Reports", "fd-tab");
  tabModes.id = "fd-tab-modes";
  tabReports.id = "fd-tab-reports";
  const panel = el("section", "set-sec fd-reports");
  panel.id = "fd-reports";
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", "fd-tab-reports");
  panel.hidden = true;
  const head = el("div", "sec-head");
  const h = el("h2", "h2", "Reports");
  const count = el("span", "aside num");
  head.append(h, count);
  const hint = el("p", "hint", "Open reports, by game mode. Dismiss a report that's wrong; take a game mode down if it breaks the rules. Three open reports from different players hide a game mode until you look.");
  const note = el("p", "formmsg");
  note.setAttribute("role", "status");
  const none = el("p", "hint", "No open reports.");
  none.hidden = true;
  const groups = el("ul", "fd-list fd-groups");
  panel.append(head, hint, note, none, groups);
  for (const [t, p] of [[tabModes, "fd-modes"], [tabReports, "fd-reports"]]) {
    t.setAttribute("role", "tab");
    t.setAttribute("aria-controls", p);
  }
  tabs.append(tabModes, tabReports);
  host.append(tabs, panel);
  host.hidden = false;
  if (modes) { modes.setAttribute("role", "tabpanel"); modes.setAttribute("aria-labelledby", "fd-tab-modes"); }

  let oneWasShown = false;
  let loaded = false;
  function select(reports) {
    tabModes.setAttribute("aria-selected", String(!reports));
    tabReports.setAttribute("aria-selected", String(reports));
    tabModes.tabIndex = reports ? -1 : 0;
    tabReports.tabIndex = reports ? 0 : -1;
    panel.hidden = !reports;
    if (modes) modes.hidden = reports;
    if (one) {
      if (reports) { oneWasShown = !one.hidden; one.hidden = true; } else if (oneWasShown) one.hidden = false;
    }
    if (reports && !loaded) load();
  }
  tabModes.addEventListener("click", () => select(false));
  tabReports.addEventListener("click", () => select(true));
  for (const t of [tabModes, tabReports]) {
    t.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const other = t === tabModes ? tabReports : tabModes;
      select(other === tabReports);
      other.focus?.();
    });
  }
  select(false);

  /** The takedown form, in `into`; `done(removed)` once the item is down. */
  function takedownForm(item, into, out, done) {
    const form = el("form", "acct-form fd-report fd-takedown");
    form.setAttribute("novalidate", "");
    const rid = `fd-td-${item.fid}`;
    const rl = el("label", "", `Why is ${item.name} taken down?`);
    rl.setAttribute("for", rid);
    const reason = el("textarea", "input");
    reason.id = rid;
    reason.setAttribute("maxlength", String(TAKEDOWN_CHARS));
    reason.setAttribute("rows", "3");
    const f1 = el("div", "field");
    f1.append(rl, reason, el("p", "hint", `Its owner sees this in their Armory, word for word. Up to ${TAKEDOWN_CHARS} characters.`));
    const cid = `${rid}-copies`;
    const copies = el("input");
    copies.type = "checkbox";
    copies.id = cid;
    copies.checked = false;
    const cl = el("label", "fd-check");
    cl.setAttribute("for", cid);
    cl.append(copies, " Also remove the copies pilots kept");
    const warn = el("p", "hint fd-warn", "That deletes every copy other pilots kept from their Armories, and it can't be undone. Leave it off unless what's in the game mode itself must go.");
    const go = el("button", "btn btn-danger btn-sm", "Take it down");
    go.type = "submit";
    const cancel = button("Cancel", "btn btn-text btn-sm");
    cancel.addEventListener("click", () => into.replaceChildren());
    const row = el("div", "fd-acts");
    row.append(go, cancel);
    form.append(f1, cl, warn, el("p", "hint", "It leaves the Foundry for everyone, can't be shared again, and its open reports close."), row);
    form.addEventListener("submit", async (e) => {
      e.preventDefault?.();
      const words = reason.value.trim();
      if (!words) { say(out, "Say why it's taken down: its owner sees the reason."); return; }
      if ([...words].length > TAKEDOWN_CHARS) { say(out, `The reason can be ${TAKEDOWN_CHARS} characters at most.`); return; }
      go.disabled = true;
      const r = await client.takeDown(item.fid, words, copies.checked);
      go.disabled = false;
      if (!r.ok) { say(out, staffMessage(r)); return; }
      const n = r.data && Number.isInteger(r.data.removed_copies) ? r.data.removed_copies : 0;
      into.replaceChildren();
      done(n);
    });
    return form;
  }

  const takenWords = (item, n) => `Took ${item.name} down.${n ? ` Removed ${n} kept ${n === 1 ? "copy" : "copies"}.` : ""}`;

  /** One item's group: the item, its reports with Dismiss, and Take down. */
  function group(entry) {
    const item = entry.item || {};
    const li = el("li", "fd-card fd-group");
    li.dataset.fid = item.fid;
    const top = el("div");
    top.append(el("h3", "fd-name", item.name || item.fid), el("p", "fd-meta",
      [`Made by ${item.made_by}`, isEditorMode(item) ? "made in the game mode editor" : item.feature && item.feature.id ? `for ${item.feature.id} ${item.feature.version || ""}`.trim() : "", `owner account ${entry.owner_id}`].filter(Boolean).join(" · ")));
    const n = el("p", "fd-badges");
    const badge = el("span", "fd-badge fd-badge-warn", reportCount(entry.reports.length));
    n.append(badge);
    const ul = el("ul", "fd-rows");
    const out = el("p", "formmsg fd-note");
    out.setAttribute("role", "status");
    const extra = el("div", "fd-extra");
    for (const rp of entry.reports) {
      const row = el("li", "fd-row");
      row.dataset.rid = rp.rid;
      const what = el("p", "fd-row-what");
      what.append(el("strong", "", reasonWords(rp.reason)), ` · account ${rp.account_id} · ${dateWords(rp.created_at)}`);
      row.append(what);
      if (rp.note) row.append(el("p", "fd-row-note", rp.note));
      const dis = button("Dismiss", "btn btn-text btn-sm");
      dis.addEventListener("click", async () => {
        dis.disabled = true;
        const r = await client.dismiss(rp.rid);
        dis.disabled = false;
        if (!r.ok && !(r.error && r.error.code === "no_such_report")) { say(out, staffMessage(r)); return; }
        entry.reports = entry.reports.filter((x) => x.rid !== rp.rid);
        row.remove?.();
        if (!entry.reports.length) { li.remove?.(); say(note, `Dismissed the last report on ${item.name}: it's back in the Foundry.`, "ok"); }
        else { badge.textContent = reportCount(entry.reports.length); say(out, "Dismissed.", "ok"); }
        counted();
      });
      row.append(dis);
      ul.append(row);
    }
    const acts = el("div", "fd-acts");
    const see = el("a", "btn btn-secondary btn-sm", "See it");
    see.href = `/foundry/#${new URLSearchParams({ item: item.fid })}`;
    const down = button("Take down", "btn btn-danger btn-sm");
    down.addEventListener("click", () => extra.replaceChildren(takedownForm(item, extra, out, (k) => {
      li.remove?.();
      say(note, takenWords(item, k), "ok");
      counted();
      env.onTakenDown?.(item.fid);
    })));
    acts.append(see, down);
    li.append(top, n, ul, acts, extra, out);
    return li;
  }

  function counted() {
    const k = groups.children.length;
    tabReports.textContent = k ? `Reports (${k})` : "Reports";
    count.textContent = k ? `${k} game ${k === 1 ? "mode" : "modes"}` : "";
    none.hidden = k > 0;
  }

  async function load() {
    loaded = true;
    say(note, "Reading the reports…", "info");
    const r = await client.reports();
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) { loaded = false; say(note, staffMessage(r)); return; }
    say(note, "");
    const entries = r.data.items.filter((x) => x && x.item && typeof x.item.fid === "string" && Array.isArray(x.reports) && x.reports.length);
    groups.replaceChildren(...entries.map(group));
    counted();
  }

  /** Take down on an item's own view: a button in its card's actions. */
  function itemTools(li, item) {
    const acts = li.querySelector(".fd-acts");
    const extra = li.querySelector(".fd-extra");
    const out = li.querySelector(".fd-note");
    if (!acts || !extra || !out) return;
    const down = button("Take down", "btn btn-danger btn-sm");
    down.addEventListener("click", () => extra.replaceChildren(takedownForm(item, extra, out, (k) => {
      say(msg, takenWords(item, k), "ok");
      env.onTakenDown?.(item.fid);
      for (const g of [...groups.children]) if (g.dataset.fid === item.fid) g.remove?.();
      counted();
    })));
    acts.append(down);
  }

  // The tab says how many items wait, before it's opened.
  load();
  return { itemTools, showReports: () => select(true), reload: load };
}
