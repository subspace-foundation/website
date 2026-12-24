/* My zones → a zone's Bots tab (/zones/#zone=<id>&tab=bots): see and manage the headless bots of
   an arena (spec zone-link 0.6.0, "Bots"; the bots themselves are spec bots 0.2.0).

   zones.js shows the tab for a zone whose zone_info lists list_bots and set_bots. Every call is an
   op the site relays (site-service docs/api.md, the ops endpoint): list_my_arenas finds the
   player's own open arenas (and since zone-link 0.10.0 those they help with as a co-moderator,
   under `helping`), list_bots reads one arena's bots, set_bots changes them, and get_map
   reads the map for a patrol's waypoints and a guard's regions. The zone decides each one: an
   owner manages bots only in their own open arena, and only when the zone's operator allows it;
   the zone's staff in any arena. The page cannot know who the staff are, so it offers any arena to
   anyone and says so plainly when the zone refuses.
   Since zone-link 0.11.0 a bot has a skill and since 0.12.0 senses: list_bots answers `skills` and
   `senses` (the arena's default and highest), and only then does the page offer them, in the add
   form and on each bot's row. A zone that answers neither gets no new field and is sent nothing
   new: a 0.10 zone refuses `skill` with bad_request, a 0.11 zone `senses`.
   Text from a zone (bot, arena, player and region names) is only ever set as textContent. */

import { decodeLvl, drawLvl, MAP_TILES } from "./lvl-view.js";
import { Elvl } from "./map/elvl.js";
import { arenaRights, botsZoneWide } from "./zone-rights.js";

/* ------------------------------------------------------------ pure parts */

/** The behaviours, in the order the form offers them, with what each does. */
export const BEHAVIOURS = Object.freeze([
  ["roam", "Roam", "Flies about the arena and fires at enemies it meets."],
  ["idle", "Idle", "Stays where it enters and does not fire."],
  ["chase", "Chase", "Flies at the nearest enemy and fires at it."],
  ["patrol", "Patrol", "Flies its waypoints in turn, round and round, firing on the way."],
  ["guard", "Guard", "Stays in a region of the map and attacks enemies inside it."],
]);
/** The ships, 1 to 8. */
export const SHIPS = Object.freeze(["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"]);
/** The most waypoints a patrol has, and the most changes one set_bots carries (spec). */
export const ROUTE_MAX = 16;
/** The most teams with a match size in one arena. */
export const MATCHES_MAX = 8;
/** The longest bot name and region name, in characters. */
export const BOT_NAME_MAX = 20;
export const REGION_MAX = 32;

const STATES = {
  joining: "Joining",
  playing: "Playing",
  leaving: "Stepping aside",
  waiting: "Waiting for room",
};
/** A bot's state in words. */
export const botStateWords = (s) => STATES[s] || "Unknown";
/** A ship's name, or "Ship n" for one the page does not know. */
export const shipWords = (n) => SHIPS[n - 1] || `Ship ${n}`;
/** A behaviour's name. */
export const behaviourWords = (b) => (BEHAVIOURS.find(([k]) => k === b) || [b, String(b || "")])[1];

/** Whether the zone serves bots through the link: its zone_info lists both bot ops. */
export function zoneHasBots(info) {
  const ops = info && Array.isArray(info.ops) ? info.ops : [];
  return ops.includes("list_bots") && ops.includes("set_bots");
}
/** Whether the zone's operator lets arena owners manage bots (zone_info `arenas.owner_writes`). */
export function ownersMayBots(policy) {
  return !!policy && Array.isArray(policy.owner_writes) && policy.owner_writes.includes("bots");
}

/** What is wrong with a bot name (spec bots, "Bot names"), or "" when the zone may take it. The
    zone also checks it is not a player's or another bot's. */
export function botNameProblem(raw) {
  const s = String(raw ?? "");
  if (!s.trim()) return "Give the bot a name.";
  if (s.length > BOT_NAME_MAX) return `At most ${BOT_NAME_MAX} characters; this is ${s.length}.`;
  if (!/^[A-Za-z0-9 _.-]+$/.test(s)) return "Only letters a to z, digits, spaces, _, - and .";
  if (!/^[A-Za-z0-9]/.test(s)) return "Start with a letter or a digit.";
  if (s.endsWith(" ")) return "Don't end with a space.";
  if (s.includes("  ")) return "No two spaces in a row.";
  return "";
}

/** A whole number from `lo` to `hi` typed in a box, or null. */
export function wholeIn(raw, lo, hi) {
  const s = String(raw ?? "").trim();
  if (!/^(0|[1-9][0-9]*)$/.test(s)) return null;
  const n = Number(s);
  return n >= lo && n <= hi ? n : null;
}

/** Waypoints typed as "x, y; x, y" → { route: [[x, y], ...] } or { problem }. Tiles 0 to 1023. */
export function parseRoute(raw) {
  const t = String(raw ?? "").trim();
  if (!t) return { problem: "Give at least one waypoint: click the map, or type tiles like 512, 512." };
  const pts = t.split(";").map((p) => p.trim()).filter((p) => p !== "");
  const route = [];
  for (const p of pts) {
    const m = /^(\d{1,4})\s*,\s*(\d{1,4})$/.exec(p);
    const x = m ? Number(m[1]) : NaN, y = m ? Number(m[2]) : NaN;
    if (!m || x >= MAP_TILES || y >= MAP_TILES) return { problem: "Tiles separated by semicolons, like 10, 20; 30, 40 (each 0 to 1023)." };
    route.push([x, y]);
  }
  if (route.length > ROUTE_MAX) return { problem: `At most ${ROUTE_MAX} waypoints; this is ${route.length}.` };
  return { route };
}
/** A route back as text. */
export const routeText = (route) => (Array.isArray(route) ? route.map(([x, y]) => `${x}, ${y}`).join("; ") : "");

/** Client pixels to a tile, and a tile back to its centre in client pixels. */
export function mapTile(r, { clientX, clientY }) {
  const tile = (v) => Math.min(MAP_TILES - 1, Math.max(0, Math.floor(v * MAP_TILES)));
  return [tile((clientX - r.left) / r.width), tile((clientY - r.top) / r.height)];
}
export function tileCentre(r, [x, y]) {
  return { clientX: r.left + (x + 0.5) * r.width / MAP_TILES, clientY: r.top + (y + 0.5) * r.height / MAP_TILES };
}

/** The `add` change the form asks for, or { problem }. `form`: { bot, ship, behaviour, team,
    priority, route, region, skill, senses } as typed; `list`: list_bots' answer, which says whether
    the zone takes `skill` and `senses` at all. `default` is as if left out, so it is not sent. */
export function addChange(form, list) {
  const f = form || {};
  const bot = String(f.bot ?? "");
  const p = botNameProblem(bot);
  if (p) return { problem: p };
  const ship = wholeIn(f.ship, 1, 8);
  if (ship === null) return { problem: "Pick a ship." };
  if (!BEHAVIOURS.some(([k]) => k === f.behaviour)) return { problem: "Pick what the bot does." };
  const team = wholeIn(f.team, 0, 9999);
  if (team === null) return { problem: "The team is a number from 0 to 9999." };
  const priority = wholeIn(f.priority, 1, 9);
  if (priority === null) return { problem: "The priority is a number from 1 to 9." };
  const c = { do: "add", bot, ship, behaviour: f.behaviour, team, priority };
  if (f.behaviour === "patrol") {
    const r = parseRoute(f.route);
    if (r.problem) return r;
    c.route = r.route;
  }
  if (f.behaviour === "guard") {
    const g = String(f.region ?? "");
    if (!g) return { problem: "Pick the region the bot guards." };
    if (g.length > REGION_MAX || g !== g.trim()) return { problem: "That region name can't be sent." };
    c.region = g;
  }
  if (skillsOf(list) && SKILLS.includes(f.skill)) c.skill = f.skill;
  if (sensesOf(list) && SENSES.includes(f.senses)) c.senses = f.senses;
  return { change: c };
}

/** "3 bots here, at most 8. The zone has 5 of its 32. You added 2 of your 8." */
export function roomWords(list) {
  const l = list || {};
  const n = Array.isArray(l.bots) ? l.bots.length : 0;
  const lim = l.limits || {};
  const parts = [`${n} bot${n === 1 ? "" : "s"} here, at most ${Number.isInteger(l.max) ? l.max : "?"}.`];
  if (Number.isInteger(lim.zone) && Number.isInteger(l.zone_bots)) parts.push(`The zone has ${l.zone_bots} of its ${lim.zone}.`);
  if (Number.isInteger(l.your_bots)) {
    parts.push(Number.isInteger(lim.player) ? `You added ${l.your_bots} of your ${lim.player}.` : `You added ${l.your_bots}.`);
  }
  return parts.join(" ");
}

/** The sentence for a refused bot op: each of the zone's refusals in plain words (spec "Bots",
    "set_bots"), the rest as `zoneMessage` says them. A refusal of one change in several says which. */
export function botRefusal(r, zoneMessage) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  const words = (() => {
    switch (zcode) {
      case "forbidden": return "The zone doesn't let you manage bots here. An arena's owner manages bots in their own open arena, when the zone's operator allows it, and the zone's staff in any arena.";
      case "not_running": return "No one is in this arena now, so it has no bots. Bots play only while an arena is running.";
      case "bots_off": return "This zone has bots turned off.";
      case "bad_team": return "Bots can't be put on the spectators' team. Pick another team.";
      case "no_such_bot": return "The arena has no bot of that name. The list has been brought up to date.";
      case "no_such_region": return "The arena's map has no region of that name.";
      case "name_refused": return "That name can't be a bot's: 1 to 20 letters, digits, spaces, _, - and ., starting with a letter or a digit.";
      case "name_taken": return "A player or another bot in the zone has that name already. Pick another.";
      case "limit_reached":
        if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
        if (d.limit === "bots") return "The arena, or the zone, has as many bots as it allows. Remove one first.";
        if (d.limit === "bots_per_player") return "You have added as many bots as one player may, in all arenas together. Remove one first.";
        if (d.limit === "matches") return `${MATCHES_MAX} teams have a match size already, the most an arena has. Remove one first.`;
        return "The zone has reached one of its limits for this.";
      case "unknown_op": return "This zone does not manage bots through the site.";
      case "scope_denied": return "This zone does not take arena changes through the site.";
      case "not_found": return "The zone has no arena of that name.";
      case "bad_request": return "The zone did not accept that. Check the name, team, priority and waypoints.";
      default: return zoneMessage(r);
    }
  })();
  return Number.isInteger(d.index) && d.index > 0 ? `Change ${d.index + 1}: ${words}` : words;
}

/* ------------------------------------------------------- skill and senses */

/** The skill levels, lowest first (spec bots, "Skill"). */
export const SKILLS = Object.freeze(["easy", "normal", "hard", "expert"]);
/** The senses (spec bots, "Senses"). */
export const SENSES = Object.freeze(["human", "machine"]);
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : "");
/** A skill or senses in words: "Hard", "Machine". */
export const levelWords = (v) => cap(String(v || ""));

/** list_bots' `skills` when the zone has them (zone-link 0.11.0): { default, max }, else null. */
export function skillsOf(list) {
  const k = list && list.skills;
  return k && SKILLS.includes(k.default) && SKILLS.includes(k.max) ? { default: k.default, max: k.max } : null;
}
/** list_bots' `senses` when the zone has them (zone-link 0.12.0): { default, machine }, else null. */
export function sensesOf(list) {
  const s = list && list.senses;
  return s && SENSES.includes(s.default) && typeof s.machine === "boolean" ? { default: s.default, machine: s.machine } : null;
}

/** The Skill select's options, [value, words]: Default (the arena's default), then each level, those
    above the arena's highest marked: the zone takes them, but the bot plays at the highest. */
export function skillOptions(skills) {
  if (!skills) return [];
  const top = SKILLS.indexOf(skills.max);
  return [["default", `Default (${levelWords(skills.default)})`],
    ...SKILLS.map((k, i) => [k, i > top ? `${levelWords(k)} (this arena's highest is ${levelWords(skills.max)})` : levelWords(k)])];
}
/** The Senses select's options: Default, Human, and Machine only when the arena allows it (or the
    bot already has it, so its row says so). */
export function sensesOptions(senses, current = "") {
  if (!senses) return [];
  const out = [["default", `Default (${levelWords(senses.default)})`], ["human", "Human"]];
  if (senses.machine || current === "machine") out.push(["machine", "Machine"]);
  return out;
}

/** "Default skill Normal, highest Expert. Default senses Human; machine senses allowed." or "". */
export function levelLine(list) {
  const k = skillsOf(list), s = sensesOf(list);
  const parts = [];
  if (k) parts.push(`Default skill ${levelWords(k.default)}, highest ${levelWords(k.max)}.`);
  if (s) parts.push(`Default senses ${levelWords(s.default)}; ${s.machine ? "machine senses allowed" : "machine senses not allowed here"}.`);
  return parts.join(" ");
}

/** A typed arena name, as the link takes it, or "". */
export const arenaName = (raw) => {
  const s = String(raw ?? "").trim();
  return /^[A-Za-z0-9-]{1,15}$/.test(s) ? s.toLowerCase() : "";
};

/* -------------------------------------------------------------- the tab */

/** Fills `body` with the tab. `ctx` comes from zones.js: { doc, el, say, ask, zoneMessage, left,
    vstate, info, fromBase64 } (info: zone_info's answer). */
export async function showBots(z, body, ctx) {
  // `rights` (zone-rights.js myRights, website#501): the arenas listed are those whose bots the
  // player's rights there allow; null (not known) lists them as before
  const { doc, el, say, ask, zoneMessage, left, vstate, info, fromBase64, rights = null } = ctx;
  const zinfo = info && info.ok && info.data && info.data.ok ? info.data.ok : {};
  const policy = zinfo.arenas || null;
  const zid = z.zone_id;
  const refused = (r) => botRefusal(r, zoneMessage);
  let uid = 0;
  const id = (p) => `${p}-${++uid}`;
  const status = (role = "status") => {
    const p = el("p", "formmsg");
    p.setAttribute("role", role);
    p.setAttribute("tabindex", "-1");
    return p;
  };
  const section = (title) => {
    const s = el("section", "set-sec");
    const h = el("h2", "h2", title);
    h.id = id("bt-h");
    s.setAttribute("aria-labelledby", h.id);
    s.append(h);
    return s;
  };
  const field = (label, input, hintText) => {
    const wrap = el("div", "field");
    input.id = id("bt-f");
    const l = el("label", "", label);
    l.setAttribute("for", input.id);
    const hint = el("p", "hint bt-hint", hintText || "");
    hint.id = id("bt-hint");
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
  const select = (pairs) => {
    const s = el("select", "input");
    for (const [v, words] of pairs) {
      const o = el("option", "", words);
      o.value = String(v);
      s.append(o);
    }
    s.value = String(pairs[0][0]);
    return s;
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };

  say(vstate, "");
  body.append(el("p", "hint bt-lead", "Bots are players the zone flies itself. They fill teams until players come, and step aside for them. An arena's owner manages the bots in their own open arena; the zone's staff in any arena."));

  // --- which arena
  const pickSec = section("Arena");
  const mineBox = el("div", "acts bt-mine");
  const otherForm = el("form", "bt-other");
  otherForm.setAttribute("novalidate", "");
  const otherIn = input("input bt-arena");
  otherIn.setAttribute("maxlength", "15");
  otherIn.setAttribute("spellcheck", "false");
  const other = field("Another arena (for the zone's staff)", otherIn, "The arena's name, as the zone has it.");
  const otherGo = button("Show its bots");
  otherGo.type = "submit";
  const otherActs = el("div", "acts");
  otherActs.append(otherGo);
  otherForm.append(other.wrap, otherActs);
  pickSec.append(mineBox, otherForm);
  body.append(pickSec);

  // --- the arena's bots
  const botsSec = section("Bots");
  botsSec.hidden = true;
  const botsH = botsSec.children[0];
  const room = el("p", "hint bt-room");
  const listBox = el("div", "bt-list");
  const listMsg = status("alert");
  const allActs = el("div", "acts bt-allacts");
  botsSec.append(room, listBox, allActs, listMsg);
  body.append(botsSec);

  const addSec = section("Add a bot");
  addSec.hidden = true;
  body.append(addSec);
  const matchSec = section("Match sizes");
  matchSec.hidden = true;
  body.append(matchSec);

  let arena = "";
  let list = null;
  const maps = new Map();

  /** Sends one set_bots change for the open arena; on success the lists are drawn from its answer. */
  async function change(changes, msg, b) {
    if (b) b.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask(zid, "set_bots", { name: arena, changes });
    if (b) b.disabled = false;
    if (!r || left()) return false;
    if (!r.ok) {
      const zc = r.data && r.data.error ? r.data.error.zone_code : "";
      // A bot gone, or the arena stopped, meanwhile: read the list again, then say why.
      if (zc === "no_such_bot" || zc === "not_running") await load(arena, false);
      if (left()) return false;
      say(msg, refused(r));
      msg.focus?.();
      return false;
    }
    list = r.data && r.data.ok ? r.data.ok : list;
    render(changes);
    say(msg, "Done.", "ok");
    msg.focus?.();
    return true;
  }

  /** The Skill and Senses cells of a bot's row, when the zone has them: a select each, whose change
      is one `set` (team and priority as they are; `default` puts the arena's default back). */
  function levelCells(b) {
    const cells = [];
    const pick = (what, opts, now, member) => {
      const td = el("td", `bt-${member}`);
      const s = select(opts);
      s.value = now;
      s.dataset[member] = b.name;
      s.setAttribute("aria-label", `${what} of ${b.name}`);
      s.addEventListener("change", async () => {
        const ok = await change([{ do: "set", bot: b.name, team: b.team, priority: b.priority, [member]: s.value }], listMsg, s);
        if (!ok) s.value = now;
      });
      td.append(s);
      cells.push(td);
    };
    const k = skillsOf(list), se = sensesOf(list);
    if (k) pick("Skill", skillOptions(k), SKILLS.includes(b.skill) ? b.skill : "default", "skill");
    if (se) pick("Senses", sensesOptions(se, b.senses), SENSES.includes(b.senses) ? b.senses : "default", "senses");
    return cells;
  }

  function botRow(b) {
    const tr = el("tr");
    const where = b.behaviour === "patrol" && Array.isArray(b.route)
      ? `${behaviourWords(b.behaviour)} · ${b.route.length} waypoint${b.route.length === 1 ? "" : "s"}`
      : b.behaviour === "guard" && b.region ? `${behaviourWords(b.behaviour)} · ${b.region}` : behaviourWords(b.behaviour);
    tr.append(el("td", "bt-name", b.name), el("td", "", shipWords(b.ship)), el("td", "", where),
      ...levelCells(b),
      el("td", "num", String(b.team)), el("td", "num", String(b.priority)),
      el("td", `bt-state bt-${b.state}`, botStateWords(b.state)), el("td", "bt-by", b.by || ""));
    const cell = el("td", "ar-acts");
    const rm = button("Remove");
    rm.setAttribute("aria-label", `Remove ${b.name}`);
    rm.addEventListener("click", () => change([{ do: "remove", bot: b.name }], listMsg, rm));
    const set = button("Change team");
    set.setAttribute("aria-label", `Change the team or priority of ${b.name}`);
    set.addEventListener("click", () => {
      if (cell.querySelector(".ar-ask")) return;
      const box = el("form", "ar-ask");
      box.setAttribute("novalidate", "");
      const ti = input("input bt-num");
      ti.value = String(b.team);
      const pi = input("input bt-num");
      pi.value = String(b.priority);
      const tf = field("Team", ti, "0 to 9999.");
      const pf = field("Priority", pi, "1 to 9. Higher plays first when a team is full.");
      const ok = button(`Change ${b.name}`, "btn btn-primary btn-sm");
      const cancel = button("Cancel", "btn btn-text btn-sm");
      const row = el("div", "acts");
      row.append(ok, cancel);
      box.append(tf.wrap, pf.wrap, row);
      cell.append(box);
      ti.focus?.();
      cancel.addEventListener("click", () => { box.remove(); set.focus?.(); });
      const send = async () => {
        const team = wholeIn(ti.value, 0, 9999), priority = wholeIn(pi.value, 1, 9);
        tf.hint.textContent = team === null ? "A number from 0 to 9999." : "0 to 9999.";
        tf.hint.dataset.kind = team === null ? "err" : "";
        pf.hint.textContent = priority === null ? "A number from 1 to 9." : "1 to 9. Higher plays first when a team is full.";
        pf.hint.dataset.kind = priority === null ? "err" : "";
        if (team === null || priority === null) return;
        await change([{ do: "set", bot: b.name, team, priority }], listMsg, ok);
      };
      ok.addEventListener("click", send);
      box.addEventListener("submit", (e) => { e.preventDefault(); send(); });
    });
    cell.append(set, rm);
    if (b.behaviour === "patrol") {
      const edit = button("Edit route");
      edit.setAttribute("aria-label", `Edit route of ${b.name}`);
      if (editing?.name === b.name) editing.edit = edit;
      edit.addEventListener("click", () => editRoute(b, edit));
      cell.append(edit);
    }
    tr.append(cell);
    return tr;
  }

  const editor = el("div", "bt-form");
  botsSec.append(editor);
  let editing = null;
  function closeRoute() {
    editing = null;
    editor.replaceChildren();
  }
  function editRoute(b, edit) {
    editing = { name: b.name, edit };
    const map = routeMap(() => true);
    map.routeIn.value = routeText(b.route);
    const save = button("Save route", "btn btn-primary btn-sm");
    const cancel = button("Cancel", "btn btn-text btn-sm");
    const acts = el("div", "acts");
    acts.append(save, cancel);
    editor.replaceChildren(el("h3", "", `Route of ${b.name}`), map.routeF.wrap, map.mapBox,
      el("p", "hint", "Saving removes and re-adds this bot."), acts);
    cancel.addEventListener("click", () => { editing.edit.focus?.(); closeRoute(); });
    save.addEventListener("click", () => {
      // set changes team, priority and levels only. Replace the patrol in one request.
      const a = addChange({ ...b, bot: b.name, route: map.routeIn.value }, list);
      if (a.problem) { say(listMsg, a.problem); listMsg.focus?.(); return; }
      return change([{ do: "remove", bot: b.name }, a.change], listMsg, save);
    });
    map.routeIn.focus?.();
    loadMap(map);
  }

  function render(changes = []) {
    const l = list || {};
    const bots = Array.isArray(l.bots) ? l.bots : [];
    if (editing && (changes.some((c) => c.bot === editing.name) ||
        !bots.some((b) => b.name === editing.name && b.behaviour === "patrol"))) closeRoute();
    botsH.textContent = `Bots in ${arena}`;
    room.textContent = [roomWords(l), levelLine(l)].filter(Boolean).join(" ");
    if (!bots.length) listBox.replaceChildren(el("p", "hint", "No bots in this arena."));
    else {
      const table = el("table", "mz-table bt-table");
      const head = el("tr");
      ["Name", "Ship", "Does", ...(skillsOf(l) ? ["Skill"] : []), ...(sensesOf(l) ? ["Senses"] : []), "Team", "Priority", "State", "Added by"]
        .forEach((t) => head.append(el("th", "", t)));
      const th = el("th", "");
      th.append(el("span", "sr-only", "Actions"));
      head.append(th);
      const thead = el("thead");
      thead.append(head);
      const tbody = el("tbody");
      for (const b of bots) tbody.append(botRow(b));
      table.append(thead, tbody);
      listBox.replaceChildren(table);
    }
    allActs.replaceChildren();
    if (bots.length) {
      const all = button("Remove all bots");
      all.addEventListener("click", () => {
        if (allActs.querySelector(".bt-confirm")) return;
        const sure = button(`Yes, remove all ${bots.length}`, "btn btn-primary btn-sm bt-confirm");
        const no = button("Keep them", "btn btn-text btn-sm");
        allActs.append(sure, no);
        sure.focus?.();
        no.addEventListener("click", () => { sure.remove(); no.remove(); all.focus?.(); });
        sure.addEventListener("click", () => change([{ do: "remove_all" }], listMsg, sure));
      });
      allActs.append(all);
    }
    renderMatches();
    renderLevels();
  }

  // --- match sizes
  const matchBox = el("div");
  const matchMsg = status("alert");
  const matchForm = el("form", "bt-form bt-match");
  matchForm.setAttribute("novalidate", "");
  const mTeam = input("input bt-num");
  const mSize = input("input bt-num");
  const mt = field("Team", mTeam, "0 to 9999.");
  const ms = field("Players it fields", mSize, "1 to 16, players and bots together. Players always come first.");
  const mGo = button("Set the match size", "btn btn-primary btn-sm");
  mGo.type = "submit";
  const mActs = el("div", "acts");
  mActs.append(mGo);
  matchForm.append(mt.wrap, ms.wrap, mActs);
  matchSec.append(el("p", "hint", "A team with a match size fields that many, players and bots together: bots fill the places players leave, and the lowest priority steps aside when a player comes. A team without one has all its bots playing."), matchBox, matchForm, matchMsg);
  matchForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const team = wholeIn(mTeam.value, 0, 9999), size = wholeIn(mSize.value, 1, 16);
    if (team === null) { say(matchMsg, "The team is a number from 0 to 9999."); return; }
    if (size === null) { say(matchMsg, "The size is a number from 1 to 16."); return; }
    if (await change([{ do: "match", team, size }], matchMsg, mGo)) { mTeam.value = ""; mSize.value = ""; }
  });
  function renderMatches() {
    const m = list && Array.isArray(list.matches) ? list.matches : [];
    if (!m.length) { matchBox.replaceChildren(el("p", "hint", "No team has a match size.")); return; }
    const ul = el("ul", "ow-list bt-matches");
    for (const { team, size } of m) {
      const li = el("li");
      const rm = button("Remove");
      rm.setAttribute("aria-label", `Remove the match size of team ${team}`);
      rm.addEventListener("click", () => change([{ do: "match", team, size: 0 }], matchMsg, rm));
      li.append(el("span", "", `Team ${team} fields ${size}`), rm);
      ul.append(li);
    }
    matchBox.replaceChildren(ul);
  }

  // --- add a bot
  const addForm = el("form", "bt-form bt-add");
  addForm.setAttribute("novalidate", "");
  const nameIn = input("input bt-botname");
  nameIn.setAttribute("maxlength", String(BOT_NAME_MAX));
  nameIn.setAttribute("spellcheck", "false");
  const nameF = field("Name", nameIn, "1 to 20 letters, digits, spaces, _, - and .");
  const shipSel = select(SHIPS.map((s, i) => [i + 1, s]));
  const behSel = select(BEHAVIOURS.map(([k, w]) => [k, w]));
  const behF = field("What it does", behSel, BEHAVIOURS[0][2]);
  const teamIn = input("input bt-num");
  teamIn.value = "0";
  const prioIn = input("input bt-num");
  prioIn.value = "5";
  const addMap = routeMap(() => behSel.value === "patrol");
  const { routeIn, routeF, mapBox } = addMap;
  const regionSel = el("select", "input");
  const regionF = field("Region", regionSel, "");
  const skillSel = el("select", "input bt-skill");
  const skillF = field("Skill", skillSel, "Skill sets aim, dodging and pathing together. Above the arena's highest, the bot gets the highest.");
  const sensesSel = el("select", "input bt-senses");
  const sensesF = field("Senses", sensesSel, "Human: a player's senses: it reacts after a moment and sees about a screen around it. Machine: no reaction time, and every ship the zone sends it; never what a player couldn't see.");
  skillF.wrap.hidden = true;
  sensesF.wrap.hidden = true;
  /** The add form's Skill and Senses, from the open arena's list_bots: shown only when the zone
      answers `skills` or `senses`, and then Default first. */
  function renderLevels() {
    const k = skillsOf(list), se = sensesOf(list);
    const fill = (sel, opts) => {
      const keep = sel.value;
      sel.replaceChildren();
      for (const [v, words] of opts) { const o = el("option", "", words); o.value = v; sel.append(o); }
      sel.value = opts.some(([v]) => v === keep) ? keep : "default";
    };
    skillF.wrap.hidden = !k;
    sensesF.wrap.hidden = !se;
    fill(skillSel, k ? skillOptions(k) : []);
    fill(sensesSel, se ? sensesOptions(se) : []);
  }
  const addGo = button("Add the bot", "btn btn-primary");
  addGo.type = "submit";
  const addActs = el("div", "acts");
  addActs.append(addGo);
  const addMsg = status("alert");
  addForm.append(nameF.wrap, field("Ship", shipSel, "").wrap, behF.wrap,
    field("Team", teamIn, "0 to 9999: the frequency it plays on.").wrap,
    field("Priority", prioIn, "1 to 9. When a team is full, the lowest steps aside first.").wrap,
    skillF.wrap, sensesF.wrap, routeF.wrap, regionF.wrap, mapBox, addActs, addMsg);
  addSec.append(addForm);

  const showKind = async () => {
    const b = behSel.value;
    behF.hint.textContent = (BEHAVIOURS.find(([k]) => k === b) || BEHAVIOURS[0])[2];
    routeF.wrap.hidden = b !== "patrol";
    regionF.wrap.hidden = b !== "guard";
    mapBox.hidden = b !== "patrol" && b !== "guard";
    if (!mapBox.hidden) await loadMap(addMap);
  };
  behSel.addEventListener("change", showKind);
  nameIn.addEventListener("input", () => {
    const p = nameIn.value ? botNameProblem(nameIn.value) : "";
    nameF.hint.textContent = p || "1 to 20 letters, digits, spaces, _, - and .";
    nameF.hint.dataset.kind = p ? "err" : "";
    nameIn.setAttribute("aria-invalid", p ? "true" : "false");
  });
  const mapHelp = "Click to add a waypoint. Drag a waypoint to move it or click it to remove it.";
  function routeMap(patrol) {
    const routeIn = input("input bt-route");
    const routeF = field("Waypoints", routeIn, "Click the map or type tiles like 10, 20; 30, 40.");
    const mapBox = el("div", "bt-mapbox");
    const canvas = doc.createElement("canvas");
    canvas.className = "bt-canvas";
    canvas.setAttribute("role", "img");
    const mapNote = el("p", "hint bt-mapnote");
    mapBox.append(canvas, mapNote);

    function paint() {
      const m = maps.get(arena);
      if (!m) return;
      // Cache the level so dragging doesn't decode the tiles on every move.
      if (!m.base) {
        m.base = doc.createElement("canvas");
        drawLvl(m.base, m.tiles);
      }
      if (canvas.width !== MAP_TILES || canvas.height !== MAP_TILES) canvas.width = canvas.height = MAP_TILES;
      const g = canvas.getContext?.("2d");
      if (!g) return;
      g.drawImage(m.base, 0, 0);
      if (!patrol()) return;
      g.font = "bold 22px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const [i, [x, y]] of (parseRoute(routeIn.value).route || []).entries()) {
        g.fillStyle = "#ffdf60";
        g.beginPath();
        g.arc(x + 0.5, y + 0.5, 20, 0, 2 * Math.PI);
        g.fill();
        g.fillStyle = "#111";
        g.fillText(String(i + 1), x + 0.5, y + 0.5);
      }
    }
    routeIn.addEventListener("input", paint);
    function hit(ev, route) {
      const r = canvas.getBoundingClientRect();
      const radius = ev.pointerType === "touch" ? 20 : 10;
      return route.findIndex((p) => {
        const c = tileCentre(r, p);
        return Math.hypot(c.clientX - ev.clientX, c.clientY - ev.clientY) <= radius;
      });
    }
    function update(route) {
      mapNote.textContent = mapHelp;
      routeIn.value = routeText(route);
      paint();
    }
    let drag = null, moved = false;
    canvas.addEventListener("pointerdown", (ev) => {
      if (ev.button > 0 || drag || !patrol() || !maps.get(arena)) return;
      moved = false;
      const route = parseRoute(routeIn.value).route || [];
      const index = hit(ev, route);
      if (index < 0) return;
      canvas.setPointerCapture?.(ev.pointerId);
      drag = { id: ev.pointerId, start: ev, index, route, before: routeIn.value };
    });
    function move(ev) {
      if (!drag || drag.id !== ev.pointerId) return;
      const threshold = drag.start.pointerType === "touch" ? 8 : 3;
      if (!moved && Math.hypot(ev.clientX - drag.start.clientX, ev.clientY - drag.start.clientY) < threshold) return;
      moved = true;
      drag.route[drag.index] = mapTile(canvas.getBoundingClientRect(), ev);
      update(drag.route);
    }
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", (ev) => {
      if (!drag || drag.id !== ev.pointerId) return;
      move(ev);
      drag = null;
    });
    canvas.addEventListener("pointercancel", (ev) => {
      if (!drag || drag.id !== ev.pointerId) return;
      routeIn.value = drag.before;
      moved = false;
      drag = null;
      paint();
    });
    canvas.addEventListener("click", (ev) => {
      if (!patrol() || !maps.get(arena)) return;
      if (moved) { moved = false; return; }
      const { route, problem } = routeIn.value.trim() ? parseRoute(routeIn.value) : { route: [] };
      if (problem) { mapNote.textContent = problem; return; }
      const i = hit(ev, route);
      if (i >= 0) route.splice(i, 1);
      else if (route.length < ROUTE_MAX) route.push(mapTile(canvas.getBoundingClientRect(), ev));
      else { mapNote.textContent = `At most ${ROUTE_MAX} waypoints.`; return; }
      update(route);
    });
    return { routeIn, routeF, mapBox, canvas, mapNote, patrol, paint };
  }

  /** Reads the open arena's map once: its tiles for the picture, its regions for a guard. */
  async function loadMap(map) {
    const { canvas, mapNote, patrol, paint } = map;
    const name = arena;
    if (!maps.has(name)) {
      mapNote.textContent = `Reading the map of ${name}…`;
      const r = await ask(zid, "get_map", { arena: name });
      if (!r || left()) return;
      let m = null;
      const raw = r.ok && r.data.ok && r.data.ok.map ? fromBase64(r.data.ok.map.data) : null;
      const lvl = raw && decodeLvl(raw);
      if (lvl) {
        let regs = [];
        try { regs = Elvl.regions(raw); } catch { regs = []; }
        m = { tiles: lvl.tiles, regions: regs.map((x) => x.name).filter((n) => typeof n === "string" && n && n.length <= REGION_MAX && n === n.trim()) };
      }
      maps.set(name, m);
      if (!r.ok) mapNote.textContent = zoneMessage(r);
    }
    if (name !== arena) return;
    const m = maps.get(name);
    canvas.hidden = !m;
    if (m) {
      canvas.setAttribute("aria-label", `The map of ${name}`);
      paint();
      if (canvas.style) canvas.style.touchAction = patrol() ? "none" : "";
      mapNote.textContent = patrol() ? mapHelp : "";
    } else if (!mapNote.textContent || mapNote.textContent.startsWith("Reading")) {
      mapNote.textContent = "The map could not be read here. Type the waypoints; the zone checks them.";
    }
    if (map !== addMap) return;
    const regs = m ? m.regions : [];
    regionSel.replaceChildren();
    for (const n of regs) {
      const o = el("option", "", n);
      o.value = n;
      regionSel.append(o);
    }
    regionSel.value = regs[0] || "";
    regionSel.disabled = !regs.length;
    regionF.hint.textContent = regs.length ? "The bot stays in this region of the map." : "This arena's map has no regions, so a bot can't guard one here.";
  }

  addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = addChange({ bot: nameIn.value, ship: shipSel.value, behaviour: behSel.value, team: teamIn.value,
      priority: prioIn.value, route: routeIn.value, region: regionSel.value,
      skill: skillF.wrap.hidden ? "" : skillSel.value, senses: sensesF.wrap.hidden ? "" : sensesSel.value }, list);
    if (a.problem) { say(addMsg, a.problem); addMsg.focus?.(); return; }
    if (await change([a.change], addMsg, addGo)) {
      const added = (list && list.bots || []).find((b) => b.name.toLowerCase() === a.change.bot.toLowerCase());
      say(addMsg, added && added.state === "waiting"
        ? `${a.change.bot} is added and waits for room on team ${a.change.team}.`
        : `${a.change.bot} is added and joins the arena.`, "ok");
      nameIn.value = "";
      routeIn.value = "";
      addMap.paint();
    }
  });

  /** Opens `name`'s bots. */
  async function load(name, focus = true) {
    closeRoute();
    arena = name;
    say(listMsg, "Asking the zone…", "info");
    const r = await ask(zid, "list_bots", { name });
    if (!r || left() || name !== arena) return;
    botsSec.hidden = false;
    if (!r.ok) {
      list = null;
      botsH.textContent = `Bots in ${name}`;
      room.textContent = "";
      listBox.replaceChildren();
      allActs.replaceChildren();
      addSec.hidden = true;
      matchSec.hidden = true;
      say(listMsg, refused(r));
      if (focus) listMsg.focus?.();
      return;
    }
    say(listMsg, "");
    list = r.data && r.data.ok ? r.data.ok : {};
    addSec.hidden = false;
    matchSec.hidden = false;
    render();
    await showKind();
    if (focus) botsH.focus?.();
  }

  otherForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = arenaName(otherIn.value);
    other.hint.textContent = n ? "The arena's name, as the zone has it." : "Up to 15 letters, digits and -.";
    other.hint.dataset.kind = n ? "" : "err";
    if (n) await load(n);
  });

  // The player's own open arenas, and those they help with as a co-moderator, when the zone lets
  // owners manage bots (a co-moderator may as the owner may).
  const mine = await ask(zid, "list_my_arenas");
  if (!mine || left()) return;
  const got = mine.ok && mine.data && mine.data.ok ? mine.data.ok : {};
  const open = [...(Array.isArray(got.arenas) ? got.arenas : []), ...(Array.isArray(got.helping) ? got.helping : [])]
    .filter((a) => a && a.state === "active" && typeof a.name === "string")
    .filter((a) => { const ar = arenaRights(rights, a.name); return !ar || ar.caps.has("arena_bots"); });
  // a zone-wide arena_bots or zonelink_arenas sets bots whatever the operator's OwnerWrites says
  if (!ownersMayBots(policy) && !(rights && botsZoneWide(rights))) {
    if (open.length) mineBox.append(el("p", "hint bt-off", "This zone's operator has not turned on bots from the site for arena owners, so the bots in your arena are managed in the zone itself."));
  } else if (open.length) {
    for (const a of open) {
      const b = button(`Bots in ${a.name}`);
      b.addEventListener("click", () => load(a.name));
      mineBox.append(b);
    }
  } else {
    mineBox.append(el("p", "hint", "You own or help with no open arena here. An arena's owner and its co-moderators manage its bots here."));
  }
}
