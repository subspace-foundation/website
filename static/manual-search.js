// The Pack Manual's search (/docs/manual/, website#34): reads the build's static index
// (search.json: one entry per section of each page, and one per Reference entry) the first time
// the box is used, and lists the entries holding every word typed, best first. Nothing leaves the
// browser. Without this script the box stays hidden and the chapter list does the job.

/** Lower-case words of a query, at most 8. */
export function words(q) {
  return String(q).toLowerCase().split(/[^a-z0-9_.]+/).filter(Boolean).slice(0, 8);
}

/** Entries holding every word, best first: a word in the title counts most, then the section, then the text. */
export function search(entries, q, limit = 12) {
  const ws = words(q);
  if (!ws.length) return [];
  const scored = [];
  for (const e of entries) {
    const title = String(e.title).toLowerCase();
    const section = String(e.section || "").toLowerCase();
    const text = String(e.text || "").toLowerCase();
    let score = 0;
    for (const w of ws) {
      if (title.includes(w)) score += 10;
      else if (section.includes(w)) score += 5;
      else if (text.includes(w)) score += 1;
      else { score = 0; break; }
    }
    if (score) scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(s => s.e);
}

function start() {
  const input = document.getElementById("manual-q");
  if (!input) return;
  const form = input.form;
  const list = document.getElementById("manual-results");
  const count = document.getElementById("manual-count");
  const chapters = document.getElementById("manual-chapters");
  let entries = null;
  let loading = null;
  let failed = false;
  form.hidden = false;
  form.addEventListener("submit", ev => {
    ev.preventDefault();
    const first = list.querySelector("a");
    if (first) location.href = first.href;
  });

  function load() {
    loading ??= fetch(input.dataset.index)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(j => { entries = j.entries || []; failed = false; })
      .catch(() => { failed = true; loading = null; });
    return loading;
  }

  function show() {
    const q = input.value.trim();
    list.replaceChildren();
    if (!q) {
      list.hidden = true;
      chapters.hidden = false;
      count.textContent = "";
      return;
    }
    if (entries === null) {
      if (failed) {
        // the last try failed: say so, and try again on the next keystroke
        failed = false;
        list.hidden = true;
        chapters.hidden = false;
        count.textContent = "The search index couldn't be loaded. Type again to retry.";
        return;
      }
      load().then(show);
      return;
    }
    const found = search(entries, q);
    for (const e of found) {
      const a = document.createElement("a");
      a.href = e.url;
      const b = document.createElement("b");
      b.textContent = e.section ? `${e.title}: ${e.section}` : e.title;
      const small = document.createElement("small");
      small.textContent = e.chapter;
      a.append(b, small);
      const li = document.createElement("li");
      li.append(a);
      list.append(li);
    }
    list.hidden = !found.length;
    chapters.hidden = found.length > 0;
    count.textContent = found.length ? `${found.length} ${found.length === 1 ? "match" : "matches"}` : "Nothing matches.";
  }

  input.addEventListener("focus", load, { once: true });
  input.addEventListener("input", show);
  input.addEventListener("keydown", ev => {
    if (ev.key === "Escape") { input.value = ""; show(); }
  });
  document.addEventListener("keydown", ev => {
    const t = ev.target;
    if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey
        && !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t?.isContentEditable)) {
      ev.preventDefault();
      input.focus();
    }
  });
}

if (typeof document !== "undefined") start();
