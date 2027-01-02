/* The roadmap (/roadmap/): the milestone path, and the board of suggestions pilots vote on
   (site-service docs/api.md, "Features board"). site.js imports this module on the page that has
   [data-roadmap]; nothing else loads it.

   Ported from the Dare zone's features page (website#341): the same board, the same steps, the
   site's design. Anyone reads it. Signed in, pilots suggest features and vote each card up or down
   (one vote per account, changeable). Staff (the site's admins) move cards between columns with a
   short note, edit and merge them, and edit the path. Everything from the service is inserted with
   textContent: nothing pilots type is ever read as HTML. */

import { api, PATHS } from "./account.js";
import { pilotHref } from "./mentions.js";

export const ROADMAP_PATH = "/roadmap/";
export const API = "/api/board";
/** The sessionStorage key that keeps a card's link (#f12) while the pilot signs in (website#442). */
const CARD_KEY = "roadmap.card";
export const COLUMNS = {
  suggested: ["Suggested", "Under review"],
  planned: ["Planned", "We mean to do these"],
  progress: ["In progress", "Being built now"],
  shipped: ["Shipped", "Done and live"],
  declined: ["Declined", "Not for now, and why"],
};
export const STATES = { done: "Done", now: "Now", next: "Next" };
const ORDER = Object.keys(COLUMNS);

/** Whether card `c` matches the search `q`: every word of it, in its title, details, note, author
    or number. */
export function matches(c, q) {
  if (!q) return true;
  const hay = (c.title + " " + c.body + " " + c.note + " " + c.author + " #" + c.id).toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** The board's order: column, then score, then up votes, then newest. */
export function sortCards(cards) {
  return cards.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.net - a.net || b.up - a.up || b.id - a.id);
}

/** A date in words, from Unix seconds. */
export function when(unix) {
  const d = new Date(unix * 1000);
  return Number.isNaN(d.getTime()) || !unix ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** One call to the board, answered as the page uses it: { ok, message, signin?, ... }. */
export async function call(path, body, fetchImpl) {
  const r = await api(API + path, body === undefined ? {} : { method: "POST", body }, fetchImpl);
  if (r.ok) return { ok: true, ...(r.data && typeof r.data === "object" ? r.data : {}) };
  const message = r.error?.message
    || (r.status === 0 ? "Couldn't reach the site. Check your connection and try again."
      : r.status === 404 ? "The roadmap isn't on this site yet."
        : "Something went wrong. Try again.");
  const j = { ok: false, message };
  if (r.status === 401) j.signin = true;
  return j;
}

/** Runs the page in `doc`. `env` gives fetch, location and window (tests pass stand-ins). */
export function mount(doc, env = {}) {
  const root = doc.querySelector("[data-roadmap]");
  if (!root) return null;
  const fetchImpl = env.fetch ?? globalThis.fetch;
  const loc = env.location ?? globalThis.location;
  const win = env.window ?? globalThis.window ?? {};
  const store = env.sessionStorage ?? globalThis.sessionStorage;
  const $ = (id) => doc.querySelector("#" + id);
  let data = { cards: [], milestones: [], me: null, staff: false, max: { title: 100, body: 1000, note: 140 } };
  let editing = null; // the card in the edit dialog

  function el(tag, props, text) {
    const n = doc.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
      if (k === "class") n.className = v;
      else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
    }
    if (text != null) n.textContent = text;
    return n;
  }

  /** A card's author, linked to their profile as Dare's features page links it (website#639), the
      name in a <bdi>. A card keeps the name it was suggested under, so one the service marks
      `author_linked: false` (that name has since changed hands) stays plain text, as a wall message's
      author does on the profile page. */
  function authorNode(c) {
    const name = el("bdi", null, c.author);
    const node = c.author && c.author_linked !== false ? el("a", { class: "author", href: pilotHref(c.author) }) : el("span", { class: "author" });
    node.append(name);
    return node;
  }

  function say(node, text, kind) {
    node.textContent = text ?? "";
    if (kind === "bad") node.dataset.kind = "err";
    else if (kind === "good") node.dataset.kind = "ok";
    else delete node.dataset.kind;
  }

  const open = (d) => { if (d.showModal) d.showModal(); else d.open = true; };
  const shut = (d) => { if (d.close) d.close(); else d.open = false; };

  // ---- the path --------------------------------------------------------------------------------
  function drawPath() {
    const ol = $("steps");
    ol.replaceChildren(...data.milestones.map((m) => {
      const li = el("li", { class: "step " + m.state });
      li.append(el("b", null, m.title), el("span", { class: "state" }, STATES[m.state] ?? m.state));
      if (m.note) li.append(el("small", null, m.note));
      return li;
    }));
    if (!data.milestones.length) ol.append(el("li", { class: "empty" }, "No steps yet."));
    $("editpath").hidden = !data.staff;
  }

  // ---- the board -------------------------------------------------------------------------------
  function drawBoard() {
    const q = $("q").value.trim();
    const board = $("board");
    board.replaceChildren(...Object.entries(COLUMNS).map(([key, [name, sub]]) => {
      const cards = data.cards.filter((c) => c.status === key && matches(c, q));
      const col = el("section", { class: "col " + key, "aria-label": name });
      const head = el("header");
      const h = el("h3", null, name);
      h.append(el("small", null, sub));
      head.append(h, el("span", { class: "count", title: "Cards in this column" }, String(cards.length)));
      const ul = el("ul", { class: "cards" });
      ul.append(...cards.map(drawCard));
      if (!cards.length) ul.append(el("li", { class: "empty" }, q ? "Nothing matches." : "Nothing here yet."));
      col.append(head, ul);
      return col;
    }));
    // a link to one card (#f12) marks it
    const hash = String(loc.hash || "").match(/^#f(\d+)$/);
    if (hash) doc.querySelector("#f" + hash[1])?.classList.add("linked");
  }

  function drawCard(c) {
    const li = el("li", { class: "card " + c.status, id: "f" + c.id });
    const title = el("p", { class: "title" }, c.title + " ");
    title.append(el("a", { class: "id", href: "#f" + c.id, title: "Link to this card" }, "#" + c.id));
    li.append(title);
    if (c.body) {
      const body = el("p", { class: "body clamped" }, c.body);
      li.append(body);
      if (c.body.length > 220 || c.body.split("\n").length > 4) {
        const more = el("button", { type: "button", class: "more" }, "Show all");
        more.addEventListener("click", () => {
          const shut_ = body.classList.toggle("clamped");
          more.textContent = shut_ ? "Show all" : "Show less";
        });
        li.append(more);
      }
    }
    if (c.note) li.append(el("p", { class: "note" }, c.note));
    if (c.merged?.length) li.append(el("p", { class: "dups" }, "Also asked as: " + c.merged.map((m) => `#${m.id} ${m.title}`).join("; ")));
    const by = el("p", { class: "by" }, "by ");
    by.append(authorNode(c), " · " + when(c.created));
    li.append(by);

    const foot = el("div", { class: "foot" });
    const votes = el("div", { class: "votes", role: "group", "aria-label": `Votes: ${c.up} up, ${c.down} down` });
    const closed = !c.canVote;
    const up = el("button", { type: "button", class: "vote up", "aria-pressed": String(c.myVote === 1), disabled: closed,
      title: closed ? "Voting closed: it shipped" : c.myVote === 1 ? "Take back your up vote" : "Vote up" }, "▲ " + c.up);
    const down = el("button", { type: "button", class: "vote down", "aria-pressed": String(c.myVote === -1), disabled: closed,
      title: closed ? "Voting closed: it shipped" : c.myVote === -1 ? "Take back your down vote" : "Vote down" }, "▼ " + c.down);
    up.setAttribute("aria-label", `Vote up (${c.up} up)`);
    down.setAttribute("aria-label", `Vote down (${c.down} down)`);
    const net = el("span", { class: "net" + (c.net > 0 ? " pos" : c.net < 0 ? " neg" : ""), title: "Score: up minus down" }, (c.net > 0 ? "+" : "") + c.net);
    up.addEventListener("click", () => vote(c, c.myVote === 1 ? 0 : 1));
    down.addEventListener("click", () => vote(c, c.myVote === -1 ? 0 : -1));
    votes.append(up, net, down);
    foot.append(votes);
    if (c.canEdit) {
      const edit = el("button", { type: "button", class: "btn btn-secondary btn-sm" }, data.staff ? "Manage" : "Edit");
      edit.addEventListener("click", () => openManage(c));
      foot.append(edit);
    }
    li.append(foot);
    return li;
  }

  function replaceCard(card) {
    if (!card) return;
    const i = data.cards.findIndex((x) => x.id === card.id);
    if (i >= 0) data.cards[i] = card; else data.cards.push(card);
    sortCards(data.cards);
  }

  async function vote(c, v) {
    if (!data.me) { signIn(); return; }
    const r = await call("/vote", { id: c.id, vote: v }, fetchImpl);
    if (r.signin) { signIn(); return; }
    if (!r.ok) { say($("status"), r.message, "bad"); return; }
    say($("status"), "");
    replaceCard(r.card);
    drawBoard();
    const which = v === -1 || (v === 0 && c.myVote === -1) ? "down" : "up";
    doc.querySelector("#f" + c.id)?.querySelector("." + which)?.focus();
  }

  function signIn() {
    // the card's link (#f12) is kept for the way back from sign-in (website#442)
    const hash = String(loc.hash || "");
    if (/^#f[0-9]+$/.test(hash)) {
      try { store?.setItem(CARD_KEY, hash); } catch { /* private mode */ }
    }
    loc.href = `${PATHS.signIn}?next=${encodeURIComponent(ROADMAP_PATH)}`;
  }

  // ---- suggesting ------------------------------------------------------------------------------
  function counter(input, out, max) {
    const update = () => { out.textContent = `${input.value.length}/${max}`; };
    input.addEventListener("input", update);
    update();
  }

  function columnOptions(select, chosen) {
    select.replaceChildren(...Object.entries(COLUMNS).map(([k, [name]]) => {
      const o = el("option", { value: k }, name);
      o.value = k;
      if (k === chosen) o.selected = true;
      return o;
    }));
    select.value = chosen;
  }

  $("suggest").addEventListener("click", () => {
    if (!data.me) { signIn(); return; }
    $("stitle").maxLength = data.max.title;
    $("sbody").maxLength = data.max.body;
    $("scolfield").hidden = !data.staff;
    columnOptions($("scol"), "suggested");
    say($("sstatus"), "");
    open($("suggestbox"));
    counter($("stitle"), $("tcount"), data.max.title);
    counter($("sbody"), $("bcount"), data.max.body);
    $("stitle").focus();
  });

  $("suggestform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const send = $("ssend");
    send.disabled = true;
    say($("sstatus"), "Adding…");
    const r = await call("", { title: $("stitle").value, body: $("sbody").value, status: data.staff ? $("scol").value : undefined }, fetchImpl);
    send.disabled = false;
    if (r.signin) { signIn(); return; }
    if (!r.ok) { say($("sstatus"), r.message, "bad"); return; }
    shut($("suggestbox"));
    $("stitle").value = $("sbody").value = "";
    replaceCard(r.card);
    $("q").value = "";
    drawBoard();
    say($("status"), r.message, "good");
    const card = doc.querySelector("#f" + r.card.id);
    card?.classList.add("linked");
    card?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  });

  // ---- editing and staff -----------------------------------------------------------------------
  function openManage(c) {
    editing = c;
    $("manage-title").textContent = `Edit card #${c.id}`;
    $("mtitle").value = c.title;
    $("mbody").value = c.body;
    $("mstaff").hidden = !data.staff;
    columnOptions($("mcol"), c.status);
    $("mnote").value = c.note;
    $("minto").value = "";
    say($("mstatus"), "");
    open($("managebox"));
  }

  $("manageform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const c = editing;
    if (!c) return;
    say($("mstatus"), "Saving…");
    if ($("mtitle").value !== c.title || $("mbody").value !== c.body) {
      const r = await call("/edit", { id: c.id, title: $("mtitle").value, body: $("mbody").value }, fetchImpl);
      if (!r.ok) { say($("mstatus"), r.message, "bad"); return; }
      replaceCard(r.card);
    }
    if (data.staff && ($("mcol").value !== c.status || $("mnote").value.trim() !== c.note)) {
      const r = await call("/move", { id: c.id, status: $("mcol").value, note: $("mnote").value }, fetchImpl);
      if (!r.ok) { say($("mstatus"), r.message, "bad"); return; }
      replaceCard(r.card);
    }
    shut($("managebox"));
    drawBoard();
    say($("status"), "Saved.", "good");
  });

  $("mmerge").addEventListener("click", async () => {
    const c = editing;
    const into = parseInt($("minto").value.replace(/^#/, ""), 10);
    if (!c || !into) { say($("mstatus"), "Type the number of the card to keep (shown after its title).", "bad"); return; }
    const r = await call("/merge", { id: c.id, into }, fetchImpl);
    if (!r.ok) { say($("mstatus"), r.message, "bad"); return; }
    data.cards = data.cards.filter((x) => x.id !== c.id);
    replaceCard(r.card);
    shut($("managebox"));
    drawBoard();
    say($("status"), r.message, "good");
  });

  $("mremove").addEventListener("click", async () => {
    const c = editing;
    const ask = win.confirm ?? (() => true);
    if (!c || !ask.call(win, `Take card #${c.id} off the board?`)) return;
    const r = await call("/remove", { id: c.id }, fetchImpl);
    if (!r.ok) { say($("mstatus"), r.message, "bad"); return; }
    data.cards = data.cards.filter((x) => x.id !== c.id);
    shut($("managebox"));
    drawBoard();
    say($("status"), r.message, "good");
  });

  // ---- editing the path (staff) ----------------------------------------------------------------
  function pathRow(m) {
    const li = el("li");
    const title = el("input", { class: "ptitle rm-input", maxlength: "60", "aria-label": "Step", placeholder: "Step" });
    title.value = m.title;
    const state = el("select", { class: "pstate select", "aria-label": "State" });
    state.append(...Object.entries(STATES).map(([k, v]) => { const o = el("option", { value: k }, v); o.value = k; if (k === m.state) o.selected = true; return o; }));
    state.value = m.state;
    const note = el("input", { class: "pnote rm-input", maxlength: "140", "aria-label": "Note", placeholder: "Note (optional)" });
    note.value = m.note;
    li.append(title, state, note);
    return li;
  }

  $("editpath").addEventListener("click", () => {
    $("pathrows").replaceChildren(...data.milestones.map(pathRow));
    say($("pstatus"), "");
    open($("pathbox"));
  });
  $("addstep").addEventListener("click", () => {
    const max = data.max.milestones ?? 12;
    if ($("pathrows").children.length >= max) { say($("pstatus"), `At most ${max} steps.`, "bad"); return; }
    $("pathrows").append(pathRow({ title: "", state: "next", note: "" }));
    $("pathrows").lastElementChild?.querySelector("input")?.focus();
  });
  $("pathform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const milestones = [...$("pathrows").children].map((li) => ({
      title: li.querySelector(".ptitle").value, state: li.querySelector(".pstate").value, note: li.querySelector(".pnote").value,
    }));
    const r = await call("/milestones", { milestones }, fetchImpl);
    if (!r.ok) { say($("pstatus"), r.message, "bad"); return; }
    data.milestones = r.milestones;
    shut($("pathbox"));
    drawPath();
  });

  for (const b of doc.querySelectorAll("[data-close]")) b.addEventListener("click", () => shut(b.closest("dialog")));
  $("q").addEventListener("input", drawBoard);

  // ---- start -----------------------------------------------------------------------------------
  async function load() {
    say($("status"), "Loading…");
    const r = await call("", undefined, fetchImpl);
    if (!r.ok) { say($("status"), r.message, "bad"); return; }
    data = r;
    data.max = { title: 100, body: 1000, note: 140, ...(r.max || {}) };
    sortCards(data.cards);
    say($("status"), "");
    $("suggest").textContent = data.me ? "Suggest an idea" : "Sign in to suggest";
    // back from sign-in with no fragment: the card the pilot left (#f12), kept in sessionStorage
    if (store) {
      let kept = null;
      try { kept = store.getItem(CARD_KEY); store.removeItem(CARD_KEY); } catch { kept = null; }
      if (kept && !loc.hash && /^#f[0-9]+$/.test(kept)) loc.hash = kept;
    }
    drawPath();
    drawBoard();
    const hash = String(loc.hash || "").replace(/[^#\w-]/g, "");
    if (hash.length > 1) doc.querySelector(hash)?.scrollIntoView?.({ block: "center" });
  }
  return load();
}
