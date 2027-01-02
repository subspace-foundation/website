// Makes packs from what the HUD timer, streak banner, team scoreboard, kill feed, event sounds, ship aura, Multi Kill and player settings recipes build (recipes.js), with the
// shipped runtime, for oss-pack to check and run headless:
//   node tests/create-e2e/make_recipe_packs.mjs <out-dir>
// writes <out-dir>/<name>.zip for each pack below and prints {name: file count} as JSON.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildPack } from "../../static/create/core.js";
import { designerFiles, withPack, MAIN_LUA_STUB } from "../../static/create/design.js";
import { BLANK_DESIGN, openPack, packBytes } from "../../static/create/open.js";
import { HUD_TIMER, STREAK_BANNER, TEAM_SCOREBOARD, KILL_FEED, EVENT_SOUNDS, SHIP_AURA, MULTI_KILL, PLAYER_SETTINGS, applyRecipe } from "../../static/create/recipes.js";

const out = process.argv[2];
if (!out) { console.error("usage: make_recipe_packs.mjs <out-dir>"); process.exit(2); }
const enc = new TextEncoder();
const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");

const meta = (id) => ({
  pack_id: `e2e.recipe-${id}`, version: "1.0.0", name: `Recipe ${id}`, api_version: 2,
  description: `A recipe test pack (${id}).`, authors: ["Open SubSpace contributors"], license: "MIT", homepage: "",
});

// oss-pack has no HUD panels, so the pack's own Lua stands in for the client: oss.hud_panel prints
// what it was asked, and ui.slot gives this pack's panels at 100,200, `grow` times the size asked.
// oss-pack's trace leaves out a text's colour, so each change of the clock (the last text drawn,
// over its outline's copies) prints `clock <text> <colour> <scale>`.
const panelStub = (packId, grow) => `local OWN = '${packId}:'
local placed = {}
oss.hud_panel = function(name, spec)
  placed[name] = spec
  print(string.format('hud_panel %s %dx%d %s %d %d range %d-%d %d-%d', name, spec.w, spec.h, spec.place.anchor,
    spec.place.dx, spec.place.dy, spec.min_w, spec.max_w, spec.min_h, spec.max_h))
  return true
end
local shown = nil
function on_draw_hud(ui)
  local last = nil
  local text = ui.text
  ui.text = function(x, y, s, o)
    last = string.format('clock %s %s %s', s, tostring(o and o.color), tostring(o and o.scale))
    return text(x, y, s, o)
  end
  ui.slot = function(full)
    local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
    local spec = name and placed[name]
    if not spec then return nil end
    return { x = 100, y = 200, w = spec.w * ${grow}, h = spec.h * ${grow}, shown = true, by = 'player' }
  end
  design.on_draw_hud(ui)
  if last ~= shown then shown = last; print(last) end
end
`;

// The banner's packs: the same panels, and each frame's texts with the alpha the runtime gave them
// (`banner "TRIPLE KILL"@1 "3 IN A ROW"@0.85`, or `banner -` when none), printed when they change.
// Moments come from the pack's own Lua at the times given: "k" a kill of mine, "d" my death, "a" I
// leave the arena and enter another.
const bannerStub = (packId, plan) => panelStub(packId, 1).replace(/function on_draw_hud\(ui\)[\s\S]*$/, `function on_draw_hud(ui)
  local seen = {}
  local text = ui.text
  ui.text = function(x, y, s, o)
    if s ~= '' then seen[#seen + 1] = string.format('%q@%s', s, tostring(o and o.alpha or 1)) end
    return text(x, y, s, o)
  end
  ui.slot = function(full)
    local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
    local spec = name and placed[name]
    if not spec then return nil end
    return { x = 100, y = 200, w = spec.w, h = spec.h, shown = true, by = 'player' }
  end
  design.on_draw_hud(ui)
  local line = 'banner ' .. (#seen > 0 and table.concat(seen, ' ') or '-')
  if line ~= shown then shown = line; print(line) end
end
local t = 0
local plan = { ${plan.map(([at, what]) => `{ ${at}, '${what}' }`).join(", ")} }
local next = 1
function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
  while plan[next] and t >= plan[next][1] do
    local w = plan[next][2]
    if w == 'a' then
      print('arena change')
      design.on_arena_leave()
      design.on_arena_enter('Next')
    else
      local mine = w == 'k'
      design.fire('kill', { killer = { pid = mine and 0 or 1 }, killed = { pid = mine and 1 or 0 } })
    end
    next = next + 1
  end
end
`);

// The scoreboard's packs: oss-pack keeps no scores, so the pack's own Lua gives oss.scores() (team
// 0 and 1 at nothing, the arena's timer at 94 s, ticking down at 0.5 s, 1.5 s and so on, so no
// second turns over at the run's first draw or its end) and scores the goals at the times given,
// "<freq>" a goal for that frequency (design.fire('goal')). Each frame's texts print as
// `board "RED"#ff6060@1 ... | #101820@0.6` (text, colour, alpha; then each rect's colour and alpha)
// when they change.
const scoreStub = (packId, plan) => panelStub(packId, 1).replace(/function on_draw_hud\(ui\)[\s\S]*$/, `local goals = { [0] = 0, [1] = 0 }
local t = 0
oss.scores = function()
  return { teams = { [0] = goals[0], [1] = goals[1] }, timer = math.max(0, math.floor(94.5 - t)) }
end
function on_draw_hud(ui)
  local seen, boxes = {}, {}
  local text, rect = ui.text, ui.rect
  ui.text = function(x, y, s, o)
    local one = string.format('%q%s@%s', s, tostring(o and o.color), tostring(o and o.alpha or 1))
    if seen[#seen] ~= one and not (o and o.color == '#000000') then seen[#seen + 1] = one end
    return text(x, y, s, o)
  end
  ui.rect = function(x, y, w, h, o)
    boxes[#boxes + 1] = string.format('%s@%s', tostring(o and o.color), tostring(o and o.alpha or 1))
    return rect(x, y, w, h, o)
  end
  ui.slot = function(full)
    local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
    local spec = name and placed[name]
    if not spec then return nil end
    return { x = 100, y = 200, w = spec.w, h = spec.h, shown = true, by = 'player' }
  end
  design.on_draw_hud(ui)
  local line = 'board ' .. table.concat(seen, ' ') .. ' | ' .. table.concat(boxes, ' ')
  if line ~= shown then shown = line; print(line) end
end
local plan = { ${plan.map(([at, freq]) => `{ ${at}, ${freq} }`).join(", ")} }
local next = 1
function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
  while plan[next] and t >= plan[next][1] do
    local freq = plan[next][2]
    goals[freq] = goals[freq] + 1
    design.fire('goal', { freq = freq })
    next = next + 1
  end
end
`);

// The kill feed's packs: kills from the pack's own Lua at the times given, each [at, killer,
// killed, bounty] with a player as "name/pid/freq" (pid 0 is me, --me's, on frequency 0). Each
// frame's texts print as `feed "Me"#60e070@1:87 " killed "#ffffff@1:87 ...` (text, colour, alpha
// and y, the outline's black copies left out), in the order drawn, when they change.
const feedStub = (packId, kills) => panelStub(packId, 1).replace(/function on_draw_hud\(ui\)[\s\S]*$/, `function on_draw_hud(ui)
  local seen = {}
  local text = ui.text
  ui.text = function(x, y, s, o)
    if not (o and o.color == '#000000') then
      seen[#seen + 1] = string.format('%q%s@%s:%d', s, tostring(o and o.color), tostring(o and o.alpha or 1), y)
    end
    return text(x, y, s, o)
  end
  ui.slot = function(full)
    local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
    local spec = name and placed[name]
    if not spec then return nil end
    return { x = 100, y = 200, w = spec.w, h = spec.h, shown = true, by = 'player' }
  end
  design.on_draw_hud(ui)
  local line = 'feed ' .. (#seen > 0 and table.concat(seen, ' ') or '-')
  if line ~= shown then shown = line; print(line) end
end
local function who(s)
  local name, pid, freq = string.match(s .. '/', '^(.-)/(%d+)/(%d+)/')
  return { name = name, pid = tonumber(pid), freq = tonumber(freq), ship = 1 }
end
local t = 0
local kills = { ${kills.map(([at, killer, killed, bounty]) => `{ ${at}, '${killer}', '${killed}', ${bounty ?? 0} }`).join(", ")} }
local next = 1
function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
  while kills[next] and t >= kills[next][1] do
    local k = kills[next]
    design.fire('kill', { killer = who(k[2]), killed = who(k[3]), bounty = k[4] })
    next = next + 1
  end
end
`);

// The event sounds' packs: the game's moments from the pack's own Lua at the times given, "k" a
// kill of mine, "d" my death, "o" a kill between two others, "g" a goal, "c:<text>" an arena
// message (a key comes from oss-pack's --key, entering the arena from its start). oss-pack logs
// what plays but not how, so each oss.sound call also prints `sound <asset> <volume> <key>`.
const eventStub = (plan) => `local sound = oss.sound
oss.sound = function(asset, o)
  print(string.format('sound %s %s %s', asset, tostring(o and o.volume), tostring(o and o.key)))
  return sound(asset, o)
end
local t = 0
local plan = { ${plan.map(([at, what]) => `{ ${at}, ${JSON.stringify(what)} }`).join(", ")} }
local next = 1
function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
  while plan[next] and t >= plan[next][1] do
    local w = plan[next][2]
    if w == 'k' then design.fire('kill', { killer = { pid = 0, freq = 0 }, killed = { pid = 1, freq = 1 } })
    elseif w == 'd' then design.fire('kill', { killer = { pid = 1, freq = 1 }, killed = { pid = 0, freq = 0 } })
    elseif w == 'o' then design.fire('kill', { killer = { pid = 1, freq = 1 }, killed = { pid = 2, freq = 2 } })
    elseif w == 'g' then design.fire('goal', { freq = 1 })
    elseif string.sub(w, 1, 2) == 'c:' then design.on_chat({ kind = 'arena', text = string.sub(w, 3) })
    end
    next = next + 1
  end
end
`;

// The aura's packs: each image the runtime draws on the under and world layers, with the options
// the client is given (`aura under assets/aura-glow.png -32 -32 64 64 follow 0 alpha 0.7 tint
// #4fc3ff add pulse 0.6/0.88 spin 0`), or `aura under -` when none, printed when it changes.
// Moments come from the pack's own Lua at the times given: "k" a kill of mine, "d" my death, "a" I
// leave the arena and enter another.
const auraStub = (plan) => `local shown = {}
local function wrap(layer, hook)
  return function(g)
    local seen = {}
    local image = g.image
    g.image = function(asset, x, y, w, h, o)
      o = o or {}
      local p = o.pulse
      seen[#seen + 1] = string.format('%s %d %d %d %d follow %s alpha %s tint %s %s pulse %s spin %s', asset, x, y, w or -1, h or -1,
        tostring(o.follow), tostring(o.alpha), tostring(o.tint), tostring(o.blend),
        p and string.format('%s/%s', tostring(p.rate), tostring(p.scale)) .. (p.alpha and ('/' .. tostring(p.alpha)) or '') or '-', tostring(o.spin or 0))
      return image(asset, x, y, w, h, o)
    end
    hook(g)
    local line = 'aura ' .. layer .. ' ' .. (#seen > 0 and table.concat(seen, ' | ') or '-')
    if line ~= shown[layer] then shown[layer] = line; print(line) end
  end
end
on_draw_under = wrap('under', design.on_draw_under)
on_draw_world = wrap('world', design.on_draw_world)
local t = 0
local plan = { ${plan.map(([at, what]) => `{ ${at}, '${what}' }`).join(", ")} }
local next = 1
function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
  while plan[next] and t >= plan[next][1] do
    local w = plan[next][2]
    if w == 'a' then
      -- I leave the arena and enter another, as the client calls the hooks.
      print('arena change')
      design.on_arena_leave()
      design.on_arena_enter('Next')
    else
      local mine = w == 'k'
      design.fire('kill', { killer = { pid = mine and 0 or 1 }, killed = { pid = mine and 1 or 0 } })
    end
    next = next + 1
  end
end
`;

const auraAnswers = (change) => ({ ...SHIP_AURA.start(BLANK_DESIGN), ...change });

const eventAnswers = (change) => {
  const a = EVENT_SOUNDS.start(BLANK_DESIGN);
  return { ...a, ...change, on: { ...a.on, ...(change.on || {}) }, sounds: { ...a.sounds, ...(change.sounds || {}) }, volume: { ...a.volume, ...(change.volume || {}) } };
};

const feedAnswers = (change) => {
  const a = KILL_FEED.start(BLANK_DESIGN);
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};

const scoreAnswers = (change) => {
  const a = TEAM_SCOREBOARD.start(BLANK_DESIGN);
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};

const bannerAnswers = (change) => {
  const a = STREAK_BANNER.start(BLANK_DESIGN);
  return { ...a, ...change, titles: { ...a.titles, ...(change.titles || {}) }, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};

const answers = (change) => {
  const a = HUD_TIMER.start(BLANK_DESIGN);
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};

const PACKS = {
  // Counts down 6 s once F9 starts it: F10 stops it at 3 s, F11 puts it back at 3.5 s, F9 starts
  // it again at 4 s. Red in the last 3 seconds, a blip each of them and the alarm at the end.
  keys: {
    answers: answers({
      seconds: 6, shape: "plain", style: "client", warnAt: 3,
      start: { kind: "key", key: "F9" }, stop: { kind: "key", key: "F10" }, reset: { kind: "key", key: "F11" },
      sounds: { tick: { kind: "tone", tone: "blip" }, end: { kind: "tone", tone: "alarm" } },
    }),
  },
  // The defaults: down from 2:00 as the pack starts, in a box, in the LCD digits (a grid font made
  // here, which oss-pack checks as an image), at the top left. The player made the panel twice as big.
  defaults: { answers: answers({}), grow: 2 },
  // Up from 0:00 to 0:04 as the pack starts, titled, red in its last 2 seconds, a ding to start.
  up: {
    answers: answers({ count: "up", seconds: 4, shape: "titled", title: "ROUND", warnAt: 2, style: "digits:pixel",
      anchor: "bottom", size: "m", sounds: { start: { kind: "tone", tone: "ding" } } }),
  },
  // The arena's timer: no counter and no rules, only the {scores.timer} token.
  arena: { answers: answers({ count: "arena", style: "client", anchor: "right" }) },
  // The game's clock: no counter and no rules, only the {game.clock} token. oss-pack runs no game
  // mode, so the pack's own Lua gives oss.game_clock(): 3.5 s left, counting down, for 2 s; then
  // 59.5 s played, counting up.
  game: {
    answers: answers({ count: "game", style: "client", anchor: "top" }),
    clock: `oss.game_clock = function()
  local t = design.now()
  if t < 2 then return { seconds = 3.5 - t, up = false, running = true } end
  return { seconds = 59.5 + (t - 2), up = true, running = true }
end
`,
  },
  // The game's clock on a client that can't read it: -:--.
  "game-none": { answers: answers({ count: "game", style: "client", anchor: "top" }), clock: "oss.game_clock = nil\n" },
  // The banner from a streak of 3, a rising tone with each and sparks at my ship; the end of a
  // streak shows STREAK OVER with a falling tone. Kills at 0.5, 1, 1.5 and 2 s; my death at 3 s;
  // a kill at 4 s (a streak of 1: no banner), then nothing past the banner's 2 s and its fade.
  "banner-streak": {
    recipe: STREAK_BANNER,
    answers: bannerAnswers({ ended: true, sounds: { kill: { kind: "tone", tone: "up" }, ended: { kind: "tone", tone: "down" } } }),
    plan: [[0.5, "k"], [1, "k"], [1.5, "k"], [2, "k"], [3, "d"], [4, "k"]],
  },
  // From a streak of 6 only, just the words: eight kills, the last three each GODLIKE with the streak's count.
  "banner-six": {
    recipe: STREAK_BANNER,
    answers: bannerAnswers({ from: 6, shape: "text", burst: "none", anchor: "bottom-right", seconds: 1 }),
    plan: [[0.3, "k"], [0.6, "k"], [0.9, "k"], [1.2, "k"], [1.5, "k"], [1.8, "k"], [2.4, "k"], [3, "k"]],
  },
  // The scoreboard's defaults (RED and BLUE side by side, in the LCD digits, under the energy bar)
  // with the arena's timer and a chime: goals for 0 at 0.5 s, for 1 at 2 s and for 0 at 3.5 s.
  "score-versus": {
    recipe: TEAM_SCOREBOARD,
    answers: scoreAnswers({ timer: true, sounds: { goal: { kind: "tone", tone: "chime" } } }),
    scores: [[0.5, 0], [2, 1], [3.5, 0]],
  },
  // A list in the client's font, just the text, numbers in one colour, no flash or word: one goal.
  "score-list": {
    recipe: TEAM_SCOREBOARD,
    answers: scoreAnswers({ layout: "list", style: "client", shape: "plain", teamNumbers: false, flash: false, goalText: "", anchor: "top-left" }),
    scores: [[0.5, 1]],
  },
  // Every kill, 3 lines at most, newest on top, under the energy number, and a rising tone for
  // mine: a kill between two others (0.5 s), mine (1 s), my death (1.5 s), and another's kill of
  // the same rival (2 s), which pushes the first line out. Each line stays 1.5 s and fades over 0.5.
  "feed-all": {
    recipe: KILL_FEED,
    answers: feedAnswers({ lines: 3, life: 1.5, sounds: { kill: { kind: "tone", tone: "up" } } }),
    kills: [[0.5, "Rival/1/1", "Bystander/2/1"], [1, "Me/0/0", "Rival/1/1"], [1.5, "Rival/1/1", "Me/0/0"], [2, "Bystander/2/1", "Rival/1/1"]],
  },
  // Only kills I'm in, with the bounty, newest at the bottom, at the bottom left, "shot {me.name}" (drawn as typed) between
  // the names, no sound: the others' kill (0.5 s) shows nothing.
  "feed-mine": {
    recipe: KILL_FEED,
    answers: feedAnswers({ kills: "mine", word: "shot {me.name}", bounty: true, newest: "bottom", anchor: "bottom-left", lines: 2, life: 5 }),
    kills: [[0.5, "Rival/1/1", "Bystander/2/1"], [1, "Me/0/0", "Rival/1/1", 20], [1.5, "Rival/1/1", "Me/0/0", 35]],
  },
  // The words are the escape itself, "{vars.brace}": it draws as typed too.
  "feed-brace": {
    recipe: KILL_FEED,
    answers: feedAnswers({ kills: "mine", word: "{vars.brace}" }),
    kills: [[0.5, "Me/0/0", "Rival/1/1"]],
  },
  // Seven moments, each with its tone (the streak at 3, the arena message "Round over", the key F8),
  // my death's at 50%, and no goal: entering the arena (the start), three kills of mine (the third
  // my streak), my death, another's kill, a goal (no sound), an arena message with the text and one
  // without. Then twelve others' kills at once (only 8 sounds start in a second), a kill of mine
  // within that second (skipped), and one after it.
  events: {
    recipe: EVENT_SOUNDS,
    answers: eventAnswers({
      on: { streak: true, otherkill: true, enter: true, message: true, key: true },
      streak: 3, text: "Round over", key: "F8", volume: { mydeath: 50 },
    }),
    events: [[0.5, "k"], [1, "k"], [1.5, "k"], [2, "d"], [2.5, "o"], [3, "g"], [3.5, "c:Round over!"], [4, "c:Round two"],
      ...Array(12).fill([6, "o"]), [6.5, "k"], [7.5, "k"]],
  },
  // An aura always shown: orange sparks over my ship, pulsing strongly and spinning fast.
  "aura-always": {
    recipe: SHIP_AURA,
    answers: auraAnswers({ shape: "sparks", color: "#ff8800", size: 96, opacity: 50, under: false, pulse: "strong", spin: "fast" }),
    aura: [],
  },
  // The first answers shown for 1.5 s after each kill.
  "aura-kill": {
    recipe: SHIP_AURA,
    answers: auraAnswers({ when: "kill", seconds: 1.5 }),
    // A second kill inside the 1.5 s (at 1.5 s) starts its time again; the one at 4 s is cut short
    // by my death at 4.5 s, and the one at 6 s by an arena change at 6.5 s.
    aura: [[0.5, "k"], [1.5, "k"], [4, "k"], [4.5, "d"], [6, "k"], [6.5, "a"]],
  },
  // From a streak of 3 until I die: kills at 0.5, 1 and 1.5 s, my death at 2.5 s, two kills after.
  "aura-streak": {
    recipe: SHIP_AURA,
    answers: auraAnswers({ when: "streak", streak: 3, pulse: "none" }),
    aura: [[0.5, "k"], [1, "k"], [1.5, "k"], [2.5, "d"], [3, "k"], [3.5, "k"]],
  },
  // From a streak of 2: shown on the second kill (1 s), hidden by an arena change at 2 s with no
  // death; the new arena's streak starts again, so the kill at 3 s shows nothing and 3.5 s shows it.
  "aura-arena": {
    recipe: SHIP_AURA,
    answers: auraAnswers({ when: "streak", streak: 2, pulse: "none" }),
    aura: [[0.5, "k"], [1, "k"], [2, "a"], [3, "k"], [3.5, "k"]],
  },
  // Multi Kill up to QUAD KILL, kills within 1 s, the banner 1 s, a rising note with each and
  // sparks from 3. Kills at 0.5 to 2.5 s (DOUBLE, TRIPLE, QUAD, then QUAD with 5 IN A ROW); after a
  // gap, a kill at 5 s (1: none) and 5.5 s (DOUBLE); my death at 5.8 s, then a kill at 6.2 s that
  // counts 1 again (no TRIPLE).
  "multi-kill": {
    recipe: MULTI_KILL,
    answers: { ...MULTI_KILL.start(BLANK_DESIGN), top: 4, within: 1, seconds: 1, burstFrom: 3 },
    plan: [[0.5, "k"], [1, "k"], [1.5, "k"], [2, "k"], [2.5, "k"], [5, "k"], [5.5, "k"], [5.8, "d"], [6.2, "k"]],
  },
  // Up to TRIPLE, within 3 s, the banner 3 s: DOUBLE at 1 s, an arena change at 1.5 s hides it, and
  // the count starts again there: the kill at 2.5 s is the first (no banner), 3 s the second (DOUBLE).
  "multi-arena": {
    recipe: MULTI_KILL,
    answers: { ...MULTI_KILL.start(BLANK_DESIGN), top: 3, within: 3, seconds: 3, burst: "none", sounds: { kill: { kind: "none" } } },
    plan: [[0.5, "k"], [1, "k"], [1.5, "a"], [2.5, "k"], [3, "k"]],
  },
  // A plain timer with the Player settings recipe on it: an on/off that hides it and a colour for
  // its words, in the manifest's look as the Look tab writes it. oss-pack's oss.look gives the
  // manifest's defaults; `look` has the pack's Lua give other values instead, as a player's would.
  settings: { answers: answers({ shape: "plain", style: "client" }), settings: { picks: { timer: { hide: true, colour: true } } } },
  "settings-colour": { answers: answers({ shape: "plain", style: "client" }), settings: { picks: { timer: { hide: true, colour: true } } }, look: { timer_colour: "'#40C0FF'" } },
  "settings-hidden": { answers: answers({ shape: "plain", style: "client" }), settings: { picks: { timer: { hide: true, colour: true } } }, look: { show_timer: "false" } },
};

await mkdir(out, { recursive: true });
const summary = {};
for (const [name, p] of Object.entries(PACKS)) {
  const recipe = p.recipe ?? HUD_TIMER;
  const problems = recipe.problems(p.answers);
  if (Object.keys(problems).length) { console.error(name, JSON.stringify(problems)); process.exit(1); }
  const parts = await recipe.build(p.answers, BLANK_DESIGN);
  const packId = meta(name).pack_id;
  let design = withPack(applyRecipe(BLANK_DESIGN, parts), packId);
  // The Player settings recipe after it, on the design it made: its bindings, and its look rows.
  let setting = null;
  if (p.settings) {
    const a = { ...PLAYER_SETTINGS.start(), ...p.settings };
    const wrong = PLAYER_SETTINGS.problems(a, { design, look: [] });
    if (Object.keys(wrong).length) { console.error(name, JSON.stringify(wrong)); process.exit(1); }
    const made = await PLAYER_SETTINGS.build(a, design, { look: [] });
    design = applyRecipe(design, made);
    setting = made.settings;
  }
  const lookLua = p.look ? `local real = oss.look
oss.look = function()
  local t = real and real() or {}
${Object.entries(p.look).map(([k, v]) => `  t.${k} = ${v}`).join("\n")}
  return t
end
` : "";
  const stub = p.aura ? auraStub(p.aura) : p.events ? eventStub(p.events) : p.kills ? feedStub(packId, p.kills) : p.scores ? scoreStub(packId, p.scores)
    : p.plan ? bannerStub(packId, p.plan) : panelStub(packId, p.grow ?? 1);
  const main = `${lookLua}${MAIN_LUA_STUB}\n${stub}${p.clock ?? ""}`;
  const files = designerFiles(design, runtime, main);
  files.push({ path: "scripts/main.lua", data: enc.encode(main) });
  files.push(...parts.files);
  const r = await buildPack({ meta: meta(name), files });
  if (!r.ok) { console.error(name, JSON.stringify(r.problems)); process.exit(1); }
  // The look's tables, written as the creator's Look tab writes them.
  const zip = setting ? await packBytes(await openPack(r.zip), { set: { setting } }) : r.zip;
  await writeFile(join(out, `${name}.zip`), zip);
  summary[name] = files.length;
}
console.log(JSON.stringify(summary));
