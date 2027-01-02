// Your inbox (/inbox/): direct messages between your pilot names and other pilots, and notes from
// the walls (messages on your wall, replies in your threads, @mentions of your names). Ported
// from the Dare zone's inbox page, on the site service's inbox routes (site-service docs/api.md
// "Inbox"). #notes opens the notes; ?to=<name> starts a conversation with that pilot.
//
// A conversation joins one of the account's pilot names and one of theirs: it says which of the
// account's names ("as") when the account holds more than one, and every message sent from it
// sends that name, so the service never has to guess. A pilot who has let their name go (or
// whose profile the admins hid) stays in the list, unlinked, and takes no new messages. Everything
// pilots wrote is set as text. What is typed in a conversation is kept while the pilot looks at
// another, in the page's memory only: leaving or reloading the page drops it.

import { api, messageFor, signInHref } from "./account.js";
import { attachMentions, pilotHref } from "./mentions.js";

/** What a note says happened. */
export const SAID = Object.freeze({
  reply: "replied in your thread",
  mention: "mentioned you",
  wall: "wrote on your wall",
});

const STAMP = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
/** When a message, conversation or note was written: how long ago within the hour, else its
    date and time of day in the pilot's own locale (with the year when it is not this year's). */
export function stampWords(unix, now = Date.now(), locale = undefined) {
  const s = Math.max(0, now / 1000 - unix);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const d = new Date(unix * 1000);
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" };
  return new Intl.DateTimeFormat(locale, { ...STAMP, ...year }).format(d);
}

/** The link a note opens: the message on the wall it was left on. */
export const noteHref = (n) => `${pilotHref(n.wall)}#post-${n.id}`;

/** The query that opens a conversation: by one of its messages, or by the other name and the
    account's own. */
export function threadPath(by, before) {
  const q = new URLSearchParams();
  if (by.message) q.set("message", String(by.message));
  else {
    q.set("with", by.with);
    if (by.as) q.set("as", by.as);
  }
  if (before) q.set("before", String(before));
  return `/api/me/messages?${q}`;
}

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** Whether `node` is `box` or inside it. */
function isIn(node, box) {
  if (box.contains) return box.contains(node);
  for (let n = node; n; n = n.parent) if (n === box) return true;
  return false;
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-inbox]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const win = env.window || globalThis;
  const hist = env.history || globalThis.history;
  const now = env.now || (() => Date.now());
  const call = (path, init) => api(path, init, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const bdi = (text) => el("bdi", "", text);
  const say = (text, kind = "err") => { const m = $("#ib-msg"); m.textContent = text || ""; m.dataset.kind = text ? kind : ""; };
  const setCount = (node, n) => { node.hidden = !n; node.textContent = n ? String(n) : ""; };
  // the same words twice in a row differ by a space, so they are announced again
  const live = (text) => { const l = $("#ib-live"); l.textContent = l.textContent === text ? text + "\u00a0" : text; };
  const convKey = (c) => [c.as, c.with, c.linked].map(String).join("\u0000").toLowerCase();
  const sameConv = (a, b) => !!a && !!b && convKey(a) === convKey(b);
  // The two names: what drafts, failed sends and the focus are kept by. A name let go and taken
  // again gives a second conversation of the same two names (the old one stays, unlinked). The
  // service names no holder, so the page goes by message ids, which only grow: a holder's
  // unlinked conversation ends at its newest message (it takes no more), and everything to a
  // later holder comes after it. So an open conversation showing any message up to that id is
  // that holder's (or shows theirs) and closes when the list shows them let go; a draft or failed
  // send notes the newest message shown when it was written, and opens again only in a
  // conversation that still shows that message, which a later holder's never does. One written
  // with no message shown opens in a conversation of the two names again: nothing was said yet.
  const pairOf = (c) => [c.as, c.with].map(String).join("\u0000").toLowerCase();
  // the unlinked conversations the last list read shows ("pair#id")
  let goneShown = new Set();
  /** The newest message id of a let-go holder of pair `k` at or after message `id`, or 0. */
  function goneSince(k, id) {
    let at = 0;
    for (const g of goneShown) {
      const i = g.lastIndexOf("#");
      const n = Number(g.slice(i + 1));
      if (g.slice(0, i) === k && n >= id && n > at) at = n;
    }
    return at;
  }
  /** The ids of the messages the open conversation shows. */
  const shownIds = () => Array.from($("#ib-msglist").children).map((li) => Number(li.dataset.id) || 0).filter((n) => n > 0);
  /** The newest message the open conversation shows, or 0. */
  const newestShown = () => Math.max(0, ...shownIds());

  let myNames = [];

  /** The holder of conversation `c`'s other name, up to its message `c.id`, let it go: if the open
      conversation shows any of their messages (a send from a stale page may have mixed a next
      holder's in), it shows as let go. */
  function letGoOf(c) {
    if (open && open.linked && pairOf(open) === pairOf(c) && shownIds().some((id) => id <= c.id)) closeOpen();
  }
  /** The open conversation's holder let the name go: it shows so, its box emptied (it can't be
      sent, and the next holder must never get it), focus out of what is hidden. */
  function closeOpen() {
    const a = doc.activeElement;
    const moving = isIn(a, $("#ib-compose")) || a === $("#ib-profile");
    open = { ...open, linked: false };
    $("#ib-text").value = "";
    $("#ib-compose").hidden = true;
    $("#ib-profile").hidden = true;
    const gone = $("#ib-gone");
    gone.hidden = false;
    gone.replaceChildren(bdi(open.with), " takes no new messages: the name was let go, or the profile is hidden. The conversation stays here.");
    if (moving) $("#ib-with").focus();
  }
  let data = null;
  /** The open conversation: { with, as, linked, oldest }, or null. */
  let open = null;
  let openTicket = 0;
  // messages added to the open conversation by a send or the header's news, so far
  let merges = 0;
  let loadTicket = 0;
  let sending = false;
  // what is typed in each conversation, and the words of a send that failed there after the
  // pilot had gone elsewhere, by the two names (pairOf): { text, upto, after } (mark()), `upto` the newest
  // message shown when it was written (see pairOf)
  const drafts = new Map(), failed = new Map();
  const textOf = (m, k) => (m.has(k) ? m.get(k).text : "");
  // the send on its way: its conversation, the box as it went, and whether the pilot has only
  // added to it since (cleared or changed, what they typed is theirs and is left as it is)
  let pending = null;
  // conversations being read whole: until they answer, the one shown may not stay
  let opening = 0;
  /** `value` less the start that was `sent` (what was typed after it stays). */
  function unsent(value, sent) {
    const v = String(value || "").trimStart();
    return v.startsWith(sent) ? v.slice(sent.length).trimStart() : value;
  }
  /** Leaves the open conversation: what its box holds is kept for it (not for one that takes no
      messages: the box is never its to keep, and the next holder of the name must not get it). */
  function keepDraft() {
    // An empty box keeps nothing, and leaves a draft this conversation didn't open with as it
    // was (it may be the same holder's, further back than the page read). One that takes no
    // messages has an empty box and opens with no draft.
    if (!open || (!open.kept && !$("#ib-text").value)) return;
    drafts.set(pairOf(open), { text: $("#ib-text").value, ...mark(), line: open.line });
  }
  /** Where a draft or failure is written: `upto` the newest message shown, and `after` the newest
      conversation the list knew (with nothing shown, a holder who writes after it and lets the
      name go shows up past it). */
  const mark = () => ({ upto: newestShown(), after: data ? Math.max(0, ...data.conversations.map((c) => c.id)) : 0 });
  let reading = false;

  const signedOut = () => {
    $("#ib-page").hidden = true;
    $("#ib-signin-link").href = signInHref(loc.href);
    $("#ib-signin").hidden = false;
    $("#ib-state").textContent = "";
  };
  const isMine = (name) => myNames.some((n) => same(n, name));
  const tell = () => { try { win.foundationCheckInbox?.(); } catch { /* the header may be missing */ } };

  /* ------------------------------------------------------------------ tabs */

  const tabs = () => Array.from(root.querySelectorAll(".ib-tab"));
  function showTab(name, focus = false) {
    for (const b of tabs()) {
      const on = b.dataset.tab === name;
      b.setAttribute("aria-selected", String(on));
      b.setAttribute("tabindex", on ? "0" : "-1");
      if (on && focus) b.focus();
    }
    $("#ib-messages").hidden = name !== "messages";
    $("#ib-notes").hidden = name !== "notes";
    try { hist?.replaceState?.(null, "", `${loc.pathname}${loc.search || ""}#${name}`); } catch { /* sandboxed */ }
    if (name === "notes") void readNotes();
  }
  const current = () => (tabs().find((b) => b.getAttribute("aria-selected") === "true") || {}).dataset?.tab;
  for (const b of tabs()) {
    b.addEventListener("click", () => showTab(b.dataset.tab));
    // the tabs are one stop: arrows move between them
    b.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      showTab(current() === "messages" ? "notes" : "messages", true);
    });
  }

  /* ------------------------------------------------------------------ notes */

  function noteLine(n) {
    const li = el("li", "ib-note" + (n.read ? "" : " unread"));
    const a = el("a", "ib-note-link");
    a.href = noteHref(n);
    const head = el("span", "ib-note-head");
    const who = el("b");
    who.append(bdi(n.actor));
    head.append(who, ` ${SAID[n.kind] || "wrote"}`);
    if (n.kind !== "wall") {
      if (isMine(n.wall)) head.append(" on your wall");
      else head.append(" on ", bdi(n.wall), "'s wall");
    }
    if (myNames.length > 1) {
      const to = el("span", "ib-to-name", " · to ");
      to.append(bdi(n.to));
      head.append(to);
    }
    const t = el("time", "ib-time", stampWords(n.created_at, now()));
    t.setAttribute("datetime", new Date(n.created_at * 1000).toISOString());
    const text = el("p", "ib-note-text", n.text);
    text.setAttribute("dir", "auto");
    a.append(head, t, text);
    li.append(a);
    return li;
  }

  async function readNotes() {
    if (!data || !data.counts.notes || reading) return;
    reading = true;
    const upto = data.counts.latest;
    const r = await call("/api/me/inbox/read", { method: "POST", body: { upto } });
    reading = false;
    if (r.status === 401) return signedOut();
    if (!r.ok || !r.data) return;
    data.counts = { ...data.counts, ...r.data };
    setCount($("#ib-notecount"), data.counts.notes);
    tell();
  }

  /* ---------------------------------------------------------- conversations */

  function convLine(c) {
    const li = el("li");
    const isOpen = sameConv(open, c);
    const b = el("button", "ib-conv" + (c.unread ? " unread" : "") + (isOpen ? " current" : ""));
    b.type = "button";
    b.dataset.key = pairOf(c);
    b.dataset.linked = String(c.linked);
    b.dataset.id = String(c.id);
    if (isOpen) b.setAttribute("aria-current", "true");
    const top = el("span", "ib-conv-top");
    const who = el("b", "ib-conv-with");
    who.append(bdi(c.with));
    top.append(who);
    if (!c.linked) top.append(el("span", "ib-dim", " (takes no messages)"));
    if (myNames.length > 1) {
      const as = el("span", "ib-dim", " as ");
      as.append(bdi(c.as));
      top.append(as);
    }
    top.append(el("time", "ib-time", stampWords(c.at, now())));
    const last = el("span", "ib-conv-last", (c.from_me ? "You: " : "") + c.last);
    last.setAttribute("dir", "auto");
    b.append(top, last);
    if (c.unread) b.append(el("span", "ib-count", String(c.unread)));
    b.addEventListener("click", () => void openThread({ message: c.id }));
    li.append(b);
    return li;
  }

  /** Shows `data`. A conversation or note that had the focus has it again once redrawn (a
      conversation also once its pilot let the name go, not the next holder's), or, when it is
      gone, the line now in its place (the tab when the list is empty). */
  function render() {
    const had = doc.activeElement;
    const inList = (id) => !!had && isIn(had, $(id));
    const convFocus = inList("#ib-convlist") ? had.dataset && had.dataset.key : null;
    const convId = convFocus ? had.dataset.id : null;
    const convLinked = convFocus ? had.dataset.linked : null;
    // what the list shows now, not what it once showed: a profile hidden and shown again is
    // linked again, and may be written on past the id it was hidden at
    const gone = data.conversations.filter((c) => !c.linked);
    goneShown = new Set(gone.map((c) => `${pairOf(c)}#${c.id}`));
    for (const c of gone) letGoOf(c);
    const noteFocus = inList("#ib-notelist") ? had.getAttribute && had.getAttribute("href") : null;
    const lines = (list, cls) => Array.from($(list).querySelectorAll(cls));
    const place = convFocus ? lines("#ib-convlist", ".ib-conv").indexOf(had)
      : noteFocus ? lines("#ib-notelist", ".ib-note-link").indexOf(had) : -1;
    setCount($("#ib-notecount"), data.counts.notes);
    setCount($("#ib-msgcount"), data.counts.messages);
    $("#ib-notelist").replaceChildren(...data.notes.map(noteLine));
    $("#ib-notenone").hidden = data.notes.length > 0;
    $("#ib-convlist").replaceChildren(...data.conversations.map(convLine));
    $("#ib-convnone").hidden = data.conversations.length > 0;
    if (!convFocus && !noteFocus) return;
    const now = convFocus ? lines("#ib-convlist", ".ib-conv") : lines("#ib-notelist", ".ib-note-link");
    const again = (convFocus && now.find((x) => x.dataset.key === convFocus && x.dataset.id === convId))
      || (convFocus && now.find((x) => x.dataset.key === convFocus && x.dataset.linked === convLinked))
      || now.find((x) => (convFocus ? x.dataset.key === convFocus : x.getAttribute("href") === noteFocus))
      || now[Math.min(Math.max(place, 0), now.length - 1)]
      || $(convFocus ? "#ib-tab-messages" : "#ib-tab-notes");
    again.focus();
  }

  /** Reads the inbox again and shows it; a read that is overtaken by a later one is dropped. */
  async function refresh() {
    const mine = ++loadTicket;
    const r = await call("/api/me/inbox");
    if (mine !== loadTicket) return false;
    if (r.status === 401) { signedOut(); return false; }
    if (!r.ok || !r.data) return false;
    data = r.data;
    render();
    if (current() === "notes") void readNotes();
    return true;
  }

  function msgLine(m) {
    const li = el("li", "ib-dm" + (m.mine ? " mine" : ""));
    li.dataset.id = String(m.id);
    const p = el("p", "ib-dm-text", m.text);
    p.setAttribute("dir", "auto");
    const t = el("time", "ib-time", stampWords(m.created_at, now()));
    t.setAttribute("datetime", new Date(m.created_at * 1000).toISOString());
    li.append(p, t);
    return li;
  }

  /** Puts the messages the open conversation doesn't show yet each in its place by id (one
      that came before a message the pilot just sent goes above it); the ones put. */
  function place(messages) {
    const list = $("#ib-msglist");
    const shown = new Set(Array.from(list.children).map((li) => li.dataset.id));
    const added = messages.filter((m) => !shown.has(String(m.id)));
    for (const m of added) {
      const next = Array.from(list.children).find((li) => Number(li.dataset.id) > m.id) || null;
      list.insertBefore(msgLine(m), next);
    }
    return added;
  }

  /** Adds what is new to the open conversation (see place); the ones added. */
  function addNew(messages) {
    const list = $("#ib-msglist");
    // follows the end only for a pilot who was reading it
    const atEnd = !(list.scrollHeight > list.scrollTop + list.clientHeight + 40);
    const added = place(messages);
    if (!added.length) return added;
    merges++;
    $("#ib-empty").hidden = true;
    if (atEnd) list.scrollTop = list.scrollHeight || 0;
    return added;
  }

  /** Shows the conversation `by` (see threadPath); `older` adds the page before the oldest shown.
      `quiet`, for the header's news and after a send, adds only what is new to the open one,
      each in its place: it takes no ticket, so it never cancels what the pilot asked for, and it
      is kept whenever the same conversation is still open, whatever finished first. */
  async function openThread(by, { older = false, quiet = false } = {}) {
    const mine = quiet ? null : ++openTicket;
    const was = open, before = merges;
    const whole = !quiet && !older;
    if (whole) opening++;
    const r = await call(threadPath(by, older ? open && open.oldest : null));
    if (whole) opening--;
    if (r.status === 401 && (quiet || mine === openTicket)) return signedOut();
    if (quiet) {
      if (sameConv(open, was) && r.ok && r.data) {
        const theirs = addNew(r.data.messages || []).filter((m) => !m.mine);
        if (theirs.length) live(`New message from ${r.data.with}.`);
      }
      // the lists and the header catch up, whether or not this was kept
      void refresh().then(tell);
      return;
    }
    if (mine !== openTicket) return;
    if (!r.ok || !r.data) { say(messageFor(r)); return; }
    const t = r.data;
    const list = $("#ib-msglist");
    const items = (t.messages || []).map(msgLine);
    if (older) {
      // each in its place, leaving out any a merge already shows
      place(t.messages || []);
    } else {
      keepDraft();
      open = { with: t.with, as: t.as, linked: t.linked, oldest: null };
      const k = pairOf(open);
      const ids = (t.messages || []).map((m) => m.id);
      // shows a holder the list already shows let go (the answer was older than the list)
      // (Math.min of no ids is Infinity: no holder let go after it)
      const late = t.linked && goneSince(k, Math.min(...ids)) > 0;
      // The pair's draft and failure are this conversation's only if it still shows the message
      // they were written against (or, written with none, it still has none): the list may not
      // show yet that the name changed hands. A conversation that takes no messages has no box,
      // and never takes them.
      const ours = (e) => !!e && t.linked && !late && (e.upto === 0 ? !goneSince(k, e.after + 1) : ids.includes(e.upto));
      open.kept = ours(drafts.get(k));
      // the same holder's conversation, through every reopen: one that opens with its draft
      // carries on its token (what a send that ends elsewhere writes its draft by)
      open.line = open.kept ? drafts.get(k).line : {};
      $("#ib-text").value = open.kept ? drafts.get(k).text : "";
      list.replaceChildren(...items);
      $("#ib-to").hidden = true;
      $("#ib-with").replaceChildren(bdi(t.with));
      const prof = $("#ib-profile");
      prof.hidden = !t.linked;
      prof.href = pilotHref(t.with);
      const asNote = $("#ib-as-note");
      asNote.hidden = myNames.length < 2;
      asNote.replaceChildren("You write as ", bdi(t.as), ".");
      $("#ib-compose").hidden = !t.linked;
      const gone = $("#ib-gone");
      gone.hidden = t.linked;
      gone.replaceChildren(bdi(t.with), " takes no new messages: the name was let go, or the profile is hidden. The conversation stays here.");
      $("#ib-empty").hidden = items.length > 0;
      $("#ib-empty").replaceChildren("No messages with ", bdi(t.with), " yet. Say hello.");
      const fail = failed.get(k);
      say(ours(fail) ? fail.text : "");
      if (ours(fail)) failed.delete(k);
      if (t.linked) $("#ib-text").focus(); else $("#ib-with").focus();
      if (late) closeOpen();
    }
    if (t.messages && t.messages.length) open.oldest = t.messages[0].id;
    $("#ib-older").hidden = !t.more;
    if (!older) list.scrollTop = list.scrollHeight || 0;
    // a send or news merged while this read was on its way may be older than it: read again
    if (!older && merges !== before && open.linked) {
      void openThread({ with: open.with, as: open.as }, { quiet: true });
      return;
    }
    // its messages are read now
    void refresh().then(tell);
  }

  async function send(e) {
    e?.preventDefault?.();
    if (!open || !open.linked || sending) return;
    const text = $("#ib-text").value.trim();
    if (!text) { say("Write something first."); $("#ib-text").focus(); return; }
    sending = true;
    $("#ib-send").disabled = true;
    const to = open, k = pairOf(to);
    // a failure said earlier is old news once this one goes
    failed.delete(k);
    const went = { k, box: $("#ib-text").value, added: true, ...mark() };
    pending = went;
    const r = await call("/api/me/messages", { method: "POST", body: { to: to.with, as: to.as, text } });
    sending = false;
    pending = null;
    $("#ib-send").disabled = false;
    if (r.status === 401) return signedOut();
    // A holder let go while it went: their open conversation is closed (not `here`), and what is
    // kept for it notes their message (`upto`), so it never opens for a next holder.
    // the same conversation still open: the same two names, and still showing the message it was
    // written against (a next holder's, opened meanwhile, never does)
    const here = sameConv(open, to) && (went.upto === 0 || shownIds().includes(went.upto));
    // what the conversation's box holds now: on the page, or kept while another is open
    const box = () => (here ? $("#ib-text").value : textOf(drafts, k));
    const where = { upto: went.upto, after: went.after };
    // kept for its own conversation: never over a draft written in another of the two names
    // (a next holder's, opened meanwhile); one kept on leaving it, even after reopening it (news
    // may have come in meanwhile, so its `upto` is later), is its own
    const setBox = (v) => {
      if (here) $("#ib-text").value = v;
      else if (!drafts.has(k) || drafts.get(k).upto === went.upto || drafts.get(k).line === to.line) drafts.set(k, { text: v, ...where, line: to.line });
    };
    if (!r.ok || !r.data || !r.data.sent) {
      // under its own conversation, with its text kept there: put back in front of what the
      // pilot typed instead, if they cleared or changed it meanwhile
      const words = `Not sent to ${to.with}. ${messageFor(r)}`;
      const now = box();
      if (!now.trimStart().startsWith(text)) setBox(now.trim() ? `${text}\n${now}` : text);
      // another conversation may be on its way to replace this one: kept for this one too
      if (here && opening) failed.set(k, { text: words, ...where });
      // the list, read again, shows whether the name was let go
      void refresh();
      if (here) { say(words); $("#ib-msg").focus(); return; }
      failed.set(k, { text: words, ...where });
      live(words);
      return;
    }
    // what was added while it went stays in the box; a box cleared or changed is left as it is
    if (went.added) setBox(unsent(box(), text));
    if (here) say("");
    // shown only in its own conversation: the pilot may have opened another meanwhile
    if (here) {
      addNew([r.data.sent]);
      $("#ib-msglist").scrollTop = $("#ib-msglist").scrollHeight || 0;
      $("#ib-text").focus();
      // and whatever came in the conversation before it, in its place
      void openThread({ with: to.with, as: to.as }, { quiet: true });
    } else {
      void refresh();
    }
  }

  /* ------------------------------------------------------------ new message */

  function fillAs() {
    const sel = $("#ib-as");
    const keep = sel.value;
    const opts = [["", "Choose a name"], ...myNames.map((n) => [n, n])].map(([v, label]) => {
      const o = el("option", "", label);
      o.value = v;
      return o;
    });
    sel.replaceChildren(...opts);
    sel.value = myNames.some((n) => n === keep) ? keep : "";
    $("#ib-as-wrap").hidden = myNames.length < 2;
  }

  function newMessage(to = "") {
    ++openTicket;
    keepDraft();
    open = null;
    $("#ib-msglist").replaceChildren();
    $("#ib-compose").hidden = true;
    $("#ib-older").hidden = true;
    $("#ib-profile").hidden = true;
    $("#ib-gone").hidden = true;
    $("#ib-as-note").hidden = true;
    $("#ib-with").replaceChildren("New message");
    $("#ib-empty").hidden = true;
    fillAs();
    $("#ib-to").hidden = false;
    $("#ib-to-name").value = to;
    say("");
    for (const b of Array.from(root.querySelectorAll(".ib-conv"))) {
      b.className = b.className.replace(/\s*\bcurrent\b/g, "");
      b.removeAttribute?.("aria-current");
    }
    if (to && myNames.length > 1) $("#ib-as").focus(); else $("#ib-to-name").focus();
  }

  function openNamed(e) {
    e?.preventDefault?.();
    const name = $("#ib-to-name").value.trim();
    if (!name) { say("Type the pilot name to write to."); $("#ib-to-name").focus(); return; }
    let as = myNames[0];
    if (myNames.length > 1) {
      as = $("#ib-as").value;
      if (!as) { say("Choose which of your names to write as."); $("#ib-as").focus(); return; }
    }
    return openThread({ with: name, as });
  }

  /* ------------------------------------------------------------------- load */

  async function load() {
    const [me, first] = await Promise.all([call("/api/me"), call("/api/me/inbox")]);
    if (me.status === 401 || first.status === 401) return signedOut();
    if (!me.ok || !first.ok || !first.data) {
      $("#ib-state").textContent = messageFor(me.ok ? first : me);
      return;
    }
    myNames = Array.isArray(me.data && me.data.names)
      ? me.data.names.map((n) => n && n.name).filter((n) => typeof n === "string" && n) : [];
    data = first.data;
    $("#ib-state").textContent = "";
    $("#ib-page").hidden = false;
    render();
    showTab(loc.hash === "#notes" ? "notes" : "messages");
    // ?to=<name>: the new-message form with the name in; with one name of its own the
    // conversation opens at once (and the form stays, with the reason, if it can't)
    const to = (new URLSearchParams(loc.search || "").get("to") || "").trim();
    if (to) {
      newMessage(to);
      if (myNames.length === 1) await openNamed();
    }
  }

  // name suggestions after "@" in a message, and for the name in "To"
  attachMentions(doc, $("#ib-text"), { fetch: fetchImpl });
  attachMentions(doc, $("#ib-to-name"), { fetch: fetchImpl, at: false });
  $("#ib-compose").addEventListener("submit", send);
  // while a send is on its way: has the pilot only added to what went?
  $("#ib-text").addEventListener("input", () => {
    if (pending && open && pairOf(open) === pending.k && !$("#ib-text").value.startsWith(pending.box)) pending.added = false;
  });
  $("#ib-text").addEventListener("keydown", (e) => {
    // Enter in an open list of names picks one (the list's own listener, added first, marks the
    // event handled); Ctrl or Cmd+Enter closes the list and sends as typed
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    void send();
  });
  $("#ib-new").addEventListener("click", () => newMessage());
  $("#ib-to").addEventListener("submit", openNamed);
  $("#ib-older").addEventListener("click", () => {
    if (open) void openThread(open.linked ? { with: open.with, as: open.as } : { message: open.oldest }, { older: true });
  });

  // The header checks the inbox every half minute; when something new has come, bring the lists
  // (and the open conversation) up to date.
  let lastMsgs = null, lastNote = null;
  win.addEventListener?.("foundation:inbox", (e) => {
    const d = (e && e.detail) || {};
    const msgs = Number(d.messages) || 0, note = Number(d.latest) || 0;
    const more = (lastMsgs !== null && msgs > lastMsgs) || (lastNote !== null && note > lastNote);
    lastMsgs = msgs;
    lastNote = note;
    if (!more || !data) return;
    void refresh().then((ok) => {
      if (!ok || !open || !open.linked) return;
      const c = data.conversations.find((x) => sameConv(x, open));
      if (c && c.unread) void openThread({ with: open.with, as: open.as }, { quiet: true });
    });
  });

  const ready = load();
  return { ready, refresh, openThread, newMessage, showTab };
}
