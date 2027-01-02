/* @mentions on the site's pages (website#340), ported from the Dare zone's header (header.js:
   foundationMentionText and foundationMentions): message text with the pilots it mentions as links
   to their profiles, and pilot-name suggestions after "@" in a text field.

   Which names a message mentions is the site service's to say (site-service docs/api.md, "Pilot
   profiles": a wall message's `mentions`); the page only finds them in the text. Suggestions read
   GET /api/names?q=, the site service's name lookup (docs/api.md "Inbox"): it answers a prefix of
   2 or more characters; where it is missing, no list opens and typing goes on as usual. Text is
   only ever set as text. */

/** A pilot's profile page. */
export const pilotHref = (name) => `/pilot/?name=${encodeURIComponent(name)}`;

const WORDY = /[\p{Alphabetic}\p{N}]/u;
/** The first 10 "@" signs count, and at most 5 names, as the service counts them. */
export const MENTION_SIGNS = 10;
export const MAX_MENTIONS = 5;
/** Whether the character (a whole code point, as the service reads text) before or at `i` is a
    letter or digit. */
const wordyBefore = (s, i) => WORDY.test([...s.slice(Math.max(0, i - 2), i)].at(-1) || "");
const wordyAt = (s, i) => i < s.length && WORDY.test(String.fromCodePoint(s.codePointAt(i)));
/** A name compared as the service compares names: ASCII letters in either case. */
const key = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The pieces of `text` with its mentions of `names` found: [{ text }, { text, name }...], in order.
    Only what the service counts is a mention (site-service docs/api.md, "The wall"): an "@" (the
    ASCII sign) that doesn't follow a letter or digit, among the message's first 10 such signs,
    then a listed name (ASCII case aside) that ends where a word does; the longest name first
    where two fit. The service records each name once and stops at the fifth, so a later "@" of
    one of those five names is that same mention and is linked too. The page knows only the names
    still listed (a name that has since changed hands
    is dropped from `mentions`), so where such a name was counted the page can't know it. */
export function mentionParts(text, names) {
  const s = String(text ?? "");
  const found = [...new Set((names ?? []).filter((n) => typeof n === "string" && n))]
    .sort((a, b) => b.length - a.length);
  // compared at each "@" in the text itself, so the cuts are where the text has them
  const same = (i, n) => key(s.slice(i + 1, i + 1 + n.length)) === key(n) && !wordyAt(s, i + 1 + n.length);
  const parts = [];
  let at = 0, from = 0, signs = 0;
  const named = new Set();
  for (let i = s.indexOf("@"); i >= 0; i = s.indexOf("@", i + 1)) {
    if (i > 0 && wordyBefore(s, i)) continue; // an address, not a mention
    if (++signs > MENTION_SIGNS) break;
    if (i < from) continue;
    const who = found.find((n) => same(i, n));
    if (!who) continue;
    if (named.size >= MAX_MENTIONS && !named.has(key(who))) continue;
    named.add(key(who));
    if (i > at) parts.push({ text: s.slice(at, i) });
    parts.push({ text: s.slice(i, i + who.length + 1), name: who });
    at = from = i + who.length + 1;
  }
  if (at < s.length) parts.push({ text: s.slice(at) });
  return parts;
}

/** Fills `node` with `text`, its mentions of `names` as links to their profiles. */
export function mentionText(doc, node, text, names) {
  node.replaceChildren(...mentionParts(text, names).map((p) => {
    if (!p.name) return p.text;
    const a = doc.createElement("a");
    a.className = "mention";
    a.href = pilotHref(p.name);
    a.textContent = p.text;
    return a;
  }));
}

/** The name being typed after "@" just before `end` in `value`: { start, q }, or null. An "@" after
    a letter or digit is an address, not a mention; a name is at most 24 characters on one line. */
export function typedMention(value, end) {
  const v = String(value ?? "");
  const i = v.lastIndexOf("@", end - 1);
  if (i < 0 || (i > 0 && wordyBefore(v, i))) return null;
  const q = v.slice(i + 1, end);
  if (q.length < 1 || q.length > 24 || /\n/.test(q)) return null;
  return { start: i, q };
}

/** The least a name lookup answers: 2 characters (site-service docs/api.md "Inbox"). */
export const LOOKUP_MIN = 2;

/** Suggests pilot names in `field` (a textarea or input) after "@" and two letters or more: up to
    six, from GET /api/names?q=; Enter, Tab or a click puts "@Name " in. With `env.at` false the
    field holds one name (a message's "To"): suggestions follow what it holds, and the one picked
    replaces it. An answer for something no longer typed (the message was sent, the "@" is gone)
    is dropped. `env`: { fetch, at } (fetch for tests). */
export function attachMentions(doc, field, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const at = env.at !== false;
  /** What is being typed: { start, q }, or null. */
  const typed = () => {
    if (at) return typedMention(field.value, field.selectionStart ?? field.value.length);
    const q = String(field.value ?? "").trim();
    return q.length <= 24 && !/\n/.test(q) ? { start: 0, q } : null;
  };
  const pop = doc.createElement("ul");
  pop.className = "mentionpop";
  pop.setAttribute("role", "listbox");
  pop.hidden = true;
  field.insertAdjacentElement?.("afterend", pop);
  let start = -1, items = [], pick = 0, ticket = 0, chosen = false;
  // closing drops any answer still on its way, so a late one can't open the list again
  const close = () => { ticket++; pop.hidden = true; items = []; };
  function render() {
    pop.replaceChildren(...items.map((n, i) => {
      const li = doc.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === pick));
      li.textContent = n;
      li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(n); });
      return li;
    }));
    pop.hidden = items.length === 0;
  }
  function choose(n) {
    if (at) {
      const v = field.value, end = field.selectionStart ?? v.length;
      field.value = v.slice(0, start) + "@" + n + " " + v.slice(end);
      const pos = start + n.length + 2;
      field.setSelectionRange?.(pos, pos);
    } else field.value = n;
    close();
    chosen = true; // the name is in: no list for it
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }
  field.addEventListener("input", async () => {
    if (chosen) { chosen = false; return close(); }
    const t = typed();
    if (!t || [...t.q].length < LOOKUP_MIN) return close();
    start = t.start;
    const mine = ++ticket;
    try {
      const r = await fetchImpl(`/api/names?q=${encodeURIComponent(t.q)}`,
        { method: "GET", credentials: "same-origin", headers: { Accept: "application/json" } });
      const b = r.ok ? await r.json() : null;
      // dropped when something newer was asked, or the box no longer holds what was asked
      const still = typed();
      if (mine !== ticket || !still || still.q !== t.q) return;
      items = (Array.isArray(b?.names) ? b.names : []).filter((n) => typeof n === "string").slice(0, 6);
      pick = 0;
      render();
    } catch { if (mine === ticket) close(); }
  });
  field.addEventListener("keydown", (e) => {
    if (pop.hidden || !items.length) return;
    // Ctrl/Cmd+Enter sends the message as typed: the list closes and picks nothing
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) return close();
    if (e.key === "ArrowDown") { e.preventDefault(); pick = (pick + 1) % items.length; render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); pick = (pick - 1 + items.length) % items.length; render(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopPropagation?.(); choose(items[pick]); }
    else if (e.key === "Escape") close();
  });
  field.addEventListener("blur", () => setTimeout(close, 150));
  return pop;
}
