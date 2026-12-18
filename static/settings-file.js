/* A settings file an owner drops on the arena's All settings editor (owner-settings.js): an
   arena.conf, a .cfg or .ini, or a Continuum-style .set. All are INI text: [Section] headers and
   Key=Value lines; Section:Key=Value and the server's own Section:Key:Value lines are read too.
   Comments start with ';', '/' or '#'; '#' directives (#include, #define, …) are listed as skipped,
   since an uploaded file can't pull in other files. Ship settings under [All] are expanded to every
   ship. A key given twice keeps its first spelling and place, and its last value.

   Ported from the Dare zone's SettingsFile (its server parsed the file; here the browser does, and
   only this zone's owner settings are ever sent, through set_arena_settings and its dry run). The
   file is read whole only up to MAX_BYTES, lines past MAX_LINE characters are skipped, and at most
   MAX_ENTRIES settings are read. Nothing here touches the page: names go in with textContent. */

/** The largest settings file read, in bytes (as the Dare zone). */
export const MAX_BYTES = 256 * 1024;
/** The most settings one file gives (as the Dare zone). */
export const MAX_ENTRIES = 5000;
/** The longest line read, in characters; a longer one is skipped. */
export const MAX_LINE = 4096;
/** The most changes one set_arena_settings call carries (zone-link: 1–64). */
export const BATCH = 64;

import { SHIPS, shipOf } from "./ship-wizard.js";
export { SHIPS };

/** A section as the zone and a file may both mean it: a ship's name and Ship1…Ship8 are one ship
    (settings files use one, zones may list the other); any other section in lower case. */
const sectionId = (section) => { const i = shipOf(section); return i >= 0 ? `ship#${i}` : String(section).toLowerCase(); };

/** A section or key as zone-link writes one: 1–64 of A–Z, a–z, 0–9, _ and -. */
const isWord = (s) => /^[A-Za-z0-9_-]{1,64}$/.test(s);
const clip = (s) => (s.length <= 80 ? s : s.slice(0, 77) + "...");

/** Whether a file of `size` bytes is too large to read, with the words to say so ("" when not). */
export function sizeProblem(size) {
  if (!Number.isFinite(size) || size <= MAX_BYTES) return "";
  return `That file is ${Math.ceil(size / 1024)} KB; a settings file must be ${MAX_BYTES / 1024} KB or smaller.`;
}

/** Reads `text`: { entries: [{ section, key, value, line }], skipped: [{ line, text, why }] }.
    Lines count from 1; values are trimmed and otherwise kept as written. */
export function parse(text) {
  const byKey = new Map(); // "section:key" lower case → entry
  const skipped = [];
  let section = null;
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");

  const add = (s, k, v, line) => {
    for (const sec of s.toLowerCase() === "all" ? SHIPS : [s]) {
      const id = `${sec}:${k}`.toLowerCase();
      const had = byKey.get(id);
      if (had) { had.value = v; had.line = line; continue; }
      if (byKey.size >= MAX_ENTRIES) { skipped.push({ line, text: clip(`${s}:${k}`), why: `more than ${MAX_ENTRIES} settings` }); return; }
      byKey.set(id, { section: sec, key: k, value: v, line });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    let t = lines[i];
    if (i === 0) t = t.replace(/^﻿/, "");
    if (t.length > MAX_LINE) { skipped.push({ line: n, text: clip(t.trim()), why: `longer than ${MAX_LINE} characters` }); continue; }
    t = t.trim();
    if (!t || t[0] === ";" || t[0] === "/") continue;
    if (t[0] === "#") {
      if (/^#[A-Za-z]/.test(t)) skipped.push({ line: n, text: clip(t), why: "directives such as #include aren't read from an uploaded file" });
      continue;
    }
    if (t[0] === "[") {
      const close = t.indexOf("]");
      const name = close > 0 ? t.slice(1, close).trim() : "";
      if (isWord(name)) section = name;
      else { section = null; skipped.push({ line: n, text: clip(t), why: "not a section name" }); }
      continue;
    }
    // Section:Key=Value, Section:Key:Value (the server's own form), or Key=Value under a section
    const eq = t.indexOf("=");
    const head = eq >= 0 ? t.slice(0, eq).trim() : t;
    let value = eq >= 0 ? t.slice(eq + 1).trim() : null;
    const colon = head.indexOf(":");
    if (colon > 0) {
      const s = head.slice(0, colon).trim();
      const rest = head.slice(colon + 1);
      let k = rest;
      if (value === null) {
        const c2 = rest.indexOf(":");
        if (c2 < 0) { skipped.push({ line: n, text: clip(t), why: "no value (use Key=Value)" }); continue; }
        k = rest.slice(0, c2);
        value = rest.slice(c2 + 1).trim();
      }
      k = k.trim();
      if (!isWord(s) || !isWord(k)) { skipped.push({ line: n, text: clip(t), why: "not a Section:Key name" }); continue; }
      add(s, k, value, n);
      continue;
    }
    if (value === null) { skipped.push({ line: n, text: clip(t), why: "no value (use Key=Value)" }); continue; }
    if (!isWord(head)) { skipped.push({ line: n, text: clip(t), why: "not a setting name" }); continue; }
    if (section === null) { skipped.push({ line: n, text: clip(t), why: "no [Section] above it" }); continue; }
    add(section, head, value, n);
  }
  return { entries: [...byKey.values()], skipped };
}

/**
 * Sorts a file's entries against the arena's owner settings (arena_content's `settings`):
 * { changes: [{ section, key, value, line }], same: [...], skipped: [{ line, text, why }] }.
 * - A ship's section matches either way it is written ([Warbird] and Ship1 are one ship).
 * - A setting the zone doesn't list for owners is skipped: the zone locks it, and says so.
 * - [Packs] is skipped: an arena's packs change only on the Look tab (set_arena_pack).
 * - A value its type refuses is skipped with the reason (`problem(type, value)`, owner-settings.js's
 *   valueProblem); an empty value means the arena's default.
 * - A value already the setting's current one (`now`: "Section:Key" → the editor's value, "" for the
 *   default) is `same`.
 * Changes carry the section and key as the zone writes them, in the file's order; two lines for one
 * setting ([Warbird] and [Ship1], say) give one change, the later line's.
 */
export function sortOut(entries, settings, { now = {}, problem = () => "" } = {}) {
  const own = new Map(settings.map((s) => [`${sectionId(s.section)}:${s.key.toLowerCase()}`, s]));
  const picked = new Map(); // the zone's "Section:Key" → its entry, the later line winning
  const skipped = [];
  for (const e of entries) {
    const text = `${e.section}:${e.key}`;
    if (e.section.toLowerCase() === "packs") { skipped.push({ line: e.line, text, why: "packs change only on the Look tab" }); continue; }
    const s = own.get(`${sectionId(e.section)}:${e.key.toLowerCase()}`);
    if (!s) { skipped.push({ line: e.line, text, why: "this zone doesn't let owners change it" }); continue; }
    const p = problem(s.type, e.value);
    if (p) { skipped.push({ line: e.line, text, why: p }); continue; }
    const id = `${s.section}:${s.key}`;
    picked.delete(id); // keeps the file's order for the line that counts
    picked.set(id, { section: s.section, key: s.key, value: e.value, line: e.line });
  }
  const changes = [], same = [];
  for (const [id, c] of picked) {
    const s = settings.find((x) => `${x.section}:${x.key}` === id);
    const current = id in now ? now[id] : (s.value ?? "");
    (current === c.value ? same : changes).push(c);
  }
  return { changes, same, skipped };
}

/** `list` in batches of at most `n` (set_arena_settings takes 1–64 changes a call). */
export function batches(list, n = BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** What the import did, in a sentence: "From arena.conf: 3 settings filled in, 1 already the same,
    2 skipped." */
export function importWords(file, { changes, same, skipped }) {
  const n = (k, one, many) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
  const parts = [`${n(changes.length, "setting", "settings")} filled in`];
  if (same.length) parts.push(`${same.length} already the same`);
  // [All] makes one line into eight settings: count lines, not settings
  const lines = new Set(skipped.map((k) => k.line)).size;
  if (lines) parts.push(`${n(lines, "line", "lines")} skipped`);
  return `From ${file}: ${parts.join(", ")}.`;
}
