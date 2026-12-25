/* My zones → a zone's Arena requests tab (/zones/#zone=<id>&tab=requests): ask the zone for an arena
   of your own, follow your arenas, and, for the zone's staff, decide requests and look after owned
   arenas. The zone's public arena log is shown too.

   zones.js calls showArenas() for that view, for a zone whose link allows arenas (spec zone-link
   0.3.0, "Arena ownership"). Every call is an op the site relays (site-service docs/api.md,
   "Arenas"): request_arena, list_my_arenas, arena_status, arena_log, and the staff ops. The zone
   decides each one, staff included: the page cannot know who the zone's staff are, so it offers the
   staff tools to anyone and says so plainly when the zone refuses.
   Text from a zone (arena and player names, pitches, reasons) is only ever set as textContent.
   An open arena is changed on its own page on My arenas (my-arenas.js), which each arena here
   links to. Since zone-link 0.10.0 an owner names co-moderators (add_arena_comod,
   remove_arena_comod) on that page, with showComods below; a co-moderator sees the arenas they
   help with under "Helping" (list_my_arenas's `helping`), with a way to step down.
   startArenaForm is also the Start an arena form on My arenas. Since zone-link 0.21.0 My arenas
   also has, for the zone's staff, makeArenaForm (create_arena) and showArenaLimits
   (list_arena_limits, set_arena_limit); arenaLimit and fullWords say the limit that applies. */

import { myRights, decidesArenas } from "./zone-rights.js";

/* ------------------------------------------------------------ pure parts */

/** The longest pitch or reason, in characters (spec "Arguments of the arena ops"). */
export const TEXT_MAX = 120;
/** Events one answer of the zone's log holds at most. */
export const LOG_PAGE = 200;
/** Events the log section shows at first, and each "Show older" adds. */
export const LOG_SHOWN = 50;
/** The most waiting requests whose pitch the staff queue asks for in one refresh. */
export const QUEUE_PITCHES = 20;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** What is wrong with an arena name someone typed (spec "Names"), or "" when it may be asked for.
    The zone checks again, and also whether it is reserved or taken. */
export function nameProblem(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return "Give the arena a name.";
  if (s.length > 15) return `At most 15 characters; this is ${s.length}.`;
  if (!/^[a-z0-9-]+$/.test(s)) return "Only letters a to z, digits and -.";
  if (!/^[a-z]/.test(s)) return "Start with a letter.";
  if (/[0-9]$/.test(s)) return "Don't end with a digit: the zone would group it with other arenas of the same name.";
  if (s.endsWith("-")) return "Don't end with -.";
  if (s.includes("--")) return "No two - in a row.";
  return "";
}

/** What is wrong with a pitch or a reason, or "" when it is fine. */
export function textProblem(raw, what = "This") {
  const s = String(raw ?? "").trim();
  if (!s) return `${what} can't be empty.`;
  if ([...s].length > TEXT_MAX) return `At most ${TEXT_MAX} characters; this is ${[...s].length}.`;
  if (CONTROL.test(s)) return "Use one line, with no special characters.";
  return "";
}

/** The zone's policy (zone_info's `arenas`) in sentences for players; [] when it sent none. */
export function policyLines(p) {
  if (!p || typeof p !== "object") return [];
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
  const perPlayer = n(p.per_player), perDay = n(p.per_day), after = n(p.archive_after_days);
  if (perPlayer === 0 || perDay === 0) return [notTakingWords("This zone")];
  const out = [p.mode === "auto"
    ? "A request that passes the zone's checks opens at once."
    : "The zone's staff look at each request before the arena opens."];
  if (perPlayer !== null) out.push(`Each player may own ${plural(perPlayer, "arena")} here.`);
  if (perDay !== null) out.push(`The zone takes up to ${plural(perDay, "request")} a day, from all players together.`);
  if (after) out.push(`An arena no one enters for ${plural(after, "day")} is closed. Its owner can reopen it.`);
  return out;
}

/** Whether the policy lets anyone ask now. */
export const takesRequests = (p) => !!p && p.per_player !== 0 && p.per_day !== 0;

/* ------------------------------------------------------- arena limits */

/** The most a per-player limit may be (spec zone-link "Policy": 0 to 65535). */
export const LIMIT_MAX = 65535;

/** Whether the zone's zone_info lists `op`. */
export const zoneOffers = (info, op) => !!(info && Array.isArray(info.ops) && info.ops.includes(op));

/** The most arenas the player may own in a zone: their own limit as list_my_arenas gives it
    (`mine`, zone-link 0.21.0), where `null` means none applies (the zone's staff); else the
    policy's `per_player`; else the spec's default, 1. A zone before 0.21.0 leaves it out. */
export function arenaLimit(policy, mine) {
  if (mine && Object.prototype.hasOwnProperty.call(mine, "per_player")) {
    const v = mine.per_player;
    if (v === null) return Infinity;
    if (Number.isInteger(v) && v >= 0) return v;
  }
  const p = policy ? policy.per_player : undefined;
  return Number.isInteger(p) && p >= 0 ? p : 1;
}

const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A zone that takes no arena requests at all (its policy's PerPlayer or PerDay is 0), in words. */
export const notTakingWords = (zone) => `${zone} is not taking arena requests now.`;

/** The line a zone without room for another of the player's arenas shows in place of the form, on
    My arenas and on My zones' Arena requests tab alike. `owned`: the names of the player's records
    that are not declined; `mine`: their list_my_arenas answer (its `per_player`, zone-link 0.21.0);
    `raisable`: the zone offers set_arena_limit. A zone that takes no requests says so; otherwise
    the arenas they own and the limit (fullWords). */
export function noRoomWords(zone, owned, policy, mine, raisable = false) {
  const limit = arenaLimit(policy, mine);
  if (policy && (policy.per_player === 0 || policy.per_day === 0) && limit === 0) return notTakingWords(zone);
  return fullWords(zone, owned, limit, raisable);
}

/** Why a zone has no Start an arena form for the player: the arenas they own there and the limit.
    `raisable`: the zone's staff can set a player's own limit (zone_info lists set_arena_limit). */
export function fullWords(zone, owned, limit, raisable = false) {
  const staff = raisable ? " The zone's staff can raise your limit." : "";
  if (!owned.length) return `${zone} lets you own no arenas now.${staff}`;
  return `You own ${andList(owned)} on ${zone}: the most it allows you is ${limit}.${staff}`;
}

const STATE_WORDS = {
  requested: "Waiting for staff",
  active: "Open",
  declined: "Declined",
  suspended: "Suspended",
  archived: "Closed — the owner can reopen it",
};
/** A record's state in words. */
export const stateWords = (state) => STATE_WORDS[state] || "Unknown";

/** One log event as a sentence: "rhea declined duel-pit: Too vague." */
export function eventWords(e) {
  const who = e.by || "The zone";
  const why = e.reason ? `: ${e.reason}` : "";
  switch (e.kind) {
    case "requested": return `${e.by || e.owner} asked for ${e.arena}`;
    case "approved": return e.by ? `${e.by} approved ${e.arena}` : `${e.arena} was approved`;
    case "declined": return `${who} declined ${e.arena}${why}`;
    case "created": return `${e.arena} opened, owned by ${e.owner}`;
    case "suspended": return `${who} suspended ${e.arena}${why}`;
    case "archived": return e.by ? `${e.by} closed ${e.arena} for now` : `${e.arena} was closed: no one had entered it for a while`;
    case "revived": return `${who} reopened ${e.arena}`;
    case "transferred": return `${who} gave ${e.arena} to ${e.owner}`;
    // A change of any kind, known or not (zone-link 0.6.0 keeps `what` open), said generically.
    case "changed":
      if (e.change && e.change.what === "bots") return `${who} changed the bots in ${e.arena}`;
      // A co-moderator named or removed (zone-link 0.10.0); one who removed themselves stepped down.
      if (e.change && e.change.what === "comods") {
        const { added, removed } = e.change;
        if (typeof added === "string") return `${who} named ${added} a co-moderator of ${e.arena}`;
        if (typeof removed === "string") {
          return e.by === removed
            ? `${removed} stepped down as a co-moderator of ${e.arena}`
            : `${who} removed ${removed} as a co-moderator of ${e.arena}`;
        }
      }
      // The arena controls (zone-link 0.16.0). The invite list's names are never in the log.
      if (e.change && e.change.what === "privacy") {
        const n = Number.isInteger(e.change.invited) ? e.change.invited : 0;
        if (e.change.privacy === "invite") return `${who} made ${e.arena} invite only (${n} invited)`;
        if (e.change.privacy === "hidden") return `${who} hid ${e.arena} from the arena lists`;
        if (e.change.privacy === "open") return `${who} opened ${e.arena} to everyone`;
      }
      if (e.change && e.change.what === "restart") {
        if (e.change.at === null) return `${who} cancelled the restart of ${e.arena}`;
        if (Number.isInteger(e.change.at)) return `${who} set a restart of ${e.arena} for ${whenWords(e.change.at)}`;
      }
      if (e.change && e.change.what === "restarted") return e.by ? `${e.by} restarted ${e.arena}` : `${e.arena} restarted, as set`;
      if (e.change && e.change.what === "messages") {
        const n = Number.isInteger(e.change.timed) ? e.change.timed : 0;
        const timed = `${n} timed ${n === 1 ? "message" : "messages"}`;
        if (e.change.greeting && n) return `${who} set the greeting and ${timed} of ${e.arena}`;
        if (e.change.greeting) return `${who} set the greeting of ${e.arena}, with no timed messages`;
        if (n) return `${who} set ${timed} for ${e.arena}, with no greeting`;
        return `${who} cleared the greeting and timed messages of ${e.arena}`;
      }
      return e.by ? `${e.by} changed ${e.arena}` : `${e.arena} changed`;
    default: return `${e.arena} changed`;
  }
}

/** "9 December 2026, 14:05 UTC". */
export function whenWords(unix) {
  if (!Number.isFinite(unix)) return "";
  const d = new Date(unix * 1000);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

const KIND_STATE = {
  requested: "requested", approved: "active", created: "active", revived: "active",
  declined: "declined", suspended: "suspended", archived: "archived",
};

/** Each owned arena as the log leaves it: [{ name, owner, state, reason, at }], by name. An arena
    whose first event here is a transfer has state "" (the log read does not say). */
export function arenasFromLog(events) {
  const m = new Map();
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || typeof e.arena !== "string") continue;
    const cur = m.get(e.arena) || { name: e.arena, owner: e.owner, state: "", reason: null, at: e.at };
    cur.owner = e.owner;
    cur.at = e.at;
    if (KIND_STATE[e.kind]) {
      cur.state = KIND_STATE[e.kind];
      cur.reason = e.kind === "declined" || e.kind === "suspended" ? e.reason || null : null;
    }
    m.set(e.arena, cur);
  }
  return [...m.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** What a staff member may do to an arena in `state` (spec "States"), in the order shown. */
export function staffActions(state) {
  switch (state) {
    case "requested": return ["approve", "decline"];
    case "active": return ["suspend", "archive", "transfer"];
    case "suspended": return ["revive", "transfer"];
    case "archived": return ["revive", "suspend", "transfer"];
    default: return [];
  }
}

/** Each action: its button, the op, and what it asks for. */
export const ACTIONS = Object.freeze({
  approve: { words: "Approve", op: "approve_arena" },
  decline: { words: "Decline", op: "decline_arena", needs: "reason", prompt: "Why, in one line. Everyone can read it in the log." },
  suspend: { words: "Suspend", op: "suspend_arena", needs: "reason", prompt: "Why, in one line. Everyone can read it in the log." },
  archive: { words: "Close for now", op: "archive_arena" },
  revive: { words: "Reopen", op: "revive_arena" },
  transfer: { words: "Give to another player", op: "transfer_arena", needs: "to", prompt: "The player's name, as the zone knows it." },
});

/** What the result of an arena action says: "duel-pit is open." */
export function doneWords(action, rec, name) {
  const n = (rec && rec.name) || name;
  switch (action) {
    case "approve": return `${n} is approved and open.`;
    case "decline": return `${n} was declined.`;
    case "suspend": return `${n} is suspended.`;
    case "archive": return `${n} is closed for now. Its owner can reopen it.`;
    case "revive": return `${n} is open again.`;
    case "transfer": return `${n} now belongs to ${(rec && rec.owner) || "the other player"}.`;
    default: return "Done.";
  }
}

/** The sentence for a refused arena op: the zone's arena refusals in plain words, the rest as
    `zoneMessage` says them. */
export function refusalWords(r, zoneMessage) {
  const zcode = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
  const detail = (r && r.data && r.data.error && r.data.error.detail) || {};
  switch (zcode) {
    case "name_refused": return "That name can't be used here: it is reserved, or looks too much like a reserved name.";
    case "name_taken": return "That name is taken, or looks too much like an arena that has it.";
    case "limit_reached":
      return detail.limit === "per_day"
        ? "The zone has had as many arena requests today as it takes. Try again tomorrow."
        : "You own as many arenas here as the zone allows.";
    case "forbidden": return "Only the zone's staff can do this.";
    case "wrong_state": return "The arena is no longer in a state for that. The lists here have been brought up to date.";
    case "unknown_player": return "The zone knows no player of that name. They have to have logged in to the zone.";
    case "occupied": return "Players are in the arena now. Try again when it is empty.";
    case "scope_denied": return "This zone does not take arena requests through the site.";
    case "not_found": return "The zone has no such arena.";
    case "bad_request": return "The zone did not accept that. Check the name, pitch and template.";
    default: return zoneMessage(r);
  }
}

/* ------------------------------------------------------- co-moderators */

/** CoModsMax's default, for a zone that does not say (spec zone-link "Policy"). */
export const COMODS_DEFAULT = 5;
/** The longest player name, in characters (spec zone-link, a player name). */
export const PLAYER_MAX = 24;

/** Whether the zone takes co-moderators through the link: its zone_info lists both ops. */
export function zoneHasComods(info) {
  const ops = info && Array.isArray(info.ops) ? info.ops : [];
  return ops.includes("add_arena_comod") && ops.includes("remove_arena_comod");
}

/** The most co-moderators one arena may have here (zone_info `arenas.comods_max`). */
export function comodsMax(policy) {
  const v = policy ? policy.comods_max : undefined;
  return Number.isInteger(v) && v >= 0 ? v : COMODS_DEFAULT;
}

/** An arena record's co-moderators: lower-case names, [] when it has none. */
export function comodsOf(rec) {
  return rec && Array.isArray(rec.comods) ? rec.comods.filter((n) => typeof n === "string") : [];
}

/** What is wrong with a player name typed for a co-moderator, or "" when the zone may take it.
    The zone checks again that it knows the player. */
export function playerProblem(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "Give the player's name.";
  if ([...s].length > PLAYER_MAX) return `At most ${PLAYER_MAX} characters; this is ${[...s].length}.`;
  if (CONTROL.test(s)) return "Use one line, with no special characters.";
  return "";
}

/** Which of the account's players in this zone helps with `rec`: the bound name whose lower case
    the record lists as a co-moderator, or "" when none does. */
export function myComodName(rec, bindings) {
  const comods = comodsOf(rec);
  for (const b of Array.isArray(bindings) ? bindings : []) {
    if (b && typeof b.name === "string" && comods.includes(b.name.trim().toLowerCase())) return b.name.trim();
  }
  return "";
}

/** What a co-moderator may do, for the owner and in Helping. */
export const COMOD_NOTE = "A co-moderator may change the arena's settings, its bundles' settings and its bots, as its owner may. They upload nothing, and can step down at any time.";

/** The sentence for a refused co-moderator op, with the arena's limit when the zone gave one. */
export function comodRefusal(r, zoneMessage, max) {
  const zcode = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
  const detail = (r && r.data && r.data.error && r.data.error.detail) || {};
  switch (zcode) {
    case "not_comod": return "That player is not a co-moderator of this arena. The lists here have been brought up to date.";
    case "limit_reached":
      if (detail.limit === "comods") {
        return Number.isInteger(max)
          ? `This arena has as many co-moderators as the zone allows: ${max}. Remove one to name another.`
          : "This arena has as many co-moderators as the zone allows. Remove one to name another.";
      }
      if (detail.limit === "per_minute") return "This arena has had as many changes as the zone takes in a minute. Try again in a minute.";
      return refusalWords(r, zoneMessage);
    case "wrong_state": return "That player already owns this arena or helps with it, or the arena is not open. The lists here have been brought up to date.";
    case "forbidden": return "Only the arena's owner can name or remove its co-moderators.";
    default: return refusalWords(r, zoneMessage);
  }
}

/* ------------------------------------------------- parts the pages share */

/** Small builders of form parts, for `el` (the page's element maker). */
let uid = 0; // ids stay unique on a page that shows several of these parts
function kit(el) {
  const id = (p) => `${p}-${++uid}`;
  const status = (role = "status") => {
    const p = el("p", "formmsg");
    p.setAttribute("role", role);
    p.setAttribute("tabindex", "-1"); // focus moves here after an action
    return p;
  };
  const section = (title) => {
    const s = el("section", "set-sec");
    const h = el("h2", "h2", title);
    h.id = id("ar-h");
    s.setAttribute("aria-labelledby", h.id);
    s.append(h);
    return s;
  };
  const field = (label, input, hintText) => {
    const wrap = el("div", "field");
    input.id = id("ar-f");
    const l = el("label", "", label);
    l.setAttribute("for", input.id);
    const hint = el("p", "hint ar-hint", hintText || "");
    hint.id = id("ar-hint");
    input.setAttribute("aria-describedby", hint.id);
    wrap.append(l, input, hint);
    return { wrap, hint };
  };
  const input = (cls = "input") => {
    const i = el("input", cls);
    i.type = "text";
    i.setAttribute("autocomplete", "off");
    return i;
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };
  return { id, status, section, field, input, button };
}

/** The form that asks the zone for an arena of the player's own (request_arena), with the zone's
    policy above it. `ctx`: { el, say, ask, zoneMessage, left, zid, policy, limit, onDone(rec, words) }.
    My zones' Arena requests tab and My arenas both show it. `limit` (zone-link 0.21.0, from
    arenaLimit): the most arenas this player may own, Infinity for staff, whom neither PerPlayer nor
    PerDay limits; left out, the policy's. Returns the part, to be put on the page. */
export function startArenaForm(ctx) {
  const { el, say, ask, zoneMessage, left = () => false, zid, policy, limit, onDone } = ctx;
  const { status, field, input, button } = kit(el);
  const box = el("div", "ar-start");
  // the policy as it applies to this player: staff have no limit; a player's own limit replaces PerPlayer
  let shown = policy;
  const own = [];
  if (policy && limit === Infinity) {
    shown = { ...policy, per_player: undefined, per_day: undefined };
    own.push("You are the zone's staff: no limit applies to you.");
  } else if (policy && Number.isInteger(limit) && limit !== arenaLimit(policy, null)) {
    shown = { ...policy, per_player: undefined };
    own.push(`You may own ${plural(limit, "arena")} here: the zone's staff set your limit.`);
  }
  const lines = [...policyLines(shown), ...own];
  if (lines.length) {
    const ul = el("ul", "ar-policy");
    for (const t of lines) ul.append(el("li", "", t));
    box.append(ul);
  }
  const form = el("form", "ar-form");
  form.setAttribute("novalidate", "");
  const nameIn = input("input ar-name");
  nameIn.setAttribute("maxlength", "15");
  nameIn.setAttribute("spellcheck", "false");
  const NAME_HINT = "Up to 15 letters, digits and -. Start with a letter and don't end with a digit.";
  const name = field("Name", nameIn, NAME_HINT);
  const pitchIn = input();
  pitchIn.setAttribute("maxlength", String(TEXT_MAX));
  const pitch = field("What it is for, in one line", pitchIn, `Up to ${TEXT_MAX} characters. Everyone can read it.`);
  form.append(name.wrap, pitch.wrap);
  const templates = policy && Array.isArray(policy.templates) ? policy.templates.filter((t) => typeof t === "string") : [];
  let tplSel = null;
  if (templates.length > 1) {
    tplSel = el("select", "input");
    for (const t of templates) {
      const o = el("option", "", t);
      o.value = t;
      tplSel.append(o);
    }
    tplSel.value = templates[0];
    form.append(field("Start from", tplSel, "The zone copies this arena setup to make yours.").wrap);
  }
  const go = button(policy && policy.mode === "auto" ? "Start this arena" : "Ask for this arena", "btn btn-primary");
  go.type = "submit";
  const acts = el("div", "acts");
  acts.append(go);
  const startMsg = status("alert");
  form.append(acts, startMsg);
  if (shown && !takesRequests(shown)) go.disabled = true;
  else if (policy && !templates.length) {
    go.disabled = true;
    startMsg.textContent = "The zone has no arena setup to start one from, so it can't take requests now.";
    startMsg.dataset.kind = "info";
  }
  box.append(form);

  const check = () => {
    const nameP = nameIn.value.trim() ? nameProblem(nameIn.value) : "";
    name.hint.textContent = nameP || NAME_HINT;
    name.hint.dataset.kind = nameP ? "err" : "";
    nameIn.setAttribute("aria-invalid", nameP ? "true" : "false");
    const room = TEXT_MAX - [...pitchIn.value.trim()].length;
    const pitchP = pitchIn.value.trim() ? textProblem(pitchIn.value, "The pitch") : "";
    pitch.hint.textContent = pitchP || (pitchIn.value.trim() ? `${plural(room, "character")} left. Everyone can read it.` : `Up to ${TEXT_MAX} characters. Everyone can read it.`);
    pitch.hint.dataset.kind = pitchP ? "err" : "";
    pitchIn.setAttribute("aria-invalid", pitchP ? "true" : "false");
  };
  nameIn.addEventListener("input", check);
  pitchIn.addEventListener("input", check);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const problem = nameProblem(nameIn.value) || textProblem(pitchIn.value, "The pitch");
    if (problem) { check(); say(startMsg, problem); return; }
    const args = { name: nameIn.value.trim().toLowerCase(), pitch: pitchIn.value.trim() };
    if (tplSel && tplSel.value !== templates[0]) args.template = tplSel.value;
    go.disabled = true;
    say(startMsg, "Asking the zone…", "info");
    const r = await ask(zid, "request_arena", args);
    go.disabled = false;
    if (!r || left()) return;
    if (!r.ok) { say(startMsg, refusalWords(r, zoneMessage)); return; }
    const rec = r.data && r.data.ok ? r.data.ok.arena : null;
    const done = rec && rec.state === "active"
      ? `${rec.name} is open. In the zone, type ?go ${rec.name} to fly there.`
      : `Asked for ${args.name}. The zone's staff will look at it; this page shows their answer.`;
    say(startMsg, done, "ok");
    nameIn.value = "";
    pitchIn.value = "";
    check();
    // onDone may draw the page again, this form with it: it gets the words to show there
    if (onDone) await onDone(rec, done);
  });
  check();
  return box;
}

/** The zone's refusal of create_arena or set_arena_limit, in plain words. */
function staffRefusal(r, zoneMessage, to, what) {
  const zc = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
  if (zc === "forbidden") return `Only the zone's staff who look after its arenas can ${what}. The zone did not give you that.`;
  if (zc === "unknown_player" && to) return `The zone knows no player called ${to}. They have to have logged in to the zone.`;
  return refusalWords(r, zoneMessage);
}

/** The staff's form to make an arena for themselves or another player (create_arena, zone-link
    0.21.0): no limit applies, and it opens at once. `ctx`: { el, say, ask, zoneMessage, left, zid,
    policy, onDone(rec) }. Returns the part, to be put on the page. */
export function makeArenaForm(ctx) {
  const { el, say, ask, zoneMessage, left = () => false, zid, policy, onDone } = ctx;
  const { status, field, input, button } = kit(el);
  const box = el("div", "ar-make");
  box.append(el("p", "hint", "As the zone's staff you can make an arena for yourself or for another player. No limit applies, and it opens at once."));
  const form = el("form", "ar-form ar-make-form");
  form.setAttribute("novalidate", "");
  const nameIn = input("input ar-name");
  nameIn.setAttribute("maxlength", "15");
  nameIn.setAttribute("spellcheck", "false");
  const NAME_HINT = "Up to 15 letters, digits and -. Start with a letter and don't end with a digit.";
  const name = field("Name", nameIn, NAME_HINT);
  const toIn = input();
  toIn.setAttribute("maxlength", String(PLAYER_MAX));
  const TO_HINT = "A player who has logged in to the zone. Leave it empty to own it yourself.";
  const to = field("Owner", toIn, TO_HINT);
  const pitchIn = input();
  pitchIn.setAttribute("maxlength", String(TEXT_MAX));
  const PITCH_HINT = `Optional: what it is for, in one line. Up to ${TEXT_MAX} characters. Everyone can read it.`;
  const pitch = field("Pitch", pitchIn, PITCH_HINT);
  form.append(name.wrap, to.wrap, pitch.wrap);
  const templates = policy && Array.isArray(policy.templates) ? policy.templates.filter((t) => typeof t === "string") : [];
  let tplSel = null;
  if (templates.length > 1) {
    tplSel = el("select", "input");
    for (const t of templates) {
      const o = el("option", "", t);
      o.value = t;
      tplSel.append(o);
    }
    tplSel.value = templates[0];
    form.append(field("Start from", tplSel, "The zone copies this arena setup to make it.").wrap);
  }
  const go = button("Make this arena", "btn btn-primary");
  go.type = "submit";
  const acts = el("div", "acts");
  acts.append(go);
  const msg = status("alert");
  form.append(acts, msg);
  box.append(form);

  const show = (f, inp, p, hint) => {
    f.hint.textContent = p || hint;
    f.hint.dataset.kind = p ? "err" : "";
    inp.setAttribute("aria-invalid", p ? "true" : "false");
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const who = String(toIn.value || "").trim();
    const words = String(pitchIn.value || "").trim();
    const nameP = nameProblem(nameIn.value);
    const toP = who ? playerProblem(who) : "";
    const pitchP = words ? textProblem(words, "The pitch") : "";
    show(name, nameIn, nameP, NAME_HINT);
    show(to, toIn, toP, TO_HINT);
    show(pitch, pitchIn, pitchP, PITCH_HINT);
    if (nameP || toP || pitchP) { say(msg, nameP || toP || pitchP); return; }
    const args = { name: String(nameIn.value).trim().toLowerCase() };
    if (who) args.to = who;
    if (words) args.pitch = words;
    if (tplSel && tplSel.value !== templates[0]) args.template = tplSel.value;
    go.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, "create_arena", args);
    go.disabled = false;
    if (!r || left()) return;
    if (!r.ok) { say(msg, staffRefusal(r, zoneMessage, who, "make an arena for a player")); return; }
    const rec = r.data && r.data.ok ? r.data.ok.arena : null;
    const made = (rec && rec.name) || args.name;
    const owner = who ? (rec && rec.owner) || who : "";
    const done = `${made} is open. ${owner ? `${owner} owns it.` : "It is yours."} In the zone, type ?go ${made} to fly there.`;
    say(msg, done, "ok");
    nameIn.value = "";
    toIn.value = "";
    pitchIn.value = "";
    // onDone may draw the page again, this form with it: it gets the words to show there
    if (onDone) await onDone(rec, done);
  });
  return box;
}

/** For the zone's staff: the players with a limit of their own, each with a way back to the
    zone's, and a form to set one (list_arena_limits, set_arena_limit, zone-link 0.21.0).
    `ctx`: { el, say, ask, zoneMessage, left, zid, policy }. Fills `box`. */
export async function showArenaLimits(box, ctx) {
  const { el, say, ask, zoneMessage, left = () => false, zid, policy } = ctx;
  const { status, field, input, button } = kit(el);
  const zoneLimit = arenaLimit(policy, null);
  box.append(el("p", "hint", `Each player may own ${plural(zoneLimit, "arena")} here, unless you give them a limit of their own. `
    + "Staff have no limit. Lowering a limit takes no arena away: the player just can't start another."));
  const list = el("div", "ar-limits-list");
  const form = el("form", "ar-form ar-limits-form");
  form.setAttribute("novalidate", "");
  const whoIn = input();
  whoIn.setAttribute("maxlength", String(PLAYER_MAX));
  const WHO_HINT = "A player who has logged in to the zone.";
  const who = field("Player", whoIn, WHO_HINT);
  const countIn = input();
  countIn.setAttribute("inputmode", "numeric");
  countIn.setAttribute("maxlength", "5");
  const COUNT_HINT = `A whole number from 0 to ${LIMIT_MAX}.`;
  const count = field("Arenas they may own", countIn, COUNT_HINT);
  const go = button("Set their limit", "btn btn-secondary btn-sm");
  go.type = "submit";
  const acts = el("div", "acts");
  acts.append(go);
  const msg = status("alert");
  form.append(who.wrap, count.wrap, acts);
  box.append(list, form, msg);

  async function draw() {
    const r = await ask(zid, "list_arena_limits");
    if (!r || left()) return;
    if (!r.ok) { list.replaceChildren(el("p", "formmsg", staffRefusal(r, zoneMessage, "", "see players' limits"))); return; }
    const limits = (r.data && r.data.ok && Array.isArray(r.data.ok.limits) ? r.data.ok.limits : [])
      .filter((l) => l && typeof l.player === "string" && Number.isInteger(l.per_player));
    if (!limits.length) { list.replaceChildren(el("p", "hint", "No player has a limit of their own.")); return; }
    const ul = el("ul", "ar-limits");
    for (const l of limits) {
      const li = el("li");
      const back = button(`Back to the zone's ${zoneLimit}`);
      back.setAttribute("aria-label", `Put ${l.player} back to the zone's limit of ${zoneLimit}`);
      back.addEventListener("click", () => set(l.player, null, back));
      li.append(el("span", "ar-limit-name", l.player), el("span", "ar-limit-count", `: may own ${plural(l.per_player, "arena")}`), back);
      ul.append(li);
    }
    list.replaceChildren(ul);
  }

  async function set(player, value, btn) {
    btn.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, "set_arena_limit", { player, per_player: value });
    btn.disabled = false;
    if (!r || left()) return false;
    if (!r.ok) { say(msg, staffRefusal(r, zoneMessage, player, "set a player's limit")); return false; }
    say(msg, value === null
      ? `${player} may own as many arenas as the zone allows everyone: ${zoneLimit}.`
      : `${player} may now own ${plural(value, "arena")} here.`, "ok");
    await draw();
    return true;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const player = String(whoIn.value || "").trim();
    const raw = String(countIn.value || "").trim();
    const p = playerProblem(player);
    const n = /^[0-9]{1,5}$/.test(raw) ? Number(raw) : NaN;
    const c = Number.isInteger(n) && n <= LIMIT_MAX ? "" : `Give a whole number from 0 to ${LIMIT_MAX}.`;
    whoIn.setAttribute("aria-invalid", p ? "true" : "false");
    countIn.setAttribute("aria-invalid", c ? "true" : "false");
    who.hint.textContent = p || WHO_HINT;
    who.hint.dataset.kind = p ? "err" : "";
    count.hint.textContent = c || COUNT_HINT;
    count.hint.dataset.kind = c ? "err" : "";
    if (p || c) { say(msg, p || c); return; }
    if (await set(player, n, go)) {
      whoIn.value = "";
      countIn.value = "";
    }
  });
  await draw();
}

/** An open arena's co-moderators, for its owner: each with Remove, and a form to name another
    (zone-link 0.10.0). Reads the arena's record (list_my_arenas) and draws again after each change.
    `ctx`: { el, say, ask, zoneMessage, left, zid, policy, arena }. Fills `box`. */
export async function showComods(box, ctx) {
  const { el, say, ask, zoneMessage, left = () => false, zid, policy, arena } = ctx;
  const { id, status, field, input, button } = kit(el);
  const max = comodsMax(policy);
  const msg = status("alert");
  const part = el("div", "ar-comod");
  part.setAttribute("role", "group");
  const h = el("h3", "h3", "Co-moderators");
  h.id = id("ar-ch");
  part.setAttribute("aria-labelledby", h.id);
  const list = el("div");
  part.append(h, list, msg);
  box.append(part);

  async function draw() {
    const my = await ask(zid, "list_my_arenas");
    if (!my || left()) return;
    if (!my.ok) { list.replaceChildren(el("p", "formmsg", refusalWords(my, zoneMessage))); return; }
    const recs = (my.data && my.data.ok && Array.isArray(my.data.ok.arenas)) ? my.data.ok.arenas : [];
    const rec = recs.find((r) => r && typeof r.name === "string" && r.name.toLowerCase() === arena);
    if (!rec || rec.state !== "active") { list.replaceChildren(el("p", "hint", "Only an open arena's owner names its co-moderators.")); return; }
    if (max === 0) { list.replaceChildren(el("p", "hint", "This zone's operator lets owners name no co-moderators.")); return; }
    const parts = [el("p", "hint", COMOD_NOTE)];
    const names = comodsOf(rec);
    if (names.length) {
      const ul = el("ul", "ar-comod-list");
      for (const n of names) {
        const li = el("li");
        const rm = button("Remove");
        rm.setAttribute("aria-label", `Remove ${n} from ${rec.name}`);
        rm.addEventListener("click", () => op("remove_arena_comod", n, rm, `${n} is no longer a co-moderator of ${rec.name}.`));
        li.append(el("span", "ar-comod-name", n), rm);
        ul.append(li);
      }
      parts.push(ul);
    } else {
      parts.push(el("p", "hint", "None yet."));
    }
    const form = el("form", "ar-form ar-comod-add");
    form.setAttribute("novalidate", "");
    const i = input();
    i.setAttribute("maxlength", String(PLAYER_MAX));
    i.setAttribute("spellcheck", "false");
    const full = names.length >= max;
    const hintText = full
      ? `${rec.name} has as many co-moderators as the zone allows: ${max}. Remove one to name another.`
      : `The player's name, as the zone knows it. They have to have logged in to the zone. ${names.length} of ${max} named.`;
    const f = field("Add a co-moderator", i, hintText);
    const go = button("Add", "btn btn-secondary btn-sm");
    go.type = "submit";
    go.setAttribute("aria-label", `Add a co-moderator to ${rec.name}`);
    if (full) { i.disabled = true; go.disabled = true; }
    const acts = el("div", "acts");
    acts.append(go);
    form.append(f.wrap, acts);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const p = playerProblem(i.value);
      if (p) { f.hint.textContent = p; f.hint.dataset.kind = "err"; i.setAttribute("aria-invalid", "true"); return; }
      const who = i.value.trim();
      await op("add_arena_comod", who, go, `${who} is now a co-moderator of ${rec.name}.`);
    });
    parts.push(form);
    list.replaceChildren(...parts);
  }

  async function op(name, player, b, done) {
    b.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, name, { name: arena, player });
    b.disabled = false;
    if (!r || left()) return;
    if (!r.ok) {
      const zc = r.data && r.data.error ? r.data.error.zone_code : "";
      if (zc === "not_comod" || zc === "wrong_state") await draw();
      say(msg, comodRefusal(r, zoneMessage, max));
      msg.focus?.();
      return;
    }
    await draw();
    say(msg, done, "ok");
    msg.focus?.();
  }

  await draw();
}

/* -------------------------------------------------------------- the tab */

/** The address of an arena's page on My arenas. */
const arenaHref = (zid, arena) => `/my-arenas/#${new URLSearchParams({ zone: zid, arena })}`;

/** What a page has read of a zone's arena log, kept between refreshes: an action reads only the
    events after the newest one here, so staff stay well inside the site's limit on relayed
    requests. Pitches come from records (answers, arena_status, or an event's `record` when the
    zone sends one) and are asked for once per arena. Answers { events, pitches, notePitch(rec),
    readNew() → { ok: true }, the refusal, or null }. */
export function arenaLogReader(ask, zid, left) {
  const events = [];
  let lastSeq = 0;
  const pitches = new Map();
  const notePitch = (rec) => {
    if (rec && typeof rec.name === "string" && typeof rec.pitch === "string") pitches.set(rec.name, rec.pitch);
  };
  /** Reads the zone's log after the newest event this page has, to its end. */
  async function readNew() {
    for (;;) {
      const r = await ask(zid, "arena_log", { after: lastSeq });
      if (!r) return null;
      if (!r.ok) return r;
      const page = (r.data && r.data.ok && Array.isArray(r.data.ok.events)) ? r.data.ok.events : [];
      for (const e of page) {
        if (!e || !Number.isInteger(e.seq) || e.seq <= lastSeq) continue;
        events.push(e);
        lastSeq = e.seq;
        notePitch(e.record);
      }
      if (page.length < LOG_PAGE || left()) return { ok: true };
    }
  }
  return { events, pitches, notePitch, readNew };
}

/** The table of arena records a page shows, with each record's actions (staffActions, or a link),
    a reason or player name asked for in place. `ctx`: { el, say, ask, zoneMessage, zid, left,
    notePitch, refresh }, `refresh` called after each action. Answers { openLink, recordRows }. */
export function recordTools(ctx) {
  const { el, say, ask, zoneMessage, zid, left, notePitch, refresh } = ctx;
  const { field, input, button } = kit(el);
  const refused = (r) => refusalWords(r, zoneMessage);

  /** "Open <arena>": its page on My arenas. */
  const openLink = (arena) => {
    const a = el("a", "btn btn-secondary btn-sm", `Open ${arena}`);
    a.href = arenaHref(zid, arena);
    return a;
  };

  /** One action, with its reason or player name asked for in place; `then` refreshes. */
  function actionButton(action, arena, msg, row) {
    const a = ACTIONS[action];
    const b = button(a.words);
    b.setAttribute("aria-label", `${a.words}: ${arena}`);
    b.addEventListener("click", async () => {
      if (!a.needs) { await act(action, arena, {}, msg, b); return; }
      if (row.querySelector(".ar-ask")) return;
      // A form, so Enter in the field sends it; its buttons are plain buttons, so a click sends once.
      const box = el("form", "ar-ask");
      box.setAttribute("novalidate", "");
      const i = input();
      if (a.needs === "reason") i.setAttribute("maxlength", String(TEXT_MAX));
      const f = field(a.prompt, i, "");
      const ok = button(`${a.words} ${arena}`, "btn btn-primary btn-sm");
      const cancel = button("Cancel", "btn btn-text btn-sm");
      const row2 = el("div", "acts");
      row2.append(ok, cancel);
      box.append(f.wrap, row2);
      row.append(box);
      i.focus?.();
      cancel.addEventListener("click", () => { box.remove(); b.focus?.(); });
      const send = async () => {
        const v = i.value.trim();
        const p = a.needs === "reason" ? textProblem(v, "The reason") : (v ? "" : "Give the player's name.");
        if (p) { f.hint.textContent = p; f.hint.dataset.kind = "err"; i.setAttribute("aria-invalid", "true"); return; }
        await act(action, arena, { [a.needs]: v }, msg, ok);
      };
      ok.addEventListener("click", send);
      box.addEventListener("submit", (e) => { e.preventDefault(); send(); });
    });
    return b;
  }

  async function act(action, arena, extra, msg, b) {
    b.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, ACTIONS[action].op, { name: arena, ...extra });
    b.disabled = false;
    if (!r || left()) return;
    if (!r.ok) {
      const zc = r.data && r.data.error ? r.data.error.zone_code : "";
      if (zc === "wrong_state") await refresh();
      say(msg, refused(r));
      msg.focus?.();
      return;
    }
    const rec = r.data && r.data.ok ? r.data.ok.arena : null;
    notePitch(rec);
    await refresh();
    say(msg, doneWords(action, rec, arena), "ok");
    // The button that was pressed may be gone (the list was redrawn): keep focus on the outcome.
    msg.focus?.();
  }

  function recordRows(list, withActions, msg) {
    const table = el("table", "mz-table ar-table");
    const thead = el("thead");
    const tr = el("tr");
    ["Arena", "Owner", "State", "About"].forEach((t) => tr.append(el("th", "", t)));
    if (withActions) {
      const th = el("th", "", "");
      th.append(el("span", "sr-only", "Actions"));
      tr.append(th);
    }
    thead.append(tr);
    const tbody = el("tbody");
    for (const rec of list) {
      const r = el("tr");
      const about = el("td", "ar-about");
      if (rec.pitch) about.append(el("span", "ar-pitch", rec.pitch));
      if (rec.reason) about.append(el("span", "ar-reason", `Reason: ${rec.reason}`));
      const nameCell = el("td", "ar-arena", rec.name);
      nameCell.dataset.arena = rec.name;
      r.append(nameCell, el("td", "ar-owner", rec.owner), el("td", "", rec.state ? stateWords(rec.state) : "Not known yet"), about);
      if (withActions) {
        const cell = el("td", "ar-acts");
        for (const a of withActions(rec)) cell.append(typeof a === "string" ? actionButton(a, rec.name, msg, cell) : a);
        r.append(cell);
      }
      tbody.append(r);
    }
    table.append(thead, tbody);
    return table;
  }
  return { openLink, recordRows };
}

/** The zone's staff part: requests waiting for a decision and the owned arenas, each with its
    staff actions (approve, decline, suspend...). Shown only to the zone's staff with zonelink_arenas,
    as the zone says (website#501); a zone that can't say shows it, and refuses anyone not on its
    staff list. My zones' Arena requests tab and My arenas' Staff desk (website#480) both show it.
    `ctx`: { el, say, ask, zoneMessage, left, zid, fetchImpl }, and, from a page that reads the log
    itself, `log` (arenaLogReader) and `tools` (recordTools). Appends the part to `body` and answers
    { section, owned, log, draw(log) → whether it drew the lists, refresh() }: `draw` takes readNew's
    answer; `refresh` reads the log and draws (a page that has no log of its own). With `split`
    (the desk) it is two sections the page places, `section` (Arena requests) and `owned`
    (Player-owned arenas), and appends neither; without, `owned` is null. */
export function showStaffArenas(body, ctx) {
  const { el, ask, zoneMessage, left, zid } = ctx;
  const { status, section } = kit(el);
  const refused = (r) => refusalWords(r, zoneMessage);
  const log = ctx.log || arenaLogReader(ask, zid, left);
  const { events, pitches, notePitch } = log;
  const tools = ctx.tools || recordTools({ ...ctx, notePitch, refresh: () => refresh() });
  const { recordRows } = tools;
  const queueBody = el("div");
  const allBody = el("div");
  const staffMsg = status("alert");
  // `split` (the Staff desk, in Dare's order): two sections the page places, Arena requests and
  // Player-owned arenas, each with its own line for an action's outcome; else one, appended to `body`
  let staff, owned = null;
  let ownedMsg = staffMsg;
  if (ctx.split) {
    staff = section("Arena requests");
    staff.append(el("p", "hint", "Requests waiting for a decision. The zone checks its staff list on each action."), staffMsg, queueBody);
    owned = section("Player-owned arenas");
    ownedMsg = status("alert");
    owned.append(ownedMsg, allBody);
  } else {
    staff = section("For the zone's staff");
    staff.append(el("p", "hint", "Deciding requests and looking after owned arenas. The zone checks its staff list on each action; for anyone else it refuses."));
    staff.append(staffMsg, el("h3", "h3", "Waiting for a decision"), queueBody, el("h3", "h3", "Owned arenas"), allBody);
    body.append(staff);
  }
  // The decisions are for the zone's staff with zonelink_arenas, as the zone says (website#501):
  // hidden for anyone else. A zone that can't say (before zone-link 0.28.0) shows them as before,
  // and refuses anyone not on its staff list. Asked once each time the view opens.
  // Hidden until the zone answers, while the rest of the view draws.
  const rightsRead = myRights(zid, ctx.fetchImpl);
  let decides = true;
  staff.hidden = true;
  if (owned) owned.hidden = true;

  async function draw(read) {
    if (!read || left()) return false;
    decides = decidesArenas(await rightsRead);
    if (left()) return false;
    staff.hidden = !decides;
    if (owned) owned.hidden = !decides;
    if (!read.ok) {
      queueBody.replaceChildren(el("p", "formmsg", refused(read)));
      allBody.replaceChildren();
      return false;
    }
    if (!decides) return false;
    const recs = arenasFromLog(events);
    const waiting = recs.filter((r) => r.state === "requested");
    // Ask for the pitches the tab doesn't have yet, newest requests first.
    const missing = waiting.filter((w) => !pitches.has(w.name)).sort((x, y) => y.at - x.at).slice(0, QUEUE_PITCHES);
    for (const w of missing) {
      const st = await ask(zid, "arena_status", { name: w.name });
      if (left()) return false;
      notePitch(st && st.ok && st.data && st.data.ok ? st.data.ok.arena : null);
    }
    for (const r of recs) if (pitches.has(r.name)) r.pitch = pitches.get(r.name);
    queueBody.replaceChildren(waiting.length
      ? recordRows(waiting, (rec) => staffActions(rec.state), staffMsg)
      : el("p", "hint", "No requests are waiting."));
    const rest = recs.filter((r) => r.state && r.state !== "requested" && r.state !== "declined");
    allBody.replaceChildren(rest.length
      ? recordRows(rest, (rec) => staffActions(rec.state), ownedMsg)
      : el("p", "hint", "No owned arenas yet."));
    return true;
  }
  async function refresh() {
    return draw(await log.readNew());
  }
  return { section: staff, owned, log, draw, refresh };
}

/** Fills `body` with the Arena requests tab. `ctx` comes from zones.js: { doc, el, say, ask,
    zoneMessage, left, vstate, info } (info: zone_info's answer). */
export async function showArenas(z, body, ctx) {
  const { el, say, ask, zoneMessage, left, vstate, info } = ctx;
  const policy = info && info.ok && info.data && info.data.ok ? info.data.ok.arenas : null;
  const zid = z.zone_id;
  const { status, section, field, input, button } = kit(el);
  const refused = (r) => refusalWords(r, zoneMessage);

  say(vstate, "");
  const lead = el("p", "hint ar-lead", "Players here can ask for an arena of their own. The arena log below is public: names, pitches and staff decisions are shown to everyone. An open arena is changed on its own page, under My arenas.");
  body.append(lead);

  // What this tab has read of the zone's log, and the record rows its sections share (arenaLogReader,
  // recordTools): an action refreshes the whole tab
  const arenaLog = arenaLogReader(ask, zid, left);
  const { events, pitches, notePitch } = arenaLog;
  const readNewEvents = arenaLog.readNew;
  let shownLog = LOG_SHOWN;
  const arenaTools = recordTools({ el, say, ask, zoneMessage, zid, left, notePitch, refresh: () => refresh() });
  const { openLink, recordRows } = arenaTools;

  // --- start an arena
  const start = section("Start an arena");
  const startSlot = el("div");
  // The form starts with the policy's limit; once list_my_arenas gives the player's own (zone-link
  // 0.21.0: a number, or null for staff, whom no limit applies to), it is drawn again with that,
  // only when that changes what it shows, and with what was typed in it kept.
  // The policy's limit as the zone applies it (the spec's default, 1, when it gives none).
  const policyPer = arenaLimit(policy, null);
  const sameAsPolicy = (limit) => limit === undefined || limit === policyPer;
  let startLimit;
  // At their limit (zone-link 0.21.0), the player gets the line My arenas shows in place of the
  // form, with the form's last answer kept under it.
  const drawFull = (words) => {
    const key = `full:${words}`;
    if (startLimit === key) return;
    const prev = startSlot.querySelector("[role=alert]") || startSlot.querySelector("[role=status]");
    const active = body.ownerDocument && body.ownerDocument.activeElement;
    const hadFocus = !!(active && typeof startSlot.contains === "function" && startSlot.contains(active));
    startLimit = key;
    const parts = [el("p", "hint ar-full", words)];
    let kept = null;
    if (prev && prev.dataset.kind === "ok" && prev.textContent) {
      kept = status("status");
      say(kept, prev.textContent, "ok");
      parts.push(kept);
    }
    startSlot.replaceChildren(...parts);
    if (kept && hadFocus) kept.focus?.(); // the button that sent the request is gone: focus its answer
  };
  const drawStart = (limit) => {
    const typed = [...startSlot.querySelectorAll("input"), ...startSlot.querySelectorAll("select")].map((e) => e.value);
    startLimit = limit;
    startSlot.replaceChildren(startArenaForm({ el, say, ask, zoneMessage, left, zid, policy, limit, onDone: async (rec) => { notePitch(rec); await refresh(); } }));
    const fields = [...startSlot.querySelectorAll("input"), ...startSlot.querySelectorAll("select")];
    if (typed.length === fields.length) fields.forEach((e, i) => { if (typed[i]) e.value = typed[i]; });
  };
  drawStart(undefined);
  start.append(startSlot);
  body.append(start);

  // --- my arenas: each open one links to its page
  const mine = section("Your arenas");
  const mineBody = el("div");
  const mineMsg = status("alert");
  mine.append(mineBody, mineMsg);
  body.append(mine);

  // --- arenas the player helps with as a co-moderator; shown when there are any
  const help = section("Helping");
  help.append(el("p", "hint", `Arenas whose owners named you a co-moderator. ${COMOD_NOTE}`));
  const helpBody = el("div");
  const helpMsg = status("alert");
  help.append(helpBody, helpMsg);
  help.hidden = true;
  body.append(help);

  // --- staff: deciding requests and looking after owned arenas (showStaffArenas, which the Staff
  // desk on My arenas shows too), with this tab's log and its refresh
  const staffPart = showStaffArenas(body, { ...ctx, zid, log: arenaLog, tools: arenaTools });

  // --- log
  const logSec = section("Arena log");
  const logBody = el("div");
  logSec.append(logBody);
  body.append(logSec);

  function renderLog() {
    if (!events.length) { logBody.replaceChildren(el("p", "hint", "Nothing has happened yet.")); return; }
    const ol = el("ol", "ar-log");
    ol.setAttribute("reversed", "");
    const newest = events.slice(-shownLog).reverse();
    for (const e of newest) {
      const li = el("li", "ar-event");
      li.append(el("span", "ar-when", whenWords(e.at)), el("span", "ar-what", eventWords(e)));
      ol.append(li);
    }
    const parts = [ol];
    if (events.length > shownLog) {
      const more = button("Show older events");
      more.addEventListener("click", () => { shownLog += LOG_SHOWN; renderLog(); });
      parts.push(el("p", "hint", `Showing the newest ${newest.length} of ${events.length}.`), more);
    }
    logBody.replaceChildren(...parts);
  }

  /** The arenas the player helps with: Open (its page) and Step down. */
  function renderHelping(list) {
    help.hidden = !list.length;
    if (!list.length) { helpBody.replaceChildren(); return; }
    helpBody.replaceChildren(recordRows(list, (rec) => {
      const out = [];
      if (rec.state === "active") out.push(openLink(rec.name));
      if (["active", "suspended", "archived"].includes(rec.state)) out.push(stepDownButton(rec));
      return out;
    }, helpMsg));
  }

  /** Step down from `rec`, after a second click that says what it means. */
  function stepDownButton(rec) {
    const wrap = el("span", "ar-step");
    const b = button("Step down");
    b.setAttribute("aria-label", `Step down from ${rec.name}`);
    b.addEventListener("click", () => {
      if (wrap.querySelector(".ar-ask")) return;
      const box = el("div", "ar-ask");
      box.append(el("p", "hint", `Stop helping with ${rec.name}? Only its owner can name you again.`));
      const yes = button(`Step down from ${rec.name}`, "btn btn-primary btn-sm");
      const no = button("Cancel", "btn btn-text btn-sm");
      const row = el("div", "acts");
      row.append(yes, no);
      box.append(row);
      wrap.append(box);
      yes.focus?.();
      no.addEventListener("click", () => { box.remove(); b.focus?.(); });
      yes.addEventListener("click", async () => {
        const me = myComodName(rec, z.bindings) || ((z.bindings || [])[0] || {}).name || "";
        await stepDown(rec.name, me, yes);
      });
    });
    wrap.append(b);
    return wrap;
  }

  async function stepDown(arena, player, b) {
    b.disabled = true;
    say(helpMsg, "Asking the zone…", "info");
    const r = await ask(zid, "remove_arena_comod", { name: arena, player });
    b.disabled = false;
    if (!r || left()) return;
    if (!r.ok) {
      const zc = r.data && r.data.error ? r.data.error.zone_code : "";
      if (zc === "not_comod" || zc === "wrong_state") await refresh();
      say(helpMsg, comodRefusal(r, zoneMessage, comodsMax(policy)));
      helpMsg.focus?.();
      return;
    }
    await refresh();
    say(helpMsg, `You no longer help with ${arena}.`, "ok");
    helpMsg.focus?.();
  }

  async function refresh() {
    const my = await ask(zid, "list_my_arenas");
    if (!my || left()) return;
    if (!my.ok) {
      mineBody.replaceChildren(el("p", "formmsg", refused(my)));
    } else {
      const mineOk = (my.data && my.data.ok) || {};
      const list = mineOk.arenas || [];
      list.forEach(notePitch);
      if (Object.prototype.hasOwnProperty.call(mineOk, "per_player")) {
        const limit = arenaLimit(policy, mineOk);
        // every record that isn't declined counts towards the limit (spec zone-link "Policy")
        const owned = (Array.isArray(list) ? list : []).filter((r) => r && typeof r.name === "string" && r.state !== "declined").map((r) => r.name);
        const infoOk = info && info.ok && info.data && info.data.ok ? info.data.ok : {};
        if (Number.isFinite(limit) && owned.length >= limit) {
          const zoneName = typeof infoOk.name === "string" && infoOk.name.trim() ? infoOk.name.trim().slice(0, 64) : "this zone";
          drawFull(noRoomWords(zoneName, owned, policy, mineOk, zoneOffers(infoOk, "set_arena_limit")));
        } else if (limit !== startLimit && !(sameAsPolicy(limit) && sameAsPolicy(startLimit))) drawStart(limit);
      }
      mineBody.replaceChildren(list.length
        ? recordRows(list, (rec) => (rec.state === "archived" ? ["revive"] : rec.state === "active" && typeof rec.name === "string" ? [openLink(rec.name)] : []), mineMsg)
        : el("p", "hint", "You own no arenas here yet."));
      const helping = (my.data && my.data.ok && Array.isArray(my.data.ok.helping) ? my.data.ok.helping : [])
        .filter((r) => r && typeof r.name === "string");
      helping.forEach(notePitch);
      renderHelping(helping);
    }

    // The Arena log is everyone's: drawn as soon as it is read. Only the staff section waits for
    // the rights (website#501).
    const log = await readNewEvents();
    if (!log || left()) return;
    if (log.ok) renderLog();
    else logBody.replaceChildren(el("p", "formmsg", refused(log)));
    if (!(await staffPart.draw(log))) return;
    renderLog();
  }

  await refresh();
}
