// Cosmetic packs (pack-format, "Cosmetic packs"): a pack that only changes how players look, which
// players may turn off and a zone can't require. Whether a pack is cosmetic is the author's choice,
// made on the Skins and Name effects tabs. A cosmetic pack SHOULD NOT use API 2 game state
// (lua-client-api's "Game state (API 2)": oss.players, oss.flags, oss.balls, oss.scores, the game
// mode's clock and the arena's timers, on_goal, on_flag_victory), so the tabs say, without blocking,
// where the design or the pack's own scripts do.
//
// The functions down to the DOM section are pure, for node tests.

import { GAME_CLOCK, designTexts } from "./editor.js";

/** Whether the pack is written cosmetic: the author's choice, else the manifest's as written. */
export const isCosmetic = (design, manifest) => (typeof design.cosmetic === "boolean" ? design.cosmetic : manifest?.cosmetic === true);

/** What a cosmetic design also has that players who turn cosmetics off won't get, in words, or "". */
export function notCosmetic(design) {
  const n = (k) => (Array.isArray(design[k]) ? design[k].length : 0);
  const parts = [[n("elements"), "element"], [n("rules"), "rule"], [n("counters"), "counter"]].filter(([k]) => k).map(([k, w]) => `${k} ${w}${k === 1 ? "" : "s"}`);
  return parts.join(", ");
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every object in `v` (itself too), at any depth. */
function* objects(v) {
  if (Array.isArray(v)) for (const x of v) yield* objects(x);
  else if (v && typeof v === "object") { yield v; for (const x of Object.values(v)) yield* objects(x); }
}

/**
 * Where the design uses API 2 game state, in words ([] for none): rules run by a goal or a flag
 * game's win, actions aimed at the nearest flag (oss.flags), the arena's scores in a token
 * ({scores.…}, oss.scores), the game mode's clock in a token ({game.clock}, oss.game_clock), and
 * values bound to a look text with {score} (oss.scores). A token counts in a text the runtime fills
 * (editor.js designTexts), not in a panel's title or a hide's vars, where it draws as written. `settings`
 * are the look's settings now ({ key, type, default }), for the text a binding draws.
 */
export function designGameState(design, settings = []) {
  const out = [];
  const rules = Array.isArray(design?.rules) ? design.rules : [];
  const on = (when) => rules.filter((r) => r?.when === when).length;
  if (on("goal")) out.push(`${plural(on("goal"), "rule")} run when a goal is scored`);
  if (on("flag_victory")) out.push(`${plural(on("flag_victory"), "rule")} run when a flag game is won`);
  const atFlag = rules.flatMap((r) => (Array.isArray(r?.actions) ? r.actions : [])).filter((a) => a?.place === "flag" || a?.spec?.at === "flag").length;
  if (atFlag) out.push(`${plural(atFlag, "action")} at the nearest flag`);
  const texts = designTexts(design ?? {});
  const scored = texts.filter((s) => SCORES.test(s)).length;
  if (scored) out.push(`the arena's scores ({scores.…}) in ${plural(scored, "text")}`);
  const clocked = texts.filter((s) => GAME_CLOCK.test(s)).length;
  if (clocked) out.push(`the game mode's clock ({game.clock}) in ${plural(clocked, "text")}`);
  const byKey = new Map((Array.isArray(settings) ? settings : []).map((s) => [s?.key, s]));
  const scoreText = (b) => [b.default, byKey.get(b.look)?.default].some((t) => typeof t === "string" && t.includes("{score}"));
  const bound = [...objects(design?.elements)].filter((o) => typeof o.look === "string" && "default" in o && scoreText(o)).length;
  if (bound) out.push(`${plural(bound, "value")} bound to a look text with {score}`);
  return out;
}

/** Lua source without its comments (-- to the line's end, and --[[ ]] or --[==[ ]==] blocks); strings kept. */
export function withoutLuaComments(src) {
  let out = "", i = 0;
  const longAt = (j) => { const m = /^\[(=*)\[/.exec(src.slice(j, j + 64)); return m ? m[1].length : -1; };
  while (i < src.length) {
    const c = src[i];
    if (c === "-" && src[i + 1] === "-") {
      const level = longAt(i + 2);
      if (level >= 0) {
        const close = `]${"=".repeat(level)}]`;
        const end = src.indexOf(close, i + 4 + level);
        i = end < 0 ? src.length : end + close.length;
      } else {
        const nl = src.indexOf("\n", i);
        i = nl < 0 ? src.length : nl;
      }
      out += " ";
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "[") {
      const level = longAt(i);
      if (level >= 0) {
        const close = `]${"=".repeat(level)}]`;
        const end = src.indexOf(close, i + 2 + level);
        const stop = end < 0 ? src.length : end + close.length;
        out += src.slice(i, stop);
        i = stop;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

// A token showing the arena's scores.
const SCORES = /\{scores\.[^}]*\}/;

/**
 * The API 2 game state a script names: oss.players, oss.flags, oss.balls, oss.scores,
 * oss.game_clock, oss.arena_timers, on_goal, on_flag_victory, and the designer's tokens that read
 * them ({scores.…}, {game.clock}), as a layer turned into Lua fills them with design.fill.
 */
export function namedGameState(src) {
  const code = withoutLuaComments(String(src ?? ""));
  const names = new Set();
  for (const m of code.matchAll(/\boss\s*\.\s*(players|flags|balls|scores|game_clock|arena_timers)\b/g)) names.add(`oss.${m[1]}`);
  for (const m of code.matchAll(/\b(on_goal|on_flag_victory)\b/g)) names.add(m[1]);
  if (SCORES.test(code)) names.add("{scores.…}");
  if (GAME_CLOCK.test(code)) names.add("{game.clock}");
  const order = ["oss.players", "oss.flags", "oss.balls", "oss.scores", "{scores.…}", "oss.game_clock", "{game.clock}", "oss.arena_timers", "on_goal", "on_flag_victory"];
  return order.filter((n) => names.has(n));
}

/** Where the pack's own scripts ({ path: text }, the designer's own left out) name API 2 game state, in words. */
export function scriptGameState(scripts) {
  return Object.entries(scripts ?? {})
    .filter(([path]) => !path.startsWith("scripts/designer/"))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, text]) => [path, namedGameState(text)])
    .filter(([, names]) => names.length)
    .map(([path, names]) => `${path} names ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`);
}

/** Every use of API 2 game state in the design and the pack's own scripts, in words. */
export const gameStateUses = (design, scripts, settings) => [...designGameState(design, settings), ...scriptGameState(scripts)];

// ---------------------------------------------------------------- DOM

/**
 * The cosmetic choice as the Skins and Name effects tabs show it (ids start `prefix`): the box to
 * tick, what that means, and, while it's ticked, what the design does beyond how players look and
 * where the pack uses game state a cosmetic pack shouldn't. `ed()` is the design editor, whose
 * undo covers the choice; `manifest()` the pack's manifest as written; `look()` the look now.
 */
export function cosmeticPanel({ el, ed, manifest = () => null, look = () => null, prefix }) {
  const design = ed()?.design ?? {};
  const on = isCosmetic(design, manifest());
  const extra = on ? notCosmetic(design) : "";
  const uses = on ? gameStateUses(design, ed()?.scripts, look()?.settings) : [];
  return [
    el("label", { class: "c2-skincosmetic" }, el("input", { type: "checkbox", id: `${prefix}-cosmetic`, checked: on, "aria-describedby": `${prefix}-cosmetic-msg`,
      onchange: (ev) => ed().change((d) => { d.cosmetic = ev.target.checked; }) }), " A cosmetic pack"),
    el("p", { class: `c2-note${extra ? " c2-lwarn" : ""}`, id: `${prefix}-cosmetic-msg`, textContent: extra
      ? `A cosmetic pack only changes how players look, but this design also has ${extra} on the Design and When tabs: players who turn cosmetics off won't get them, and a zone can't require the pack. Untick this if the zone needs them.`
      : on ? "Players can turn it off, and a zone can't require it: it only changes how players look."
      : "Not cosmetic: the pack is part of how the zone plays, and a zone can require it. Tick this for a pack of skins and name effects only." }),
    uses.length ? el("p", { class: "c2-note c2-lwarn", id: `${prefix}-gamestate`, role: "note", textContent:
      `A cosmetic pack shouldn't read the game's state (the pack format's API 2 game state), but this one does: ${uses.join("; ")}. The game still runs it; untick this if the zone's play needs it, or take those out.` }) : null,
  ];
}
