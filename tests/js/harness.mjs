// The Scripts part (static/script-editor.js) on its own, as an arena's page on My arenas shows it:
// a stub site and zone that keep an arena's scripts as the spec says, for the tests in this folder.
import { El, tick } from "../zones/dom.mjs";
import { api } from "../../static/account.js";
import { showScripts } from "../../static/script-editor.js";

export const ZID = "z0011223344556677";

export const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };

/** The site and a zone where Nova owns duel-pit, with the scripts ops. `scripts`/`writes` build the
    zone_info policy for owner scripts; `refuse`: an op's refusal; `start`: the arena's scripts. */
export function fakeZone({ writes = ["scripts"], refuse = {}, start = {} } = {}) {
  const calls = [];
  const arena = "duel-pit";
  const c = { on: false, script: "", log: [], has_data: false, ...start };
  const zerr = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zerr(...refuse[op]);
    switch (op) {
      case "arena_scripts": return [200, { ok: structuredClone(c) }];
      case "set_arena_scripts": {
        if (String(a.script || "").includes("syntax_error")) return zerr("compile_failed", { errors: [{ line: 3, message: "unexpected symbol" }] });
        c.on = !!a.on;
        c.script = String(a.script || "");
        c.log.push({ at: 1800000000 + c.log.length, line: c.script ? "compiled." : "scripts turned off." });
        return [200, { ok: structuredClone(c) }];
      }
      case "wipe_arena_data": {
        if (!c.has_data) return zerr("no_data");
        c.has_data = false;
        c.log.push({ at: 1800000000 + c.log.length, line: "data wiped." });
        return [200, { ok: structuredClone(c) }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    const res = isOps ? answer(body.op, body.args || {}) : [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.scripts = c;
  return fetch;
}

/** The zone_info `arenas` policy for a zone whose owner scripts are `scripts` and owner writes
    `writes`. */
export function policy({ scripts = "on", writes = ["scripts"] } = {}) {
  return { mode: "auto", per_player: 1, per_day: 5, templates: ["default"], owner_writes: writes, owner_scripts: scripts };
}

/** The Scripts part, filled by showScripts against `fetch` and `pol`, once settled. */
export async function scriptsPart(fetch, pol, { arena = "duel-pit" } = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let uid = 0;
  const id = (p) => `${p}-${++uid}`;
  const status = () => {
    const p = el("p", "formmsg");
    p.setAttribute("role", "status");
    p.setAttribute("tabindex", "-1");
    return p;
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };
  const say = (node, text, kind = "err") => { if (!node) return; node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const ask = (op, args = {}) => api(`/api/me/zones/${encodeURIComponent(ZID)}/ops`, { method: "POST", body: { op, args } }, fetch);
  const sec = el("div", "ow-part");
  sec.dataset.part = "scripts";
  await showScripts(sec, arena, {
    el, id, button, status, say, ask, policy: pol,
    refused: (r) => `fallback:${r && r.error ? r.error.code : ""}`,
    onChanged: () => {},
  });
  for (let n = 0; n < 40; n++) await tick();
  return sec;
}

export const ops = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
export const note = (sec) => sec.all().filter((e) => e.className === "formmsg").at(-1);
export const runBox = (sec) => sec.all().find((e) => e.tagName === "INPUT" && e.type === "checkbox") || null;
export const codeBox = (sec) => sec.all().find((e) => e.tagName === "TEXTAREA") || null;
export const field = (sec, label) => {
  const l = sec.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return l && sec.all().find((e) => e.id === l.getAttribute("for"));
};
