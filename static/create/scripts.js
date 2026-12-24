// Scripts for the pack creator: edit a pack's Lua with the API at hand. The API panel lists the
// hooks and functions from oss-pack's LuaLS stubs (/create/api.json, made at build time), and a
// click inserts one at the cursor. No Lua runs here; a few checks catch likely mistakes.
//
// The checks down to the DOM section are pure, for node tests.

export const SCRIPT_LIMIT = 262144;

/**
 * Warnings for a script: hooks the client doesn't call (likely typos), `oss.`/`timer.` functions
 * the API doesn't have, and the size limit. `api` is api.json's entries.
 */
export function scriptWarnings(text, api, bytes = new TextEncoder().encode(text).length) {
  const out = [];
  if (bytes > SCRIPT_LIMIT) out.push(`The script is ${bytes} bytes; scripts may be at most 256 KiB (262144 bytes).`);
  // Without the API list (api.json didn't load) every name would look unknown: check only the size.
  if (!api.length) return out;
  const hooks = new Set(api.filter((e) => e.group === "Hooks").map((e) => e.name));
  const fns = new Set(api.filter((e) => e.group !== "Hooks" && e.group !== "Drawing").map((e) => e.name));
  const code = stripComments(text);
  const lines = code.split("\n");
  const seen = new Set();
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/^\s*function\s+(on_[A-Za-z0-9_]+)\s*\(/g)) {
      const name = m[1];
      if (!hooks.has(name) && !seen.has(name)) {
        seen.add(name);
        const near = closest(name, hooks);
        out.push(`Line ${i + 1}: ${name} is not a hook the client calls${near ? `; did you mean ${near}?` : "."}`);
      }
    }
    for (const m of line.matchAll(/\b((?:oss|timer)\.[A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) {
      const name = m[1];
      if (!fns.has(name) && !seen.has(name)) {
        seen.add(name);
        const near = closest(name, fns);
        out.push(`Line ${i + 1}: ${name} is not in the API${near ? `; did you mean ${near}?` : "."}`);
      }
    }
  });
  return out;
}

/** The text with Lua comments and string contents blanked, line breaks kept. */
export function stripComments(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  const blank = (s) => s.replace(/[^\n]/g, " ");
  while (i < n) {
    const c = text[i];
    if (c === "-" && text[i + 1] === "-") {
      const long = text.slice(i + 2).match(/^\[(=*)\[/);
      if (long) {
        const close = "]" + long[1] + "]";
        const end = text.indexOf(close, i + 2 + long[0].length);
        const stop = end < 0 ? n : end + close.length;
        out += blank(text.slice(i, stop));
        i = stop;
      } else {
        const end = text.indexOf("\n", i);
        const stop = end < 0 ? n : end;
        out += blank(text.slice(i, stop));
        i = stop;
      }
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      out += c + blank(text.slice(i + 1, j)) + (j < n ? text[j] : "");
      i = j + 1;
    } else if (c === "[" && /^\[=*\[/.test(text.slice(i))) {
      const open = text.slice(i).match(/^\[(=*)\[/);
      const close = "]" + open[1] + "]";
      const end = text.indexOf(close, i + open[0].length);
      const stop = end < 0 ? n : end + close.length;
      out += blank(text.slice(i, stop));
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** The name in `names` within edit distance 2 of `name`, if one is. */
export function closest(name, names) {
  let best = null, bestD = 3;
  for (const cand of names) {
    const d = distance(name, cand);
    if (d < bestD) { best = cand; bestD = d; }
  }
  return best;
}

function distance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Whether two script texts are the same but for line endings (a textarea keeps only LF). */
export const sameText = (a, b) => a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");

/** `s` as lines, each { text, eol } with the ending it has ("\r\n", "\n", "\r", or "" on the last). */
export function splitLines(s) {
  const out = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    out.push({ text: m[1], eol: m[2] });
    if (!m[2]) break;
  }
  return out;
}

/** The ending most of `lines` have (LF when none has one, or on a tie). */
export function mainEnding(lines) {
  const n = { "\n": 0, "\r\n": 0, "\r": 0 };
  for (const l of lines) if (l.eol) n[l.eol]++;
  return n["\r\n"] > n["\n"] && n["\r\n"] >= n["\r"] ? "\r\n" : n["\r"] > n["\n"] ? "\r" : "\n";
}

/**
 * `next` (as a textarea holds it, LF only) with the line endings `old` had: the lines before and
 * after the part that changed keep their own endings, and new lines take the file's main ending.
 */
export function keepEndings(old, next) {
  const was = splitLines(old);
  const now = next.replace(/\r\n?/g, "\n").split("\n");
  const nl = mainEnding(was);
  let pre = 0;
  while (pre < now.length - 1 && pre < was.length - 1 && was[pre].text === now[pre]) pre++;
  let suf = 0;
  while (suf < now.length - pre && suf < was.length - pre && was[was.length - 1 - suf].text === now[now.length - 1 - suf]) suf++;
  return now.map((t, k) => {
    if (k === now.length - 1) return t;
    if (k < pre) return t + was[k].eol;
    if (k >= now.length - suf) return t + (was[was.length - (now.length - k)].eol || nl);
    return t + nl;
  }).join("");
}

const BOM = "\uFEFF";

// ---------------------------------------------------------------- DOM

export function initScripts(creator) {
  const $ = (id) => document.getElementById(id);
  const enc = new TextEncoder(), dec = new TextDecoder(), keepBom = new TextDecoder("utf-8", { ignoreBOM: true });
  const editor = $("script-text"), gutter = $("script-lines"), pick = $("script-file");
  let api = [];
  let current = null; // path being edited
  let saveTimer = 0;

  const scripts = () => creator.files().filter((f) => f.path.startsWith("scripts/") && f.path.endsWith(".lua"));

  function renderPicker() {
    const list = scripts();
    pick.replaceChildren();
    for (const f of list) {
      const o = document.createElement("option");
      o.value = f.path;
      o.textContent = f.path;
      pick.append(o);
    }
    if (current && !list.some((f) => f.path === current)) current = null;
    if (!current && list.length) open(list.find((f) => f.path === "scripts/main.lua")?.path || list[0].path);
    else if (!list.length) { current = null; editor.value = ""; }
    if (current) pick.value = current;
    editor.disabled = !current;
    $("script-empty").hidden = list.length > 0;
    renderLines();
    check();
  }

  function open(path) {
    flush();
    current = path;
    const f = creator.files().find((x) => x.path === path);
    editor.value = f ? dec.decode(f.data) : "";
    editor.scrollTop = 0;
  }

  // A textarea holds lines ending in LF whatever the file had, so a script is written back only
  // when its text really changed, with the endings its untouched lines had and its BOM, if any.
  function flush() {
    clearTimeout(saveTimer);
    if (!current) return;
    const f = creator.files().find((x) => x.path === current);
    // The file as it is, BOM and all (the editor shows it without one).
    const raw = f ? keepBom.decode(f.data) : null;
    const bom = raw?.startsWith(BOM) ? BOM : "";
    const was = raw === null ? null : raw.slice(bom.length);
    if (was !== null && sameText(was, editor.value)) return;
    const text = was === null ? editor.value : bom + keepEndings(was, editor.value);
    creator.putFile(current, enc.encode(text));
  }

  function renderLines() {
    const n = editor.value.split("\n").length;
    gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n");
    gutter.scrollTop = editor.scrollTop;
  }

  function check() {
    const box = $("script-warnings");
    box.replaceChildren();
    if (!current) return;
    for (const w of scriptWarnings(editor.value, api)) {
      const li = document.createElement("li");
      li.textContent = w;
      box.append(li);
    }
    const size = enc.encode(editor.value).length;
    $("script-size").textContent = `${size.toLocaleString()} bytes`;
  }

  function insert(text) {
    if (!current) return;
    const { selectionStart: s, selectionEnd: e, value } = editor;
    // Hooks go on a line of their own.
    const block = text.endsWith("\n");
    const before = value.slice(0, s);
    const pre = block && before && !before.endsWith("\n") ? "\n" : "";
    editor.value = before + pre + text + value.slice(e);
    const at = s + pre.length + (block ? text.indexOf("\n") + 3 : text.length);
    editor.focus();
    editor.setSelectionRange(at, at);
    changed();
  }

  function changed() {
    renderLines();
    check();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 300);
  }

  function renderApi(filter = "") {
    const box = $("api-list");
    box.replaceChildren();
    const f = filter.trim().toLowerCase();
    const groups = new Map();
    for (const e of api) {
      if (f && !(e.name.toLowerCase().includes(f) || e.doc.toLowerCase().includes(f))) continue;
      if (!groups.has(e.group)) groups.set(e.group, []);
      groups.get(e.group).push(e);
    }
    for (const [group, list] of groups) {
      const h = document.createElement("h3");
      h.textContent = group === "Drawing" ? "Drawing (ui or g, in the draw hooks)" : group;
      box.append(h);
      for (const e of list) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "api-item";
        const sig = document.createElement("code");
        sig.textContent = e.signature;
        b.append(sig);
        if (e.doc) {
          const d = document.createElement("span");
          d.textContent = e.doc;
          b.append(d);
        }
        b.title = "Insert at the cursor";
        b.addEventListener("click", () => insert(e.insert));
        box.append(b);
      }
    }
    if (!box.children.length) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = api.length ? "Nothing matches." : "The API list could not be loaded.";
      box.append(p);
    }
  }

  editor.addEventListener("input", changed);
  editor.addEventListener("scroll", () => { gutter.scrollTop = editor.scrollTop; });
  editor.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: t, value } = editor;
      editor.value = value.slice(0, s) + "  " + value.slice(t);
      editor.setSelectionRange(s + 2, s + 2);
      changed();
    }
  });
  editor.addEventListener("blur", flush);
  pick.addEventListener("change", () => { open(pick.value); renderLines(); check(); creator.opened?.(current); });
  $("api-filter").addEventListener("input", (e) => renderApi(e.target.value));
  $("script-new").addEventListener("click", () => {
    const raw = $("script-name").value.trim() || (scripts().length ? "" : "main.lua");
    if (!raw) { $("script-name").focus(); return; }
    let name = raw.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9._-]/g, "").replace(/^\.+/, "");
    if (!name) return;
    if (!name.endsWith(".lua")) name += ".lua";
    const path = `scripts/${name}`;
    // A file the pack holds that isn't text is never replaced by an empty script.
    if (creator.unreadable?.(path)) {
      creator.say?.(`${path} is in the pack but isn't text the creator can read (UTF-8): it stays as it is. Give the new script another name.`);
      return;
    }
    $("script-name").value = "";
    if (!creator.files().some((f) => f.path === path)) creator.putFile(path, enc.encode(""));
    open(path);
    renderPicker();
    creator.opened?.(path);
    editor.focus();
  });

  // A change made elsewhere (an undo, or a layer turned into Lua) shows in the open script, unless
  // it's being typed in: blur saves what was typed first.
  creator.onChange(() => {
    if (editor.matches(":focus")) return;
    renderPicker();
    const f = current && creator.files().find((x) => x.path === current);
    if (f && !sameText(dec.decode(f.data), editor.value)) {
      clearTimeout(saveTimer);
      editor.value = dec.decode(f.data);
      renderLines();
      check();
    }
  });
  creator.beforeBuild(flush);

  fetch("/create/api.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((data) => {
      api = data.entries;
      $("api-version").textContent = data.versions.join(", ");
      renderApi();
      check();
    })
    .catch(() => renderApi());
  renderPicker();
}
