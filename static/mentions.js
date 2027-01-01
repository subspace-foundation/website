/* @mentions on the site's pages (website#340), ported from the Dare zone's header (header.js:
   foundationMentionText and foundationMentions): message text with the pilots it mentions as links
   to their profiles, and pilot-name suggestions after "@" in a text field.

   Which names a message mentions is the site service's to say (site-service docs/api.md, "Pilot
   profiles": a wall message's `mentions`); the page only finds them in the text. Suggestions read
   GET /api/names?q=, the name lookup of the inbox part (site-service#133); until the service has it,
   no list opens and typing goes on as usual. Text is only ever set as text. */

/** A pilot's profile page. */
export const pilotHref = (name) => `/pilot/?name=${encodeURIComponent(name)}`;

/** The pieces of `text` with its mentions of `names` found: [{ text }, { text, name }...], in order.
    Each "@Name" (any case) is a mention, the longest name first where two start at the same "@". */
export function mentionParts(text, names) {
  const s = String(text ?? "");
  const found = [...new Set((names ?? []).filter((n) => typeof n === "string" && n))]
    .sort((a, b) => b.length - a.length);
  const lower = s.toLowerCase();
  const parts = [];
  let at = 0;
  while (at < s.length) {
    let best = -1, who = null;
    for (const n of found) {
      const i = lower.indexOf("@" + n.toLowerCase(), at);
      if (i >= 0 && (best < 0 || i < best)) { best = i; who = n; }
    }
    if (best < 0) { parts.push({ text: s.slice(at) }); break; }
    if (best > at) parts.push({ text: s.slice(at, best) });
    parts.push({ text: s.slice(best, best + who.length + 1), name: who });
    at = best + who.length + 1;
  }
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
  if (i < 0 || (i > 0 && /[\p{L}\p{N}]/u.test(v[i - 1]))) return null;
  const q = v.slice(i + 1, end);
  if (q.length < 1 || q.length > 24 || /\n/.test(q)) return null;
  return { start: i, q };
}

/** Suggests pilot names in `field` (a textarea or input) after "@" and a letter or two: up to six,
    from GET /api/names?q=; Enter, Tab or a click puts "@Name " in. `env`: { fetch } for tests. */
export function attachMentions(doc, field, env = {}) {
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const pop = doc.createElement("ul");
  pop.className = "mentionpop";
  pop.setAttribute("role", "listbox");
  pop.hidden = true;
  field.insertAdjacentElement?.("afterend", pop);
  let start = -1, items = [], pick = 0, ticket = 0;
  const close = () => { pop.hidden = true; items = []; };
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
    const v = field.value, end = field.selectionStart ?? v.length;
    field.value = v.slice(0, start) + "@" + n + " " + v.slice(end);
    const pos = start + n.length + 2;
    field.setSelectionRange?.(pos, pos);
    close();
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }
  field.addEventListener("input", async () => {
    const t = typedMention(field.value, field.selectionStart ?? field.value.length);
    if (!t) return close();
    start = t.start;
    const mine = ++ticket;
    try {
      const r = await fetchImpl(`/api/names?q=${encodeURIComponent(t.q)}`,
        { method: "GET", credentials: "same-origin", headers: { Accept: "application/json" } });
      const b = r.ok ? await r.json() : null;
      if (mine !== ticket) return;
      items = (Array.isArray(b?.names) ? b.names : []).filter((n) => typeof n === "string").slice(0, 6);
      pick = 0;
      render();
    } catch { close(); }
  });
  field.addEventListener("keydown", (e) => {
    if (pop.hidden || !items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); pick = (pick + 1) % items.length; render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); pick = (pick - 1 + items.length) % items.length; render(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopPropagation?.(); choose(items[pick]); }
    else if (e.key === "Escape") close();
  });
  field.addEventListener("blur", () => setTimeout(close, 150));
  return pop;
}
