/* My zones → an arena's editors → Controls: who may enter the arena, a restart, and its greeting and
   timed messages (spec zone-link 0.16.0, "Arena controls"). zone-owner.js puts this part beside
   the Settings, for the arena's owner and for its co-moderators.

   It reads arena_controls and shows only the kinds the zone lists in zone_info's
   `arenas.owner_controls`; a zone that lists none, or is older and sends no such list, gets a
   note instead. Changes are set_arena_privacy, restart_arena, cancel_restart and
   set_arena_messages, relayed by the site; each answers the arena's controls afterwards. A
   co-moderator sees the privacy but may not change it (the spec keeps that to the owner).
   The owner's Discard and Reopen (zone-link 0.40.0) are here too; My arenas shows them apart.
   Text from a zone (names, messages) is only ever set as textContent. */

/* ------------------------------------------------------------ pure parts */

export const CONTROL_KINDS = ["privacy", "restart", "messages"];
/** The spec's defaults for the control policy, for a zone that leaves a value out. */
export const CONTROL_DEFAULTS = { invites_max: 50, messages_max: 5, message_min_secs: 300, restarts_per_hour: 4 };
/** A greeting's or a timed message's most characters. */
export const MESSAGE_CHARS = 200;
/** The longest time between two sendings of a timed message, in seconds. */
export const EVERY_MAX = 86400;
/** How far ahead a restart may be set, in seconds (seven days). */
export const RESTART_AHEAD = 604800;

/** The kinds of control the zone allows, as a Set; null for a zone older than zone-link 0.16.0,
    which sends no `owner_controls`. */
export function controlKinds(policy) {
  if (!policy || !Array.isArray(policy.owner_controls)) return null;
  return new Set(policy.owner_controls.filter((k) => CONTROL_KINDS.includes(k)));
}

/** The control policy's limits, with the spec's defaults for any left out. */
export function controlLimits(policy) {
  const p = policy || {};
  const n = (v, d) => (Number.isInteger(v) && v >= 0 ? v : d);
  return {
    invites: n(p.invites_max, CONTROL_DEFAULTS.invites_max),
    messages: n(p.messages_max, CONTROL_DEFAULTS.messages_max),
    minSecs: n(p.message_min_secs, CONTROL_DEFAULTS.message_min_secs),
    restarts: n(p.restarts_per_hour, CONTROL_DEFAULTS.restarts_per_hour),
  };
}

/** The note for a zone whose operator allows no controls, or that is too old to have them. */
export const CONTROLS_OFF_NOTE = "This zone doesn't let arena owners use these controls from the site: who may enter, restarts and arena messages are set in the zone itself.";

export const PRIVACY = [
  { id: "open", words: "Open", line: "Anyone may enter, and the arena is listed like any other." },
  { id: "hidden", words: "Hidden", line: "Only kept off the arena lists: anyone who knows its name may still enter." },
  { id: "invite", words: "Invite only", line: "Only you, your co-moderators, the players you invite and the zone's staff may enter. Anyone else in the arena is moved out to the zone's main arena." },
];
/** "hidden", "invite only", or "" for open: a badge's words. */
export const privacyBadge = (p) => (p === "hidden" ? "hidden" : p === "invite" ? "invite only" : "");

/** "Every 15 minutes", "every hour", "every 90 seconds". */
export function everyWords(secs) {
  if (secs % 3600 === 0) return secs === 3600 ? "every hour" : `every ${secs / 3600} hours`;
  if (secs % 60 === 0) return secs === 60 ? "every minute" : `every ${secs / 60} minutes`;
  return `every ${secs} seconds`;
}

/** What's wrong with a message's text, as the zone checks it, or "". */
export function messageProblem(text) {
  const t = String(text ?? "");
  if (!t.trim()) return "Write the message, or remove it.";
  const n = [...t].length;
  if (n > MESSAGE_CHARS) return `At most ${MESSAGE_CHARS} characters; this is ${n}.`;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(t)) return "Keep it to one line, with no special characters.";
  return "";
}

/** "2026-12-10T21:00" as the browser's local time → seconds since 1970, or NaN. */
export function localToUnix(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v || ""));
  if (!m) return NaN;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Math.floor(d.getTime() / 1000);
}
/** Seconds since 1970 → "2026-12-10T21:00" in local time, for a datetime-local input. */
export function unixToLocal(unix) {
  const d = new Date(unix * 1000);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** "Thursday 10 December, 21:00 (your time)". */
export function localWords(unix) {
  const d = new Date(unix * 1000);
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const p = (x) => String(x).padStart(2, "0");
  return `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())} (your time)`;
}

/** A control op's refusal in plain words; `fallback(r)` for the rest (zone-owner.js's). */
export function controlRefusal(r, policy, fallback) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  const lim = controlLimits(policy);
  switch (zcode) {
    case "forbidden": return "The zone doesn't let you change this: who may enter is the owner's to decide, and the rest only what the zone's operator allows.";
    case "unknown_player": return "The zone doesn't know that player. Check the name as it's spelled in the game.";
    case "bad_time": return "Pick a time later than now and at most seven days ahead.";
    case "not_running": return "The arena isn't running now, so there's nothing to restart. Set a restart for later, or wait until players are in it.";
    case "no_restart": return "No restart is set for this arena.";
    case "limit_reached":
      if (d.limit === "invites") return `The invite list can hold at most ${lim.invites} players.`;
      if (d.limit === "messages") return `The arena can have at most ${lim.messages} timed ${lim.messages === 1 ? "message" : "messages"}.`;
      if (d.limit === "message_secs") return `A timed message can be sent at most ${everyWords(lim.minSecs)}.`;
      if (d.limit === "restarts") return `The arena has been restarted ${lim.restarts} ${lim.restarts === 1 ? "time" : "times"} in the last hour, the most the zone allows. Try again later.`;
      return fallback(r);
    default: return fallback(r);
  }
}

/* ------------------------------------------------------------ discard and reopen */

/* An owner's discard (spec zone-link 0.40.0, archive_arena, "Discard"): the owner of an active
   record closes their own arena where the zone's OwnerControls has `discard`. It is not a
   deletion: the arena keeps its files, configuration and name, still counts towards the owner's
   arenas, and its owner may reopen it (revive_arena, which an owner of an archived record could
   always do). A co-moderator never may; the zone's staff close and reopen arenas on the Staff
   desk, whatever OwnerControls holds. Kept apart from CONTROL_KINDS: it is the owner's alone,
   not a control a co-moderator's rights may allow. */

/** Whether the zone lets arena owners discard their arenas: zone_info's `arenas.owner_controls`
    lists `discard` (compared without regard to case). False for a zone before 0.40.0. */
export function zoneOffersDiscard(policy) {
  return !!(policy && Array.isArray(policy.owner_controls)
    && policy.owner_controls.some((k) => typeof k === "string" && k.toLowerCase() === "discard"));
}

const lists = (info, op) => !!(info && Array.isArray(info.ops) && info.ops.includes(op));

/** Whether the player owns the arena's record in `state`. Ownership is the arena's row on My
    arenas (`row.owner`, from list_my_arenas' own records), never my_rights' `from`: an owner whose
    zone-wide group outranks the record's (a zone-wide smod or sysop) has `from` "zone" or "staff"
    there. The record's state is my_rights' entry's `record` (`ar`, as zone-rights.js arenaRights
    gives it) where the zone gave one, else the row's. An entry that says the player is the
    record's co-moderator never owns it. */
function ownsIn(ar, row, state) {
  if (!row || row.owner !== true) return false;
  if (ar && ar.from === "comod") return false;
  const record = ar && typeof ar.record === "string" ? ar.record : row.state;
  return record === state;
}

/** Whether a player may discard an arena: the zone lists archive_arena (zone_info's `ops`,
    `info`) and offers owners the discard (`policy`), and the player owns the arena's record,
    which is active ([ownsIn]). */
export function mayDiscard(policy, info, ar, row) {
  return zoneOffersDiscard(policy) && lists(info, "archive_arena") && ownsIn(ar, row, "active");
}

/** Whether a player may reopen an arena: the zone lists revive_arena, and the player owns the
    arena's record, which is archived ([ownsIn]): my_rights says a site offers an owner
    revive_arena on an archived record by its entry's `record`. Not from the discard offer: an
    owner reopens whether or not the zone lets owners discard. */
export function mayReopen(info, ar, row) {
  return lists(info, "revive_arena") && ownsIn(ar, row, "archived");
}

const playersWords = (n) => `${n} ${n === 1 ? "player is" : "players are"}`;

/** What the confirm says before a discard, line by line: the question naming the arena, then
    what happens. `players`: how many are in it now, or null when that isn't known. */
export function discardLines(name, players) {
  const who = Number.isInteger(players) && players > 0
    ? `${playersWords(players)} in it now: they are moved to the zone's main arena.`
    : Number.isInteger(players)
      ? "No one is in it now. Anyone who enters before it closes is moved to the zone's main arena."
      : "Anyone in it is moved to the zone's main arena.";
  return [
    `Discard ${name}?`,
    `${name} closes now, and no one can enter it until you reopen it.`,
    who,
    "Nothing is deleted: its map, files and settings are kept, and you can reopen it here.",
    "While it is closed it keeps its name, and it still counts towards the arenas you may have.",
  ];
}

/** A refusal of archive_arena or revive_arena in plain words; `fallback(r)` for the rest. */
export function discardRefusal(r, name, reopen, fallback) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  switch (zcode) {
    case "forbidden": return reopen
      ? `The zone doesn't let you reopen ${name}: only its owner may, while it is closed.`
      : `The zone doesn't let you discard ${name}: only its owner may, and only where the zone allows it.`;
    case "wrong_state": return reopen
      ? `${name} isn't closed now, so there is nothing to reopen. Reload the page to see its state.`
      : `${name} isn't open now, so it can't be discarded. Reload the page to see its state.`;
    case "limit_reached": return `${name} has had as many changes in the last minute as the zone allows. Try again in a minute.`;
    case "occupied": return `Players are in ${name}, and the zone didn't move them. Try again once it is empty.`;
    case "not_found": return `The zone has no arena called ${name} any more.`;
    default: return fallback(r);
  }
}

/** Fills `sec` with the owner's Discard for arena `name`: a button, then a confirm that names the
    arena and says what happens ([discardLines]), then archive_arena with `move_players`, as the
    confirm says. ctx: { el, button, status, say, ask(op, args) → the site's answer or null if the
    page moved on, players (number or null), refused(r), onDone(record) }. */
export function showDiscard(sec, name, ctx) {
  const { el, button, status, say, ask } = ctx;
  const box = el("div", "ac-part ac-discard");
  box.dataset.control = "discard";
  box.append(el("h5", "ac-h", `Discard ${name}`), el("p", "hint", "Close this arena for now. Nothing is deleted, and you can reopen it."));
  const msg = status();
  const go = button(`Discard ${name}…`, "btn fx-danger btn-sm");
  const confirmBox = el("div", "ac-confirm");
  const acts = el("div", "acts");
  acts.append(go);
  go.addEventListener("click", () => {
    if (confirmBox.children.length) return;
    const [question, ...what] = discardLines(name, ctx.players ?? null);
    const yes = button(`Discard ${name}`, "btn fx-danger btn-sm");
    const no = button("Keep it", "btn btn-text btn-sm");
    const row = el("div", "acts");
    row.append(yes, no);
    const q = el("p", "ac-question");
    q.append(el("strong", "", question));
    const list = el("ul", "ac-what");
    for (const line of what) list.append(el("li", "", line));
    confirmBox.setAttribute("role", "group");
    confirmBox.setAttribute("aria-label", question);
    confirmBox.replaceChildren(q, list, row);
    no.focus?.();
    no.addEventListener("click", () => { confirmBox.replaceChildren(); go.focus?.(); });
    yes.addEventListener("click", async () => {
      yes.disabled = no.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask("archive_arena", { name, move_players: true });
      if (!r) return;
      confirmBox.replaceChildren();
      if (!r.ok) { say(msg, discardRefusal(r, name, false, ctx.refused)); msg.focus?.(); return; }
      go.disabled = true;
      say(msg, `${name} is closed. Nothing was deleted: you can reopen it here.`, "ok");
      await ctx.onDone?.(r.data && r.data.ok ? r.data.ok.arena : null);
    });
  });
  box.append(acts, confirmBox, msg);
  sec.append(box);
  return box;
}

/** Fills `sec` with the owner's Reopen for their closed arena `name` (revive_arena). ctx as
    [showDiscard]'s, without `players`. */
export function showReopen(sec, name, ctx) {
  const { el, button, status, say, ask } = ctx;
  const box = el("div", "ac-part ac-reopen");
  box.dataset.control = "reopen";
  box.append(el("h5", "ac-h", `${name} is closed`), el("p", "hint", "No one can enter it. Its map, files and settings are kept: reopen it to let players in again."));
  const msg = status();
  const go = button(`Reopen ${name}`, "btn btn-primary btn-sm");
  go.addEventListener("click", async () => {
    go.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask("revive_arena", { name });
    if (!r) return;
    if (!r.ok) { go.disabled = false; say(msg, discardRefusal(r, name, true, ctx.refused)); msg.focus?.(); return; }
    say(msg, `${name} is open again.`, "ok");
    await ctx.onDone?.(r.data && r.data.ok ? r.data.ok.arena : null);
  });
  const acts = el("div", "acts");
  acts.append(go);
  box.append(acts, msg);
  sec.append(box);
  return box;
}

/* ------------------------------------------------------------ the part */

/** Fills `sec` (the Controls part) for arena `name`. ctx: { el, id, button, status, say, ask(op,
    args) → the site's answer or null if the page moved on, policy, comod, refused(r),
    onChanged(controls), rights, only }. `only`: the kinds this part shows, of those allowed (the
    arena builder's Overview shows who may enter and the restart, its Settings the messages); all
    when absent. With `rights` (zone-rights.js arenaRights, website#501), the
    controls the player's rights in the arena allow, and who may enter is changed only with
    arena_privacy; without, a co-mod sees who may enter and the owner changes it. */
export async function showControls(sec, name, ctx) {
  const { el, id, button, status, say, ask, policy } = ctx;
  const ar = ctx.rights || null;
  // who may enter is shown to anyone here, and changed only as `may` below says; the restart and
  // the messages need arena_controls
  const all = controlKinds(policy);
  const allowed = ar && all ? new Set([...all].filter((k) => k === "privacy" || ar.caps.has("arena_controls"))) : all;
  const kinds = allowed && Array.isArray(ctx.only) ? new Set([...allowed].filter((k) => ctx.only.includes(k))) : allowed;
  if (!kinds || !kinds.size) { sec.append(el("p", "hint ow-off", CONTROLS_OFF_NOTE)); return; }
  const lim = controlLimits(policy);
  const refused = (r) => controlRefusal(r, policy, ctx.refused);
  const loading = el("p", "hint", "Reading the arena's controls…");
  sec.append(loading);
  const read = await ask("arena_controls", { name });
  if (!read) return;
  if (!read.ok) { loading.textContent = refused(read); loading.className = "formmsg"; return; }
  let c = read.data && read.data.ok ? read.data.ok : {};
  loading.remove();
  const changed = (next) => { c = next || c; ctx.onChanged?.(c); };
  const sub = (kind, title) => {
    const box = el("div", "ac-part");
    box.dataset.control = kind;
    const h = el("h5", "ac-h", title);
    h.id = id("ac-h");
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", h.id);
    box.append(h);
    sec.append(box);
    return box;
  };

  // --- who may enter
  if (kinds.has("privacy")) {
    const box = sub("privacy", "Who may enter");
    const msg = status();
    const may = ar ? ar.caps.has("arena_privacy") : !ctx.comod;
    if (!may) box.append(el("p", "hint", ar ? "Your rights in this arena don't include changing who may enter. You can see it here." : "Only the arena's owner can change who may enter. You can see it here."));
    let invited = Array.isArray(c.invited) ? c.invited.slice() : [];
    let bad = -1; // the invite list's name the zone didn't know
    const group = el("div", "ac-radios");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Who may enter");
    const radios = PRIVACY.map((p) => {
      const r = el("input");
      r.type = "radio";
      r.name = id("ac-privacy");
      r.value = p.id;
      r.id = id("ac-p");
      r.checked = c.privacy === p.id || (!c.privacy && p.id === "open");
      r.disabled = !may;
      const l = el("label", "ac-radio");
      l.setAttribute("for", r.id);
      const words = el("span", "ac-radio-words");
      words.append(el("strong", "", p.words), el("span", "hint", p.line));
      l.append(r, words);
      group.append(l);
      return r;
    });
    const picked = () => (radios.find((r) => r.checked) || {}).value || "open";
    const list = el("ul", "ac-invites");
    const count = el("p", "hint ac-count");
    const inviteBox = el("div", "ac-invite-box");
    const addIn = el("input", "input");
    addIn.type = "text";
    addIn.id = id("ac-add");
    addIn.setAttribute("autocomplete", "off");
    addIn.disabled = !may;
    const addL = el("label", "", "Invite players");
    addL.setAttribute("for", addIn.id);
    const addHint = el("p", "hint", "Player names as in the game, separated by commas.");
    addHint.id = id("ac-hint");
    addIn.setAttribute("aria-describedby", addHint.id);
    const add = button("Add");
    const clear = button("Clear the list", "btn btn-text btn-sm");
    add.disabled = clear.disabled = !may;
    const addRow = el("div", "acts");
    addRow.append(add, clear);
    const save = button("Save who may enter", "btn btn-primary btn-sm");
    save.disabled = !may;
    const showInvites = () => {
      count.textContent = `${invited.length} of the ${lim.invites} players the list can hold. ${picked() === "invite" ? "" : "The list counts only while the arena is invite only."}`.trim();
      list.replaceChildren(...invited.map((n, i) => {
        const li = el("li", i === bad ? "ac-invite ac-bad" : "ac-invite");
        li.append(el("span", "", n));
        if (i === bad) li.append(el("span", "ac-why", " The zone doesn't know this player."));
        if (may) {
          const rm = button("Remove", "btn btn-text btn-sm");
          rm.setAttribute("aria-label", `Remove ${n} from the invite list`);
          rm.addEventListener("click", () => { invited.splice(i, 1); bad = -1; showInvites(); });
          li.append(rm);
        }
        return li;
      }));
      if (!invited.length) list.append(el("li", "hint", "Nobody is invited."));
    };
    add.addEventListener("click", () => {
      const names = addIn.value.split(",").map((s) => s.trim()).filter(Boolean);
      if (!names.length) { say(msg, "Write a player's name first."); return; }
      const have = new Set(invited.map((n) => n.toLowerCase()));
      const fresh = names.filter((n) => { const k = n.toLowerCase(); if (have.has(k)) return false; have.add(k); return true; });
      if (invited.length + fresh.length > lim.invites) { say(msg, `The invite list can hold at most ${lim.invites} players.`); return; }
      invited = invited.concat(fresh);
      addIn.value = "";
      bad = -1;
      say(msg, fresh.length ? `Added ${fresh.length}. Save to put the list into effect.` : "They're on the list already.", "info");
      showInvites();
    });
    clear.addEventListener("click", () => { invited = []; bad = -1; say(msg, "The list is cleared. Save to put it into effect.", "info"); showInvites(); });
    for (const r of radios) r.addEventListener("change", showInvites);
    save.addEventListener("click", async () => {
      save.disabled = true;
      say(msg, "Asking the zone…", "info");
      const privacy = picked();
      const r = await ask("set_arena_privacy", { name, privacy, invited });
      save.disabled = false;
      if (!r) return;
      if (!r.ok) {
        const d = r.data && r.data.error ? r.data.error.detail || {} : {};
        if (r.data && r.data.error && r.data.error.zone_code === "unknown_player" && Number.isInteger(d.index)) bad = d.index;
        showInvites();
        say(msg, bad >= 0 && invited[bad] ? `The zone doesn't know ${invited[bad]}. Check the name as it's spelled in the game, or remove it.` : refused(r));
        msg.focus?.();
        return;
      }
      bad = -1;
      changed(r.data && r.data.ok);
      invited = Array.isArray(c.invited) ? c.invited.slice() : invited;
      showInvites();
      const p = PRIVACY.find((x) => x.id === c.privacy) || PRIVACY[0];
      say(msg, c.privacy === "invite" ? `${name} is invite only, with ${invited.length} invited.` : `${name} is ${p.words.toLowerCase()}.`, "ok");
    });
    showInvites();
    inviteBox.append(el("h6", "ac-sub", "The invite list"), count, list);
    if (may) {
      const f = el("div", "field");
      f.append(addL, addIn, addHint);
      inviteBox.append(f, addRow);
    }
    const acts = el("div", "acts");
    if (may) acts.append(save);
    box.append(group, inviteBox, acts, msg);
  }

  // --- restart
  if (kinds.has("restart")) {
    const box = sub("restart", "Restart");
    const msg = status();
    box.append(el("p", "hint", "A restart starts the arena's game over: scores, flags, balls and timers. Players in it re-enter, as if they had just arrived. Its settings, files, bundles and bots stay."));
    // Whether the arena runs now: list_arenas says (null when the zone didn't).
    const la = await ask("list_arenas", {});
    if (!la) return;
    const row = la.ok && la.data && la.data.ok && Array.isArray(la.data.ok.arenas) ? la.data.ok.arenas.find((a) => a && a.name === name) : null;
    const live = row ? row.live === true : (la.ok ? false : null);
    const now = button("Restart now");
    const nowNote = el("p", "hint");
    if (live === false) { now.disabled = true; nowNote.textContent = "The arena isn't running now, so it can't be restarted now. You can still set a restart for later: it happens only if the arena is running then."; }
    const confirmBox = el("div", "ac-confirm");
    now.addEventListener("click", () => {
      if (confirmBox.children.length) return;
      const yes = button(`Restart ${name}`, "btn btn-primary btn-sm");
      const no = button("Cancel", "btn btn-text btn-sm");
      const acts = el("div", "acts");
      acts.append(yes, no);
      confirmBox.replaceChildren(el("p", "", `Restart ${name} now? Everyone in it re-enters and the scores start over.`), acts);
      yes.focus?.();
      no.addEventListener("click", () => { confirmBox.replaceChildren(); now.focus?.(); });
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        say(msg, "Asking the zone…", "info");
        const r = await ask("restart_arena", { name });
        if (!r) return;
        confirmBox.replaceChildren();
        if (!r.ok) { say(msg, refused(r)); msg.focus?.(); return; }
        changed(r.data && r.data.ok);
        showPending();
        say(msg, `${name} restarted. Players in it re-entered and the scores started over.`, "ok");
      });
    });
    const nowActs = el("div", "acts");
    nowActs.append(now);
    // Later
    const at = el("input", "input");
    at.type = "datetime-local";
    at.id = id("ac-at");
    const atL = el("label", "", "Restart at");
    atL.setAttribute("for", at.id);
    const atHint = el("p", "hint", "Your local time, within the next seven days. A restart set before is replaced.");
    atHint.id = id("ac-hint");
    at.setAttribute("aria-describedby", atHint.id);
    const nowUnix = () => Math.floor((ctx.now ? ctx.now() : Date.now()) / 1000);
    at.setAttribute("min", unixToLocal(nowUnix() + 60));
    at.setAttribute("max", unixToLocal(nowUnix() + RESTART_AHEAD));
    const set = button("Set the restart", "btn btn-primary btn-sm");
    const pending = el("div", "ac-pending");
    const showPending = () => {
      pending.replaceChildren();
      if (!Number.isInteger(c.restart_at)) return;
      const cancel = button("Cancel the restart", "btn btn-text btn-sm");
      cancel.addEventListener("click", async () => {
        cancel.disabled = true;
        const r = await ask("cancel_restart", { name });
        cancel.disabled = false;
        if (!r) return;
        if (!r.ok) {
          if (r.data && r.data.error && r.data.error.zone_code === "no_restart") { c = { ...c, restart_at: null }; showPending(); }
          say(msg, refused(r));
          return;
        }
        changed(r.data && r.data.ok);
        showPending();
        say(msg, "The restart is cancelled.", "ok");
      });
      pending.append(el("p", "ac-now", `A restart is set for ${localWords(c.restart_at)}.`), cancel);
    };
    set.addEventListener("click", async () => {
      const t = localToUnix(at.value);
      if (!Number.isFinite(t)) { say(msg, "Pick a date and a time first."); return; }
      if (t <= nowUnix() || t - nowUnix() > RESTART_AHEAD) { say(msg, refused({ error: { code: "zone_error" }, data: { error: { zone_code: "bad_time" } } })); return; }
      set.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask("restart_arena", { name, at: t });
      set.disabled = false;
      if (!r) return;
      if (!r.ok) { say(msg, refused(r)); msg.focus?.(); return; }
      changed(r.data && r.data.ok);
      showPending();
      say(msg, `The restart is set for ${localWords(c.restart_at ?? t)}.`, "ok");
    });
    const f = el("div", "field");
    f.append(atL, at, atHint);
    const setActs = el("div", "acts");
    setActs.append(set);
    showPending();
    box.append(nowActs, nowNote, confirmBox, f, setActs, pending, msg);
  }

  // --- messages
  if (kinds.has("messages")) {
    const box = sub("messages", "Messages");
    const msg = status();
    const minMin = Math.max(1, Math.ceil(lim.minSecs / 60));
    box.append(el("p", "hint", "The greeting goes to each player as they enter, only to them. Timed messages go to everyone in the arena while players are in it."));
    // greeting
    const g = el("textarea", "input ac-text");
    g.id = id("ac-greet");
    g.setAttribute("maxlength", String(MESSAGE_CHARS));
    g.setAttribute("rows", "2");
    g.value = typeof c.greeting === "string" ? c.greeting : "";
    const gl = el("label", "", "Greeting");
    gl.setAttribute("for", g.id);
    const gCount = el("p", "hint ac-chars");
    gCount.id = id("ac-hint");
    g.setAttribute("aria-describedby", gCount.id);
    const gChars = () => { gCount.textContent = `${[...g.value].length} of ${MESSAGE_CHARS} characters${g.value.trim() ? "" : ": no greeting"}.`; };
    g.addEventListener("input", gChars);
    const gClear = button("No greeting", "btn btn-text btn-sm");
    gClear.addEventListener("click", () => { g.value = ""; gChars(); });
    gChars();
    const gField = el("div", "field");
    const gActs = el("div", "acts");
    gActs.append(gClear);
    gField.append(gl, g, gCount, gActs);
    // timed
    let rows = (Array.isArray(c.timed) ? c.timed : []).map((t) => ({ text: t.text, mins: String(+(t.every / 60).toFixed(2)) }));
    let badRow = -1;
    const tCount = el("p", "hint ac-count");
    const list = el("ol", "ac-timed");
    const addT = button("Add a timed message");
    const showRows = () => {
      tCount.textContent = lim.messages
        ? `${rows.length} of the ${lim.messages} timed messages the zone allows, each at most ${everyWords(lim.minSecs).replace(/^every /, "once every ")}.`
        : "This zone allows no timed messages.";
      addT.disabled = rows.length >= lim.messages;
      list.replaceChildren(...rows.map((row, i) => {
        const li = el("li", i === badRow ? "ac-row ac-bad" : "ac-row");
        const t = el("input", "input ac-text");
        t.type = "text";
        t.id = id("ac-t");
        t.value = row.text;
        t.setAttribute("maxlength", String(MESSAGE_CHARS));
        const tl = el("label", "", `Message ${i + 1}`);
        tl.setAttribute("for", t.id);
        const chars = el("span", "hint ac-chars");
        const upd = () => { chars.textContent = `${[...t.value].length} of ${MESSAGE_CHARS}`; };
        t.addEventListener("input", () => { row.text = t.value; upd(); });
        upd();
        const m = el("input", "input ac-mins");
        m.type = "number";
        m.id = id("ac-m");
        m.setAttribute("min", String(minMin));
        m.setAttribute("max", String(EVERY_MAX / 60));
        m.value = row.mins;
        m.addEventListener("input", () => { row.mins = m.value; });
        const ml = el("label", "ac-every");
        ml.setAttribute("for", m.id);
        ml.append("Every ", m, " minutes");
        const rm = button("Remove", "btn btn-text btn-sm");
        rm.setAttribute("aria-label", `Remove message ${i + 1}`);
        rm.addEventListener("click", () => { rows.splice(i, 1); badRow = -1; showRows(); });
        const line = el("div", "ac-row-line");
        line.append(ml, rm);
        li.append(tl, t, chars, line);
        if (i === badRow) li.append(el("p", "ac-why", `At most ${everyWords(lim.minSecs).replace(/^every /, "once every ")}.`));
        return li;
      }));
    };
    addT.addEventListener("click", () => {
      if (rows.length >= lim.messages) return;
      rows.push({ text: "", mins: String(Math.max(minMin, 15)) });
      showRows();
    });
    const save = button("Save the messages", "btn btn-primary btn-sm");
    save.addEventListener("click", async () => {
      const greeting = g.value.trim() ? g.value.trim() : null;
      if (greeting !== null) { const p = messageProblem(greeting); if (p) { say(msg, `The greeting: ${p}`); return; } }
      const timed = [];
      for (const [i, row] of rows.entries()) {
        const p = messageProblem(row.text.trim());
        if (p) { badRow = -1; showRows(); say(msg, `Message ${i + 1}: ${p}`); return; }
        const secs = Math.round(Number(row.mins) * 60);
        if (!Number.isFinite(secs) || secs < lim.minSecs || secs > EVERY_MAX) {
          badRow = i;
          showRows();
          say(msg, `Message ${i + 1}: from ${minMin} to ${EVERY_MAX / 60} minutes.`);
          return;
        }
        timed.push({ text: row.text.trim(), every: secs });
      }
      save.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask("set_arena_messages", { name, greeting, timed });
      save.disabled = false;
      if (!r) return;
      if (!r.ok) {
        const d = r.data && r.data.error ? r.data.error.detail || {} : {};
        badRow = d.limit === "message_secs" && Number.isInteger(d.index) ? d.index : -1;
        showRows();
        say(msg, badRow >= 0 ? `Message ${badRow + 1}: ${refused(r)}` : refused(r));
        msg.focus?.();
        return;
      }
      badRow = -1;
      changed(r.data && r.data.ok);
      g.value = typeof c.greeting === "string" ? c.greeting : "";
      gChars();
      rows = (Array.isArray(c.timed) ? c.timed : []).map((t) => ({ text: t.text, mins: String(+(t.every / 60).toFixed(2)) }));
      showRows();
      const n = rows.length;
      say(msg, `Saved: ${c.greeting ? "a greeting" : "no greeting"} and ${n ? `${n} timed ${n === 1 ? "message" : "messages"}` : "no timed messages"}.`, "ok");
    });
    showRows();
    const tActs = el("div", "acts");
    tActs.append(addT);
    const acts = el("div", "acts");
    acts.append(save);
    box.append(gField, el("h6", "ac-sub", "Timed messages"), tCount, list, tActs, acts, msg);
  }
}
