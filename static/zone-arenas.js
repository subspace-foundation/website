/* My zones → a zone's Owned arenas tab (/zones/#zone=<id>&tab=owned): ask the zone for an arena of
   your own, follow your arenas, and, for the zone's staff, decide requests and look after owned
   arenas. The zone's public arena log is shown too.

   zones.js calls showArenas() for that view, for a zone whose link allows arenas (spec zone-link
   0.3.0, "Arena ownership"). Every call is an op the site relays (site-service docs/api.md,
   "Arenas"): request_arena, list_my_arenas, arena_status, arena_log, and the staff ops. The zone
   decides each one, staff included: the page cannot know who the zone's staff are, so it offers the
   staff tools to anyone and says so plainly when the zone refuses.
   Text from a zone (arena and player names, pitches, reasons) is only ever set as textContent.
   An owner changes an open arena of theirs with the editors in zone-owner.js.
   Since zone-link 0.10.0 an owner names co-moderators (add_arena_comod, remove_arena_comod), and
   a co-moderator sees the arenas they help with under "Helping" (list_my_arenas's `helping`),
   with the editors a co-moderator may use and a way to step down. */

import { showOwnerEditors, openOwnerPart, ownerKinds, comodKinds, OFF_NOTE } from "./zone-owner.js";
import { controlKinds, privacyBadge } from "./arena-controls.js";
import { zoneHasOwnerFeatures } from "./zone-owner-features.js";
import { api } from "./account.js";
import { directoryPath, joinHref } from "./arena-directory.js";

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
  if (perPlayer === 0 || perDay === 0) return ["This zone is not taking arena requests now."];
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
export const COMOD_NOTE = "A co-moderator may change the arena's settings, its features' settings and its bots, as its owner may. They upload nothing, and can step down at any time.";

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

/* -------------------------------------------------------------- the tab */

/** Fills `body` with the tab. `ctx` comes from zones.js: { doc, el, say, ask, zoneMessage, left,
    vstate, info } (info: zone_info's answer). */
export async function showArenas(z, body, ctx) {
  const { el, say, ask, zoneMessage, left, vstate, info, fetchImpl } = ctx;
  const policy = info && info.ok && info.data && info.data.ok ? info.data.ok.arenas : null;
  const zid = z.zone_id;
  let uid = 0;
  const id = (p) => `${p}-${++uid}`;
  const refused = (r) => refusalWords(r, zoneMessage);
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

  say(vstate, "");
  const lead = el("p", "hint ar-lead", "Players here can ask for an arena of their own. The arena log below is public: names, pitches and staff decisions are shown to everyone.");
  body.append(lead);

  // --- start an arena
  const start = section("Start an arena");
  const lines = policyLines(policy);
  if (lines.length) {
    const ul = el("ul", "ar-policy");
    for (const t of lines) ul.append(el("li", "", t));
    start.append(ul);
  }
  const form = el("form", "ar-form");
  form.setAttribute("novalidate", "");
  const nameIn = input("input ar-name");
  nameIn.setAttribute("maxlength", "15");
  nameIn.setAttribute("spellcheck", "false");
  const name = field("Name", nameIn, "Up to 15 letters, digits and -. Start with a letter and don't end with a digit.");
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
  if (policy && !takesRequests(policy)) go.disabled = true;
  else if (policy && !templates.length) {
    go.disabled = true;
    startMsg.textContent = "The zone has no arena setup to start one from, so it can't take requests now.";
    startMsg.dataset.kind = "info";
  }
  start.append(form);
  body.append(start);

  const check = () => {
    const nameP = nameIn.value.trim() ? nameProblem(nameIn.value) : "";
    name.hint.textContent = nameP || "Up to 15 letters, digits and -. Start with a letter and don't end with a digit.";
    name.hint.dataset.kind = nameP ? "err" : "";
    nameIn.setAttribute("aria-invalid", nameP ? "true" : "false");
    const left = TEXT_MAX - [...pitchIn.value.trim()].length;
    const pitchP = pitchIn.value.trim() ? textProblem(pitchIn.value, "The pitch") : "";
    pitch.hint.textContent = pitchP || (pitchIn.value.trim() ? `${plural(left, "character")} left. Everyone can read it.` : `Up to ${TEXT_MAX} characters. Everyone can read it.`);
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
    if (!r.ok) { say(startMsg, refused(r)); return; }
    const rec = r.data && r.data.ok ? r.data.ok.arena : null;
    notePitch(rec);
    say(startMsg, rec && rec.state === "active"
      ? `${rec.name} is open. In the zone, type ?go ${rec.name} to fly there.`
      : `Asked for ${args.name}. The zone's staff will look at it; this page shows their answer.`, "ok");
    nameIn.value = "";
    pitchIn.value = "";
    check();
    await refresh();
  });

  // --- my arenas
  const mine = section("Your arenas");
  const mineBody = el("div");
  const mineMsg = status("alert");
  const editBar = el("div", "acts ow-bar");
  const editBox = el("div", "ow-editors");
  // Co-moderators of the owner's open arenas (zone-link 0.10.0).
  const comodsOn = !!(info && info.ok && info.data && zoneHasComods(info.data.ok));
  // Owner features (zone-link 0.5.0): a Features part among the editors.
  const featuresOn = !!(info && info.ok && info.data && zoneHasOwnerFeatures(info.data.ok));
  const maxComods = comodsMax(policy);
  // Arena controls (zone-link 0.16.0): an editors' part, and a badge on an arena of the owner's
  // that is hidden or invite only (list_my_arenas doesn't say, so arena_controls is asked, once).
  const controls = controlKinds(policy);
  const controlsOn = !!(controls && controls.size);
  const privacyOf = new Map(); // arena → its privacy, as arena_controls said
  const comodBox = el("div", "ar-comods");
  const comodMsg = status("alert");
  const featBox = el("div", "ar-feats");
  const addedBox = el("div", "ar-added"); // after an Add: where the feature now runs
  mine.append(mineBody, mineMsg, editBar, addedBox, featBox, editBox, comodBox, comodMsg);
  body.append(mine);
  let editing = "";
  /** A saved mode an Armory link asked to open, waiting for the owner to pick its arena. */
  let pendingMode = null;
  const openEditors = async (arena, comod = false) => {
    editing = arena;
    const box = comod ? helpBox : editBox;
    (comod ? editBox : helpBox).replaceChildren();
    // An editor changed the arena: read what runs there again, and say where a new feature runs.
    const onChanged = async () => {
      const before = new Set((arenaFeats.get(arena) || []).map((f) => f.id));
      arenaFeats.delete(arena);
      await readArenaFeatures();
      if (left()) return;
      renderArenaFeatures();
      const now = arenaFeats.get(arena) || [];
      const added = now.filter((f) => !before.has(f.id));
      if (added.length && !comod && now.length > before.size) await showAdded(arena, added[added.length - 1]);
    };
    // A control changed: the badge, and the log's new event.
    const onControls = async (c) => {
      if (!comod && c && typeof c.privacy === "string") { privacyOf.set(arena, c.privacy); markPrivacy(); }
      const log = await readNewEvents();
      if (log && log.ok && !left()) renderLog();
    };
    await showOwnerEditors(arena, box, { el, say, ask, zoneMessage, left, policy, fetchImpl, zid, comod, features: featuresOn, onChanged, onControls });
    box.querySelector("h3")?.focus?.();
    return box;
  };
  /** The address of an arena's editors, and of a zone-wide feature's settings. */
  const hash = (v) => (ctx.routeHash ? ctx.routeHash({ zone: zid, ...v }) : "");
  /** "Edit <arena>": a link to the editors' address, which opens them in place when clicked here. */
  const editLink = (arena, comod = false, words = `Edit ${arena}`, edit = "") => {
    const a = el("a", "btn btn-secondary btn-sm", words);
    a.href = hash({ tab: "owned", own: arena, edit });
    a.addEventListener("click", async (e) => {
      e.preventDefault();
      // A saved mode waiting for its arena (an Armory link that named none) goes to this one.
      const saved = !comod && pendingMode ? pendingMode : null;
      pendingMode = null;
      ctx.setHash?.(saved ? { zone: zid, tab: "owned", own: arena, ...saved } : { zone: zid, tab: "owned", own: arena, edit });
      const box = await openEditors(arena, comod);
      if (saved && !left()) say(mineMsg, openOwnerPart(box, { edit: "features", ...saved }));
      else if (edit && !left()) say(mineMsg, openOwnerPart(box, { edit }));
    });
    return a;
  };
  // What runs in each of the owner's open arenas: its own features (arena_content), and the zone's
  // features that run there (list_features, which the zone may refuse to a player who isn't staff).
  // Read once a visit, and again for an arena whose editors changed it.
  const arenaFeats = new Map(); // arena → its own features, or null when the zone didn't say
  let zoneFeats; // undefined: not asked yet; null: refused
  let openNow = [];
  let helpingNow = []; // the active arenas the player helps with

  // --- arenas the player helps with as a co-moderator; shown when there are any
  const help = section("Helping");
  help.append(el("p", "hint", `Arenas whose owners named you a co-moderator. ${COMOD_NOTE}`));
  const helpBody = el("div");
  const helpMsg = status("alert");
  const helpBox = el("div", "ow-editors");
  help.append(helpBody, helpMsg, helpBox);
  help.hidden = true;
  body.append(help);

  // --- staff
  const staff = section("For the zone's staff");
  staff.append(el("p", "hint", "Deciding requests and looking after owned arenas. The zone checks its staff list on each action; for anyone else it refuses."));
  const queueH = el("h3", "h3", "Waiting for a decision");
  const queueBody = el("div");
  const allH = el("h3", "h3", "Owned arenas");
  const allBody = el("div");
  const staffMsg = status("alert");
  staff.append(staffMsg, queueH, queueBody, allH, allBody);
  body.append(staff);

  // --- log
  const logSec = section("Arena log");
  const logBody = el("div");
  logSec.append(logBody);
  body.append(logSec);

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

  // What this tab has read of the zone's log, kept between refreshes: an action reads only the
  // events after the newest one here, so staff stay well inside the site's limit on relayed
  // requests. Pitches come from records (answers, arena_status, or an event's `record` when the
  // zone sends one) and are asked for once per arena.
  const events = [];
  let lastSeq = 0;
  const pitches = new Map();
  let shownLog = LOG_SHOWN;
  const notePitch = (rec) => {
    if (rec && typeof rec.name === "string" && typeof rec.pitch === "string") pitches.set(rec.name, rec.pitch);
  };

  /** Reads the zone's log after the newest event this tab has, to its end. */
  async function readNewEvents() {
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

  /** The owner's co-moderators, for each of their open arenas. */
  function renderComods(open) {
    comodBox.replaceChildren();
    if (!comodsOn || !open.length) return;
    comodBox.append(el("h3", "h3", "Co-moderators"));
    if (maxComods === 0) {
      comodBox.append(el("p", "hint", "This zone's operator lets owners name no co-moderators."));
      return;
    }
    comodBox.append(el("p", "hint", COMOD_NOTE));
    for (const rec of open) comodBox.append(comodPart(rec));
  }

  /** One open arena's co-moderators: each with Remove, and a form to name another. */
  function comodPart(rec) {
    const part = el("div", "ar-comod");
    part.setAttribute("role", "group");
    const h = el("h4", "h3", rec.name);
    h.id = id("ar-ch");
    part.setAttribute("aria-labelledby", h.id);
    part.append(h);
    const names = comodsOf(rec);
    if (names.length) {
      const ul = el("ul", "ar-comod-list");
      for (const n of names) {
        const li = el("li");
        const rm = button("Remove");
        rm.setAttribute("aria-label", `Remove ${n} from ${rec.name}`);
        rm.addEventListener("click", () => comodOp("remove_arena_comod", rec.name, n, rm,
          `${n} is no longer a co-moderator of ${rec.name}.`));
        li.append(el("span", "ar-comod-name", n), rm);
        ul.append(li);
      }
      part.append(ul);
    } else {
      part.append(el("p", "hint", "None yet."));
    }
    const form = el("form", "ar-form ar-comod-add");
    form.setAttribute("novalidate", "");
    const i = input();
    i.setAttribute("maxlength", String(PLAYER_MAX));
    i.setAttribute("spellcheck", "false");
    const full = names.length >= maxComods;
    const hintText = full
      ? `${rec.name} has as many co-moderators as the zone allows: ${maxComods}. Remove one to name another.`
      : `The player's name, as the zone knows it. They have to have logged in to the zone. ${names.length} of ${maxComods} named.`;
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
      await comodOp("add_arena_comod", rec.name, who, go, `${who} is now a co-moderator of ${rec.name}.`);
    });
    part.append(form);
    return part;
  }

  /** The arenas the player helps with: Change (with a co-moderator's editors) and Step down. */
  function renderHelping(list) {
    help.hidden = !list.length;
    if (!list.length) { helpBody.replaceChildren(); return; }
    const mayEdit = comodKinds(policy).size > 0 || featuresOn || controlsOn;
    helpBody.replaceChildren(recordRows(list, (rec) => {
      const out = [];
      if (rec.state === "active" && mayEdit) out.push(editLink(rec.name, true));
      if (["active", "suspended", "archived"].includes(rec.state)) out.push(stepDownButton(rec));
      return out;
    }, helpMsg));
    if (!mayEdit && list.some((r) => r.state === "active")) {
      helpBody.append(el("p", "hint ow-off", "This zone's operator has not turned on settings changes from the site, so these arenas' settings are changed in the zone itself."));
    }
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
        await comodOp("remove_arena_comod", rec.name, me, yes, `You no longer help with ${rec.name}.`, helpMsg);
      });
    });
    wrap.append(b);
    return wrap;
  }

  /** Asks the zone for a co-moderator op, then brings the lists up to date. */
  async function comodOp(op, arena, player, b, done, msg = comodMsg) {
    b.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, op, { name: arena, player });
    b.disabled = false;
    if (!r || left()) return;
    if (!r.ok) {
      const zc = r.data && r.data.error ? r.data.error.zone_code : "";
      if (zc === "not_comod" || zc === "wrong_state") await refresh();
      say(msg, comodRefusal(r, zoneMessage, maxComods));
      msg.focus?.();
      return;
    }
    await refresh();
    say(msg, done, "ok");
    msg.focus?.();
  }

  async function refresh() {
    const my = await ask(zid, "list_my_arenas");
    if (!my || left()) return;
    if (!my.ok) {
      mineBody.replaceChildren(el("p", "formmsg", refused(my)));
    } else {
      const list = (my.data && my.data.ok && my.data.ok.arenas) || [];
      list.forEach(notePitch);
      mineBody.replaceChildren(list.length
        ? recordRows(list, (rec) => (rec.state === "archived" ? ["revive"] : []), mineMsg)
        : el("p", "hint", "You own no arenas here yet."));
      // The owner's editors, for an open arena: hidden, with a note, when the zone allows none.
      const open = list.filter((r) => r.state === "active" && typeof r.name === "string");
      editBar.replaceChildren();
      if (open.length && !ownerKinds(policy).size && !featuresOn && !controlsOn) {
        editBar.append(el("p", "hint ow-off", OFF_NOTE));
      } else {
        for (const r of open) editBar.append(editLink(r.name));
      }
      openNow = open.map((r) => r.name);
      await readPrivacy();
      if (left()) return;
      markPrivacy();
      await readArenaFeatures();
      if (left()) return;
      renderArenaFeatures();
      const helping = (my.data && my.data.ok && Array.isArray(my.data.ok.helping) ? my.data.ok.helping : [])
        .filter((r) => r && typeof r.name === "string");
      helping.forEach(notePitch);
      helpingNow = helping.filter((r) => r.state === "active").map((r) => r.name);
      renderComods(open);
      renderHelping(helping);
      const editable = [...open, ...helping.filter((r) => r.state === "active")];
      if (editing && !editable.some((r) => r.name === editing)) {
        editing = "";
        editBox.replaceChildren();
        helpBox.replaceChildren();
      }
    }

    const log = await readNewEvents();
    if (!log || left()) return;
    if (!log.ok) {
      const t = refused(log);
      logBody.replaceChildren(el("p", "formmsg", t));
      queueBody.replaceChildren(el("p", "formmsg", t));
      allBody.replaceChildren();
      return;
    }
    const recs = arenasFromLog(events);
    const waiting = recs.filter((r) => r.state === "requested");
    // Ask for the pitches the tab doesn't have yet, newest requests first.
    const missing = waiting.filter((w) => !pitches.has(w.name)).sort((x, y) => y.at - x.at).slice(0, QUEUE_PITCHES);
    for (const w of missing) {
      const st = await ask(zid, "arena_status", { name: w.name });
      if (left()) return;
      notePitch(st && st.ok && st.data && st.data.ok ? st.data.ok.arena : null);
    }
    for (const r of recs) if (pitches.has(r.name)) r.pitch = pitches.get(r.name);
    queueBody.replaceChildren(waiting.length
      ? recordRows(waiting, (rec) => staffActions(rec.state), staffMsg)
      : el("p", "hint", "No requests are waiting."));
    const rest = recs.filter((r) => r.state && r.state !== "requested" && r.state !== "declined");
    allBody.replaceChildren(rest.length
      ? recordRows(rest, (rec) => staffActions(rec.state), staffMsg)
      : el("p", "hint", "No owned arenas yet."));
    renderLog();
  }

  /** Asks each of the owner's open arenas' privacy, where it isn't known yet. */
  async function readPrivacy() {
    if (!controls) return;
    for (const name of openNow) {
      if (privacyOf.has(name)) continue;
      const r = await ask(zid, "arena_controls", { name });
      if (left()) return;
      privacyOf.set(name, r && r.ok && r.data && r.data.ok ? r.data.ok.privacy : null);
    }
  }
  /** A "hidden" or "invite only" badge by each of the owner's arenas that is. */
  function markPrivacy() {
    for (const td of mineBody.querySelectorAll(".ar-arena")) {
      const words = privacyBadge(privacyOf.get(td.dataset.arena));
      const old = td.querySelector(".ar-privacy");
      if (old) old.remove();
      if (words) td.append(el("span", "badge ar-privacy", words));
    }
  }

  /** Asks for what the owner's open arenas run, where it isn't known yet. */
  async function readArenaFeatures() {
    if (!openNow.length) return;
    for (const name of featuresOn ? openNow : []) {
      if (arenaFeats.has(name)) continue;
      const r = await ask(zid, "arena_content", { name });
      if (left()) return;
      const list = r && r.ok && r.data && r.data.ok && Array.isArray(r.data.ok.features) ? r.data.ok.features : null;
      arenaFeats.set(name, list ? list.filter((f) => f && typeof f.id === "string") : null);
    }
    if (zoneFeats === undefined) {
      const r = await ask(zid, "list_features");
      if (left()) return;
      const list = r && r.ok && r.data && r.data.ok && Array.isArray(r.data.ok.features) ? r.data.ok.features : null;
      zoneFeats = list ? list.filter((f) => f && typeof f.id === "string") : null;
    }
  }

  /** Under the Edit links: each open arena's features, each with an Edit. Zone-wide ones are marked
      as the zone's; their Edit (the zone's Features tab) works for the zone's staff only. */
  function renderArenaFeatures() {
    featBox.replaceChildren();
    for (const name of openNow) {
      // Without the owner feature ops the arena has no features of its own to list.
      const own = featuresOn ? arenaFeats.get(name) : [];
      const zoneOnes = (zoneFeats || []).filter((f) => f.scope === "zone" || (Array.isArray(f.arenas) && f.arenas.includes(name)));
      const box = el("div", "ar-feat-arena");
      box.append(el("h3", "h3", `Running in ${name}`));
      const ul = el("ul", "ar-feat-list");
      for (const f of own || []) {
        const li = el("li", "ar-feat");
        li.append(el("span", "ar-feat-name", `${f.name || f.id} ${f.version || ""}`.trim()), " ");
        li.append(editLink(name, false, `Edit ${f.name || f.id}`, "features"));
        ul.append(li);
      }
      for (const f of zoneOnes) {
        const li = el("li", "ar-feat ar-feat-zone");
        li.append(el("span", "ar-feat-name", `${f.name || f.id} ${f.version || ""}`.trim()), el("span", "ar-feat-by", " · added by the zone "));
        const a = el("a", "btn btn-text btn-sm", `Edit ${f.name || f.id}`);
        a.href = hash({ tab: "features", manage: f.id });
        a.setAttribute("aria-label", `Edit ${f.name || f.id} on the zone's Features tab (staff only)`);
        li.append(a);
        ul.append(li);
      }
      if (!ul.children.length && !featuresOn) continue;
      if (!ul.children.length) ul.append(el("li", "hint", own === null ? "The zone didn't say what runs here." : "No features yet. Open Edit to add a game mode."));
      box.append(ul);
      featBox.append(box);
    }
  }

  /** After an Add: the feature runs in `arena` now. Edit it, play there (when the zone gives a join
      link in the arena directory), or see the zone's page; Done closes the editors and shows the
      arena with the feature listed. */
  async function showAdded(arena, f) {
    const fname = f.name || f.id;
    const line = el("p", "ar-added-line", `${fname} now runs in ${arena}.`);
    line.setAttribute("role", "status");
    line.setAttribute("tabindex", "-1");
    const acts = el("div", "acts");
    acts.append(editLink(arena, false, `Edit ${arena}`, "features"));
    const dir = await api(directoryPath({ zone: zid, q: arena }), {}, fetchImpl);
    if (left()) return;
    const hit = dir && dir.ok && dir.data && Array.isArray(dir.data.arenas)
      ? dir.data.arenas.find((a) => a && a.arena === arena) : null;
    const join = hit ? joinHref(hit.join) : "";
    if (join) {
      const a = el("a", "btn btn-primary btn-sm", `Play ${arena}`);
      a.href = join;
      a.setAttribute("rel", "noopener");
      acts.append(a);
    }
    const zname = info && info.ok && info.data && info.data.ok && typeof info.data.ok.name === "string" ? info.data.ok.name.trim() : "";
    const page = el("a", "btn btn-text btn-sm", zname ? `${zname}'s arenas` : "The zone's arenas");
    page.href = `/arenas/?${new URLSearchParams({ zone: zid })}`;
    const done = el("button", "btn btn-secondary btn-sm", "Done");
    done.type = "button";
    done.addEventListener("click", () => {
      editing = "";
      editBox.replaceChildren();
      addedBox.replaceChildren();
      ctx.setHash?.({ zone: zid, tab: "owned" });
      const h = Array.from(featBox.querySelectorAll("h3")).find((x) => x.textContent === `Running in ${arena}`);
      if (h) { h.setAttribute("tabindex", "-1"); h.focus?.(); h.scrollIntoView?.({ block: "start" }); }
    });
    acts.append(page, done);
    addedBox.replaceChildren(line, acts);
    line.focus?.();
  }

  check();
  await refresh();
  // An Edit link's address: open that arena's editors, at the part it names.
  const want = { ...(ctx.open || {}) };
  // A saved mode from the Armory with no arena named: your one open arena, or you pick one, and
  // its Edit opens the wizard on the mode.
  if (want.mode && !want.own && !left()) {
    if (openNow.length === 1) {
      want.own = openNow[0];
      ctx.setHash?.({ zone: zid, tab: "owned", own: want.own, add: want.add, mode: want.mode });
    } else {
      pendingMode = { add: want.add, mode: want.mode };
      say(mineMsg, openNow.length
        ? "Pick the arena for your saved mode: press Edit on one of your open arenas below."
        : "You have no open arena here to add your saved mode to. Ask for one first.", openNow.length ? "info" : "err");
      return;
    }
  }
  if (want.own && !left()) {
    const mineOpen = openNow.includes(want.own);
    if (!mineOpen && !helpingNow.includes(want.own)) {
      say(mineMsg, `You have no open arena called ${want.own} here, so there's nothing to edit.`);
      return;
    }
    const box = await openEditors(want.own, !mineOpen);
    if (left()) return;
    say(mineMsg, openOwnerPart(box, want));
  }
}
