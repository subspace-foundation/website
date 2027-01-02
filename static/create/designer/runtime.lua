-- Foundation pack designer runtime 1.12.0. MIT licence (see the Foundation website's LICENSE).
--
-- Draws a design made in the Foundation pack creator: the plain table in
-- scripts/designer/design.lua. A pack's own scripts/main.lua connects it:
--
--   local design = require('designer.runtime').load('designer.design')
--   design.install()
--
-- Then, from your own Lua:
--   design.on(moment, fn)        run fn(ev) when a moment happens ('kill.mine', 'streak', ...)
--   design.fire(moment, ev)      make a moment happen, as if the game had
--   design.show(id, vars)        show an element (vars fill {vars.name} in its text)
--   design.hide(id)              hide it (it fades out if it has a fade)
--   design.set(id, field, value) change a field: 'text', 'asset', 'x', 'y', or 'opts.color'...
--   design.counter(id)           a counter's value
--   design.chain(moment, secs)   how many of a moment in a row, each within secs of the last
--   design.now()                 the design's clock: seconds of ticks since it loaded
--   design.fill(text, vars, n)   text with its {tokens} filled in, as an element's (n: a streak)
--   design.test(cond, ev)        whether a rule's or a state's test passes
--   design.streak()              my kills in a row now
--   design.value(v, kind)        a design value as drawn: one from the look resolved (kind:
--                                'color', 'number', 'anchor', 'string' or nil), else v itself
--   design.on_draw_hud(ui) ...   the design's own hooks, to call from yours if you define one
--
-- On top of a pack that has its own hooks, install({ beside = true }) at the end of main.lua
-- keeps them and runs the design's hooks after each.
--
-- The runtime keeps to the client's caps by itself: it skips a burst or a sound that would pass
-- 8 a second and music changes past 2 a second, and stops drawing short of 1000 calls and 256
-- keyed shapes a hook, so a design never stops the pack with a limit error.
--
-- 1.1.1: a burst at an element that isn't drawn yet (one the same rule just showed) waits for
-- the element's first draw, up to a second and 8 bursts, instead of being skipped.
--
-- 1.2.0: counters take `add` and `set` actions (a `set` names a counter where an element's
-- `set` names a target; neither starts nor stops the counter) and a `running`
-- test; a rule's moment can carry `within = S`, which counts that moment in a row, each within S
-- seconds of the last, for `chain_is` / `chain_at_least` tests and the {chain} and {chain.title}
-- tokens (titles from the design's `chain_titles`, like `streak_titles`).
--
-- 1.2.1: my death ends my kill chains: the next `kill.mine` counts 1 again, however soon. A
-- gap of exactly S seconds continues a chain (`<= S`). A shown element's vars are filled from
-- the event and its chain, never from the show's other vars (as in 1.1.1, so `{vars.x}`
-- inside a show var is empty, and no var depends on the order the others were filled in).

-- 1.3.0: a one_at_a_time group shows its children on demand, fading out the previous one.
--
-- 1.4.0: a burst's `at` and a sound's `place` can be 'flag': the flag the client draws (on screen
-- or on the radar) nearest my ship, from oss.flags(). With no flag drawn, nothing is placed.
--
-- 1.5.0: a text element can have `outline = { color, width }` (8 copies of the text round it,
-- width 1 to 3), `shadow = { color, dx, dy }` (one copy, offset -16 to 16) and
-- `shake = { amp, rate }` (the text and its copies jump about by up to amp units, rate times a
-- second). They are ordinary text calls, drawn beneath the text, and only where the caps leave
-- room for every element after them: past that the text is drawn alone, and nothing else is lost.
-- Colours are hex; a value out of range is held to its range. A key longer than the client's 64
-- bytes (a long id) keeps its first 55 and ends in a hash of the whole.
--
-- 1.5.1: a long key is cut on a character, never inside one.
--
-- 1.6.0: design.now, design.fill, design.test and design.streak, read-only, so Lua beside the
-- design (a layer the pack creator turned into Lua) fills tokens and tests as the design does.
--
-- 1.7.0: a value can come from the pack's look (pack-format's [[setting]] and [[variant]]), read
-- with oss.look() at load and again on on_look. A bound value is a table with the default beside
-- it, drawn on a client without oss.look and whenever the look's value isn't of the right kind:
--   { look = 'team_colors', default = '#F5D04A' }   a field: text and title (a text setting, its
--                                                     {team}, {player} and {score} filled), opts.color
--                                                     and opts.tint (color), opts.alpha and opts.scale
--                                                     (number or scale), anchor (an anchor, its dx
--                                                     and dy added to x and y)
--   { look = 'team_colors', team = 1, default = {...} }  a per_team setting's value for that team;
--                                                     without team, my own team's (my freq)
--   shown_if = { look = 'banners', equals = true, default = false }  drawn only while equal
--   { set = 'banner', file = 'flag.png', default = '...' }  an element's asset or a sound's, the
--                                                     file in the chosen variant (oss.variant_path)
--
-- 1.8.0: a group at the top of the HUD with `panel = { w, h, frame, name }` is one of the pack's
-- HUD panels (oss.hud_panel), which the player can move, resize, hide and reset like the game's own
-- HUD parts. Its name is `name` (1 to 32 of a-z, 0-9 and _), or else the group's id with each - as
-- _; its size w x h (8 to 1000), which the player can make up to 4 times bigger (at most 1000); its
-- default place the group's anchor with its x and y as designed; and `frame = 'box'` has the client
-- draw its box behind it. The group is drawn where the player put the panel (its anchor's point of
-- the panel's rect), grown by as much as the panel was, and not at all while the player hides it.
-- A rule or design.set that moves the group moves it within the panel. Reading the panel needs the pack's id, which the pack creator
-- writes as the design's `pack`. On a client without panels, or when the panel can't be read, the
-- group is drawn at its anchor as before; a panel made but not readable (the pack's id changed
-- since design.lua was written) is released. The panel is placed at load and again on on_look.
--
-- 1.9.0: a shown element can name the kill that showed it: {event.killer.name}, {event.killer.freq},
-- {event.killer.ship}, the same of {event.killed...}, {event.bounty} and {event.flags}. They are
-- read when the element is shown (in its text and its show's vars) and stay as they were then.
-- Only a kill's moments (kill, kill.mine, streak, death) have them: shown by any other, they're empty. Tokens fill in
-- one pass, so braces in a player's name are drawn as typed. And a `feed` element keeps the last
-- few lines a rule showed, each from its own kill:
--   { kind = 'feed', feed = { max = 5, newest = 'top', gap = 18, life = 4, fade = 0.5,
--       line = { { text = '{event.killer.name}', color = 'killer' }, { text = ' killed ' },
--                { text = '{event.killed.name}', color = 'killed' } },
--       mine = '#60e070', enemy = '#ff6060' }, opts = { color = '#ffffff', scale = 1 } }
-- A show of it adds a line, its parts filled then; a hide fades them all out. A part's colour is
-- fixed when its line comes for a team's; 'feed' follows the feed's colour as it is drawn. `max` is 1 to 6
-- lines, newest on top or at the bottom of the feed's box (max lines of `gap` units), the oldest
-- going when a line comes past it. A line has 1 to 3 parts side by side, aligned as a text is;
-- a part's colour is a hex colour, 'feed' (the feed's own, opts.color) or the team of 'killer' or
-- 'killed': `mine` for my own frequency, `enemy` for another. Each line stays `life` seconds,
-- then fades over `fade`; a new line fades in (opts.from, { alpha = 0 } by default), and lines move
-- to their new places over opts.ease (0.15 s by default). The
-- feed's outline and shadow are drawn for every line or, where the caps leave no room for all,
-- for none. A feed draws on the HUD only, and isn't one of a one-at-a-time group's turns.
--
-- 1.10.0: a rule's test (and a state's) can name a look setting, as an element's shown_if does:
--   cond = { look = { look = 'mode', equals = 'hill', default = 'deathmatch' } }
-- passes only while the setting's value, or on a client without oss.look its default, equals
-- `equals`; one that names no setting, or no value, never passes. And a burst at a feed that a rule fires before the feed's first draw waits for it, as
-- at any other element (1.9.0 lost it).
--
-- 1.11.0: name effects (spec page name-effects): the design's `name_effects` are recipes keyed by
-- effect id 1 to 255, and the zone says who wears which in DATA on this pack (ALL and SET; the
-- runtime sends HELLO when it starts in an arena, and on entering one):
--   name_effects = { { id = 1, glow = { color = '#ff6a20', alpha = 0.4, pulse = 1.2 },
--       emitters = { { from = 'above', rate = 8, life = { 0.6, 1 }, speed = { 10, 30 },
--         angle = { -110, -70 }, scale = { 1, 0 }, alpha = { 1, 0 }, color = '#ffb040',
--         blend = 'add', drag = 0, gravity = -20, image = 'assets/name-effects/dot.png' } } } }
-- Drawn round the name labels the client draws (visible_players() `label`) and only on the under
-- layer, beneath ships and names: the full effect on the 8 labels nearest my ship, the glow alone
-- on the next 16, nothing on the rest; at most 24 live particles a name; an effect fades out over
-- half a second when its label goes. An emitter starts `rate` particles a second `from` a side of
-- the label ('above', 'below', 'sides', 'around' or 'inside'), `angle` in degrees (0 right, 90
-- down), the rest as oss.burst takes them; values out of range are held to it. Name effects take at
-- most 6 of the client's 8 bursts a second, so the design's own rules keep 2. A glow is its image
-- (or a filled box) behind the label, following the ship; a recipe without one glows faintly in its
-- first emitter's colour where only a glow is drawn. design.name_effect(pid) is the effect a player
-- wears, or nil. A design with no name effects neither sends nor reads DATA.
--
-- 1.11.1: entering an arena ends my kill chains, as it resets my streak: the first `kill.mine`
-- there counts 1 however soon it comes after my last kill in the arena I left. Other chains,
-- such as my deaths in a row, go on across the change.
--
-- 1.12.0: a text can show the game mode's clock, which the client reads from the zone's game HUD
-- messages (oss.game_clock, lua-client-api 0.24.0): {game.clock:clock} draws it as m:ss, and
-- {game.clock} (or {game.clock:int}) as whole seconds. A clock counting down is drawn rounded up,
-- so 0:01 shows until it is out; one counting up, rounded down. With no clock (a client without
-- oss.game_clock, no game mode running one, or none heard from for a while) {game.clock:clock}
-- draws -:-- and {game.clock} nothing.

local M = { version = '1.12.0' }

local ANCHORS = {
  ['top-left'] = { 0, 0 }, top = { 0.5, 0 }, ['top-right'] = { 1, 0 },
  left = { 0, 0.5 }, center = { 0.5, 0.5 }, right = { 1, 0.5 },
  ['bottom-left'] = { 0, 1 }, bottom = { 0.5, 1 }, ['bottom-right'] = { 1, 1 },
}
local ALIGN = { [0] = 'left', [0.5] = 'center', [1] = 'right' }
-- A look anchor's codes (pack-format's anchor setting) as the design's anchors.
local ANCHOR_CODES = {
  tl = 'top-left', tc = 'top', tr = 'top-right', ml = 'left', mc = 'center', mr = 'right',
  bl = 'bottom-left', bc = 'bottom', br = 'bottom-right',
}
-- What a bound field takes from the look: its value is used only if it is of this kind.
local LOOK_KINDS = { text = 'string', title = 'string', anchor = 'anchor' }
local LOOK_OPTS = { color = 'color', tint = 'color', alpha = 'number', scale = 'number' }
local STREAK_TITLES = { [2] = 'DOUBLE KILL', [3] = 'TRIPLE KILL', [4] = 'RAMPAGE', [5] = 'UNSTOPPABLE' }
local MAX_CALLS = 990
local MAX_KEYED = 250
local MAX_FEED_LINES, MAX_FEED_PARTS = 6, 3
local EVENT_PLAYER = { name = true, freq = true, ship = true }
local OUTLINE_DIRS = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 }, { -1, -1 }, { 1, -1 }, { -1, 1 }, { 1, 1 } }

local function copy(t)
  local out = {}
  if t then for k, v in pairs(t) do out[k] = v end end
  return out
end

local function num(v)
  if type(v) ~= 'number' then return tostring(v) end
  if v == math.floor(v) then return string.format('%d', v) end
  return string.format('%.1f', v)
end

local function clock(v)
  v = math.max(0, math.floor((v or 0) + 0.5))
  return string.format('%d:%02d', math.floor(v / 60), math.fmod(v, 60))
end

function M.load(name)
  local spec = require(name)
  local D = {}

  local elements, byId, children = {}, {}, {}
  for _, e in ipairs(spec.elements or {}) do
    byId[e.id] = e
    if e.parent then
      children[e.parent] = children[e.parent] or {}
      table.insert(children[e.parent], e)
    else
      table.insert(elements, e)
    end
  end
  local counterSpec = {}
  for _, c in ipairs(spec.counters or {}) do counterSpec[c.id] = c end
  local rulesFor = {}
  local everyRules = {}
  local withinFor = {}  -- moment -> { secs, ... }: the chains to count when it happens
  for _, r in ipairs(spec.rules or {}) do
    rulesFor[r.when] = rulesFor[r.when] or {}
    table.insert(rulesFor[r.when], r)
    if type(r.within) == 'number' and r.within > 0 then
      local w = withinFor[r.when] or {}
      withinFor[r.when] = w
      local seen = false
      for _, v in ipairs(w) do if v == r.within then seen = true end end
      if not seen then table.insert(w, r.within) end
    end
    local secs = type(r.when) == 'string' and tonumber(string.match(r.when, '^every%.([%d%.]+)$'))
    if secs and secs > 0 then table.insert(everyRules, { rule = r, every = secs, acc = 0 }) end
  end
  local titles = copy(STREAK_TITLES)
  for k, v in pairs(spec.streak_titles or {}) do titles[tonumber(k) or k] = v end
  local chainTitles = {}
  for k, v in pairs(spec.chain_titles or {}) do
    if tonumber(k) then chainTitles[tonumber(k)] = v end
  end
  -- A chain's title: its own, or the highest one below it (so 12 in a row keeps 10's title).
  local function chainTitle(n)
    n = tonumber(n) or 0
    local best, bestK = '', 0
    for k, v in pairs(chainTitles) do
      if k <= n and k > bestK then best, bestK = v, k end
    end
    return best
  end

  -- State
  local now = 0
  local stats = { kills = 0, deaths = 0, streak = 0 }
  local shown = {}      -- id -> { born, vars, gen, hiding }
  local gens = {}       -- id -> generation, so a replaced element comes in again
  local over = {}       -- id -> overrides from design.set
  local counters = {}   -- id -> { value, running, acc }
  local boxes = {}      -- id -> { x, y } centre last drawn on the HUD, for bursts at an element
  local waiting = {}    -- id -> { { spec, at }, ... } bursts at an element not drawn yet (8 at most, 1 s old at most)
  local feeds = {}      -- feed id -> { n, lines = { { born, hiding, n, parts = { { text, color }, ... } }, ... } }, oldest first
  local handlers = {}   -- moment -> { fn, ... } from design.on
  local chains = {}     -- 'moment|secs' -> { last, n }: that moment in a row, each within secs
  local lastChain = 0   -- the chain the last chain rule saw, for {chain} outside a shown element
  -- My death or entering an arena ends my kill chains, like my streak: the next kill of mine counts 1.
  local function endKillChains()
    for k in pairs(chains) do
      if string.sub(k, 1, 10) == 'kill.mine|' then chains[k] = nil end
    end
  end
  local fire           -- fire(moment, ev), below; counters fire their end through it
  local nfxStep        -- the name effects' step (1.11.0), below; nil without name effects
  local rate = { burst = {}, sound = {}, music = {} }

  -- At most `cap` starts in any one second (a sliding window, as the client counts).
  local function allow(kind, cap)
    local r = rate[kind]
    while r[1] and now - r[1] >= 1 do table.remove(r, 1) end
    if #r >= cap then return false end
    table.insert(r, now)
    return true
  end

  local function meNow() return oss.me() end

  -- The look (1.7.0) ---------------------------------------------------------------------

  local look = {}  -- oss.look(), read at load and on on_look
  local function readLook()
    look = {}
    if oss.look then
      local ok, t = pcall(oss.look)
      if ok and type(t) == 'table' then look = t end
    end
  end
  readLook()

  local function isColor(v)
    return type(v) == 'string' and (string.match(v, '^#%x%x%x%x%x%x$') or string.match(v, '^#%x%x%x%x%x%x%x%x$')) ~= nil
  end
  local function ofKind(v, kind)
    if kind == 'color' then return isColor(v) end
    if kind == 'number' then return type(v) == 'number' and v == v end
    if kind == 'anchor' then return type(v) == 'table' and ANCHOR_CODES[v.anchor] ~= nil end
    if kind then return type(v) == kind end
    return v ~= nil
  end
  -- A per_team value's entry for the binding's team, or my own (the last for a team past it).
  local function forTeam(v, b)
    if type(v) ~= 'table' or v[1] == nil then return v end
    local t = b.team
    if type(t) ~= 'number' then
      local me = meNow()
      t = me and me.freq or 0
    end
    t = math.max(0, math.floor(t))
    return v[math.min(t + 1, #v)]
  end
  local function isBinding(v)
    return type(v) == 'table' and (type(v.look) == 'string' or (type(v.set) == 'string' and type(v.file) == 'string'))
  end
  -- A value as drawn: a binding resolved from the look, else its default; anything else as it is.
  local function bound(v, kind)
    if not isBinding(v) then return v end
    if v.set then
      if oss.variant_path then
        local ok, p = pcall(oss.variant_path, v.set, v.file)
        if ok and type(p) == 'string' then return p end
      end
      return v.default
    end
    local val = forTeam(look[v.look], v)
    if ofKind(val, kind) then return val end
    return forTeam(v.default, v)
  end
  -- Whether a shown_if lets an element draw: the look's value, else the default, equals it.
  local function lookShows(c)
    if type(c) ~= 'table' or type(c.look) ~= 'string' then return true end
    local val = forTeam(look[c.look], c)
    if val == nil or type(val) ~= type(c.equals) then val = forTeam(c.default, c) end
    return val == c.equals
  end

  for id, c in pairs(counterSpec) do
    local v = c.from or 0
    if c.remember then
      local saved = oss.load('designer.counter.' .. id)
      if type(saved) == 'number' then v = saved end
    end
    counters[id] = { value = v, running = false, acc = 0 }
  end

  -- Tokens -------------------------------------------------------------------------------

  -- The game mode's clock in whole seconds, rounded the way it counts (1.12.0), or nil.
  local function gameClock()
    local g = oss.game_clock and oss.game_clock()
    local s = type(g) == 'table' and g.seconds
    -- Not a number, or not a finite one: no clock. A huge one is held where %d can still print it.
    if type(s) ~= 'number' or s ~= s or s == math.huge or s == -math.huge then return nil end
    s = math.min(math.max(0, s), 2147483647)
    if g.up then return math.floor(s) end
    return math.ceil(s)
  end

  local function lookup(path, vars, streak)
    local head, rest = string.match(path, '^([%a_]+)%.?(.*)$')
    if head == 'me' then
      if stats[rest] ~= nil then return stats[rest] end
      local me = meNow()
      return me and me[rest]
    elseif head == 'counter' then
      local c = counters[rest]
      return c and c.value
    elseif head == 'vars' then
      return vars and vars[rest]
    elseif head == 'chain' then
      local n = (vars and vars._chain) or lastChain
      if rest == 'title' then return chainTitle(n) end
      if rest == '' then return n end
    elseif head == 'streak' and rest == 'title' then
      local n = streak or stats.streak
      return titles[n] or (n >= 6 and (titles[6] or 'GODLIKE')) or ''
    elseif head == 'arena' then
      return oss.arena_name and oss.arena_name() or ''
    elseif head == 'game' then
      if rest == 'clock' then return gameClock() end
    elseif head == 'event' then
      -- The kill that showed the element, as it was then (1.9.0).
      local ev = vars and vars._event
      if not ev then return nil end
      if rest == 'bounty' or rest == 'flags' then return ev[rest] end
      local who, what = string.match(rest, '^(%a+)%.(%a+)$')
      if (who == 'killer' or who == 'killed') and EVENT_PLAYER[what] then
        local p = ev[who]
        return p and p[what]
      end
    elseif head == 'scores' then
      local s = oss.scores and oss.scores()
      if not s then return nil end
      if rest == 'timer' then return s.timer end
      local freq = tonumber(string.match(rest, '^teams%.(%-?%d+)$'))
      if freq and s.teams then return s.teams[freq] end
    end
    return nil
  end

  -- A look text's own tokens (pack-format's text setting): {team}, {player} and {score}, from the
  -- shown element's vars when it has them, else mine. nil for any other name.
  local function lookToken(t, vars)
    local me = meNow()
    local v
    if t == 'team' then v = vars and vars.team; if v == nil then v = me and me.freq end
    elseif t == 'player' then v = vars and vars.player; if v == nil then v = me and me.name end
    elseif t == 'score' then
      v = vars and vars.score
      if v == nil then
        local s = oss.scores and oss.scores()
        local freq = me and me.freq
        v = s and s.teams and freq and s.teams[freq]
      end
    else return nil end
    if v == nil then return '' end
    return num(v)
  end

  -- `fromLook`: the text came from the look, so its own tokens are filled in the same pass (a player
  -- named '{me.kills}' is drawn as written, never filled again).
  local function fill(text, vars, streak, fromLook)
    if type(text) ~= 'string' or not string.find(text, '{', 1, true) then return text end
    return (string.gsub(text, '{([%w_%.%-]+):?([%a]*)}', function(path, fmt)
      if fromLook and fmt == '' then
        local t = lookToken(path, vars)
        if t ~= nil then return t end
      end
      local v = lookup(path, vars, streak)
      if v == nil then
        -- No game clock: a clock's place held (1.12.0).
        if path == 'game.clock' and fmt == 'clock' then return '-:--' end
        return ''
      end
      if fmt == 'clock' then return clock(tonumber(v)) end
      if fmt == 'int' and tonumber(v) then return string.format('%d', math.floor(tonumber(v) + 0.5)) end
      return num(v)
    end))
  end

  -- A panel title from the look: its own tokens only (a title fills no others), in one pass.
  local function lookTokens(text, vars)
    if type(text) ~= 'string' or not string.find(text, '{', 1, true) then return text end
    return (string.gsub(text, '{(%a+)}', function(t) return lookToken(t, vars) end))
  end

  -- Conditions and actions ---------------------------------------------------------------

  local function passes(cond, ev)
    if not cond then return true end
    -- On a death, the streak that just ended.
    local streak = (ev and ev.ended_streak) or stats.streak
    if cond.streak_at_least and streak < cond.streak_at_least then return false end
    if cond.streak_is and streak ~= cond.streak_is then return false end
    if cond.contains then
      local text = ev and ev.text
      if type(text) ~= 'string' or not string.find(string.lower(text), string.lower(cond.contains), 1, true) then return false end
    end
    if cond.mine ~= nil and (ev and ev.mine) ~= cond.mine then return false end
    if cond.look ~= nil then
      local t = cond.look
      if type(t) ~= 'table' or type(t.look) ~= 'string' or t.look == '' or t.equals == nil or not lookShows(t) then return false end
    end
    if cond.chain_is or cond.chain_at_least then
      local n = ev and ev.chain
      if not n then return false end
      if cond.chain_is and n ~= cond.chain_is then return false end
      if cond.chain_at_least and n < cond.chain_at_least then return false end
    end
    if cond.counter then
      local c = counters[cond.counter]
      if not c then return false end
      if cond.running ~= nil and c.running ~= cond.running then return false end
      if cond.below and not (c.value < cond.below) then return false end
      if cond.above and not (c.value > cond.above) then return false end
    end
    return true
  end

  local function hide(id)
    waiting[id] = nil
    local s = shown[id]
    if s and not s.hiding then s.hiding = now end
    local f = feeds[id]
    if f then for _, l in ipairs(f.lines) do l.hiding = l.hiding or now end end
  end

  local function exclusiveParent(e)
    local p = byId[e.parent]
    if p and p.kind == 'group' and p.one_at_a_time then return p end
  end

  -- The kill an event is, as plain values: who killed whom (name, frequency, ship), the bounty and
  -- the flags. nil for an event that isn't a kill.
  local function eventOf(ev)
    if type(ev) ~= 'table' or (type(ev.killer) ~= 'table' and type(ev.killed) ~= 'table') then return nil end
    local function player(p)
      if type(p) ~= 'table' then return nil end
      return { name = type(p.name) == 'string' and p.name or nil, freq = tonumber(p.freq), ship = tonumber(p.ship) }
    end
    return { killer = player(ev.killer), killed = player(ev.killed), bounty = tonumber(ev.bounty), flags = tonumber(ev.flags) }
  end

  local function hexOr(v, dflt)
    if type(v) == 'string' and (string.match(v, '^#%x%x%x%x%x%x$') or string.match(v, '^#%x%x%x%x%x%x%x%x$')) then return v end
    return dflt
  end
  -- A feed's settings, held to their ranges.
  local function feedOf(e)
    local f = type(e.feed) == 'table' and e.feed or {}
    local function within(v, lo, hi, dflt)
      if type(v) ~= 'number' or v ~= v then return dflt end
      return math.max(lo, math.min(hi, v))
    end
    local parts = {}
    for _, p in ipairs(type(f.line) == 'table' and f.line or {}) do
      if #parts >= MAX_FEED_PARTS then break end
      if type(p) == 'table' then parts[#parts + 1] = p end
    end
    return {
      max = math.floor(within(f.max, 1, MAX_FEED_LINES, 5)), newest = f.newest == 'bottom' and 'bottom' or 'top',
      gap = within(f.gap, 8, 64, 18), life = within(f.life, 0.5, 60, 4), fade = within(f.fade, 0, 2, 0.5),
      parts = parts, mine = hexOr(f.mine, '#60e070'), enemy = hexOr(f.enemy, '#ff6060'),
    }
  end

  -- A line for a feed, from its parts filled with the show's vars and the kill (once: what's
  -- drawn later is plain text), each in its colour: a team's, or a hex colour, as it was then;
  -- nil for the feed's own colour (opts.color, set or from the look), read when it's drawn.
  local function addLine(e, filled, event)
    local fs = feedOf(e)
    local me = meNow()
    local myFreq = me and me.freq
    local parts = {}
    for _, p in ipairs(fs.parts) do
      local color = p.color
      if color == 'killer' or color == 'killed' then
        local who = event and event[color]
        if who and who.freq ~= nil and myFreq ~= nil then color = who.freq == myFreq and fs.mine or fs.enemy
        else color = nil end
      else
        color = hexOr(color, nil)
      end
      local text = tostring(fill(type(p.text) == 'string' and p.text or '', filled, stats.streak))
      if text ~= '' then parts[#parts + 1] = { text = text, color = color } end
    end
    if #parts == 0 then return end
    local f = feeds[e.id] or { n = 0, lines = {} }
    feeds[e.id] = f
    f.n = f.n + 1
    table.insert(f.lines, { born = now, n = f.n, parts = parts })
    while #f.lines > fs.max do table.remove(f.lines, 1) end
  end

  local function show(id, vars, mode, chain, ev)
    if not byId[id] then return end
    local event = eventOf(ev)
    if byId[id].kind == 'feed' then
      local from = { _chain = chain, _event = event }
      local filled = { _chain = chain, _event = event }
      for k, v in pairs(vars or {}) do filled[k] = fill(v, from) end
      addLine(byId[id], filled, event)
      return
    end
    local s = shown[id]
    if s and not s.hiding and mode == 'keep' then return end
    local parent = exclusiveParent(byId[id])
    if parent then
      for _, child in ipairs(children[parent.id]) do
        -- A feed isn't one of the turns: its lines stay.
        if child.id ~= id and child.kind ~= 'feed' then hide(child.id) end
      end
    end
    gens[id] = (gens[id] or 0) + 1
    -- Each var is filled from the event alone (its chain): never from the show's other vars,
    -- whose order pairs() doesn't fix.
    local from = { _chain = chain, _event = event }
    local filled = { _chain = chain, _event = event }
    for k, v in pairs(vars or {}) do filled[k] = fill(v, from) end
    shown[id] = { born = now, vars = filled, gen = gens[id], streak = stats.streak }
  end

  local function placeOf(where, ev)
    if where == 'me' then
      local me = meNow()
      if me then return 'world', me.x, me.y end
    elseif where == 'killed' or where == 'killer' then
      local p = ev and ev[where]
      if p and oss.visible_players then
        for _, v in ipairs(oss.visible_players()) do
          if v.pid == p.pid and v.on_screen ~= false then return 'world', v.x, v.y end
        end
      end
    elseif where == 'flag' then
      -- The flag the client draws nearest my ship (the first one listed when I have no place).
      local flags = oss.flags and oss.flags()
      if type(flags) ~= 'table' then return nil end
      local me = meNow()
      local best, bestD
      for _, f in ipairs(flags) do
        if type(f.x) == 'number' and type(f.y) == 'number' then
          local d = (me and me.x and me.y) and ((f.x - me.x) ^ 2 + (f.y - me.y) ^ 2) or 0
          if not bestD or d < bestD then best, bestD = f, d end
        end
      end
      if best then return 'world', best.x, best.y end
    elseif type(where) == 'string' and string.sub(where, 1, 8) == 'element:' then
      local b = boxes[string.sub(where, 9)]
      if b then return b.layer, b.x, b.y end
    elseif type(where) == 'table' then
      return where.layer or 'hud', where.x or where[1], where.y or where[2]
    end
    return nil
  end

  local function counterAct(act, id, value)
    local c, cs = counters[id], counterSpec[id]
    if not c then return end
    if act == 'start' then c.running = true; c.acc = 0
    elseif act == 'stop' then c.running = false
    elseif act == 'reset' then c.running = false; c.acc = 0; c.value = cs.from or 0
    elseif act == 'add' or act == 'set' then
      value = tonumber(value) or 0
      c.value = act == 'add' and c.value + value or value
      -- Reaching the stop value this way ends the counter as its own count would.
      local step = cs.step or -1
      if cs.stop_at ~= nil and (step < 0 and c.value <= cs.stop_at or step > 0 and c.value >= cs.stop_at) then
        c.value = cs.stop_at
        c.running = false
        if cs.remember then oss.save('designer.counter.' .. id, c.value) end
        fire('counter.' .. id .. '.end', { counter = id, value = c.value })
        return
      end
    end
    if cs.remember then oss.save('designer.counter.' .. id, c.value) end
  end

  local function run(a, ev)
    local act = a.act
    if act == 'show' then show(a.target, a.vars, a.mode, ev and ev.chain, ev)
    elseif act == 'hide' then hide(a.target)
    elseif act == 'set' and a.counter == nil then D.set(a.target, a.field, a.value)
    elseif act == 'start' or act == 'stop' or act == 'reset' or act == 'add' or act == 'set' then
      -- `set` with a counter (and no target) sets the counter; with a target, an element's field.
      counterAct(act, a.counter, a.value)
    elseif act == 'burst' then
      if not oss.burst then return end
      local spec = copy(a.spec)
      local at = spec.at or 'me'
      local layer, x, y = placeOf(at, ev)
      spec.at = nil
      local el = type(at) == 'string' and string.sub(at, 1, 8) == 'element:' and string.sub(at, 9)
      if not layer and el and byId[el] then
        -- An element the same rule has just shown has no place until it's drawn: burst then, if
        -- that's within a second. The rate is counted when it's sent.
        local q = waiting[el] or {}
        waiting[el] = q
        if #q >= 8 then table.remove(q, 1) end
        table.insert(q, { spec = spec, at = now })
      elseif layer and allow('burst', 8) then
        spec.layer, spec.x, spec.y = spec.layer or layer, x, y
        oss.burst(spec)
      end
    elseif act == 'sound' then
      if not allow('sound', 8) then return end
      local opts = { volume = a.volume, pitch = a.pitch, key = a.key }
      local layer, x, y = placeOf(a.place, ev)
      if layer == 'world' then opts.x, opts.y = x, y end
      local asset = bound(a.asset)
      if type(asset) == 'string' then oss.sound(asset, opts) end
    elseif act == 'music' then
      if not oss.music or not allow('music', 2) then return end
      local opts = { volume = a.volume, loop = a.loop, fade = a.fade, crossfade = a.crossfade }
      if a.asset then oss.music(a.asset, opts) else oss.music(nil, { fade = a.fade }) end
    end
  end

  -- Moments -------------------------------------------------------------------------------

  local function derive(moment, ev)
    if moment == 'kill.mine' then
      stats.kills = stats.kills + 1
      stats.streak = stats.streak + 1
    elseif moment == 'death' then
      ev.ended_streak = stats.streak
      stats.deaths = stats.deaths + 1
      stats.streak = 0
      endKillChains()
    end
  end

  local function after(moment, ev)
    if moment == 'kill' then
      if ev.died then fire('death', ev)
      elseif ev.mine then
        fire('kill.mine', ev)
        local s = copy(ev)
        s.n = stats.streak
        fire('streak', s)
      end
    elseif moment == 'chat' and ev.kind == 'arena' then
      fire('chat.arena', ev)
    end
  end

  fire = function(moment, ev)
    ev = ev or {}
    if moment == 'kill' and ev.mine == nil then
      local me = meNow()
      local mp = me and me.pid
      ev.died = mp ~= nil and ev.killed ~= nil and ev.killed.pid == mp
      ev.mine = mp ~= nil and ev.killer ~= nil and ev.killer.pid == mp and not ev.died
    end
    derive(moment, ev)
    for _, secs in ipairs(withinFor[moment] or {}) do
      local k = moment .. '|' .. secs
      local c = chains[k]
      if c and now - c.last <= secs then c.n = c.n + 1 else c = { n = 1 }; chains[k] = c end
      c.last = now
    end
    for _, r in ipairs(rulesFor[moment] or {}) do
      local c = r.within and chains[moment .. '|' .. r.within]
      ev.chain = c and c.n or nil
      if ev.chain then lastChain = ev.chain end
      if passes(r.cond, ev) then
        for _, a in ipairs(r.actions or {}) do run(a, ev) end
      end
    end
    ev.chain = nil
    for _, fn in ipairs(handlers[moment] or {}) do fn(ev) end
    after(moment, ev)
  end

  -- Counters and lifetimes, every tick ----------------------------------------------------

  local function tick(dt)
    now = now + dt
    for id, c in pairs(counters) do
      if c.running then
        local cs = counterSpec[id]
        local every = math.max(cs.every or 1, 0.05)
        c.acc = c.acc + dt
        while c.running and c.acc >= every do
          c.acc = c.acc - every
          c.value = c.value + (cs.step or -1)
          if cs.stop_at ~= nil and ((cs.step or -1) < 0 and c.value <= cs.stop_at or (cs.step or -1) > 0 and c.value >= cs.stop_at) then
            c.value = cs.stop_at
            c.running = false
            fire('counter.' .. id .. '.end', { counter = id, value = c.value })
          end
          if cs.remember then oss.save('designer.counter.' .. id, c.value) end
        end
      end
    end
    for id, s in pairs(shown) do
      local e = byId[id]
      if not s.hiding and e.life and now - s.born >= e.life then s.hiding = now end
      if s.hiding and now - s.hiding >= (e.fade or 0) then shown[id] = nil end
    end
    for id, f in pairs(feeds) do
      local fs = feedOf(byId[id] or {})
      for i = #f.lines, 1, -1 do
        local l = f.lines[i]
        if not l.hiding and now - l.born >= fs.life then l.hiding = now end
        if l.hiding and now - l.hiding >= fs.fade then table.remove(f.lines, i) end
      end
    end
    for _, er in ipairs(everyRules) do
      er.acc = er.acc + dt
      if er.acc >= er.every then
        er.acc = er.acc - er.every
        if passes(er.rule.cond, nil) then
          for _, a in ipairs(er.rule.actions or {}) do run(a, nil) end
        end
      end
    end
    if nfxStep then nfxStep(dt) end
  end

  -- Drawing -------------------------------------------------------------------------------

  local function visibleState(e)
    if e.shown_if and not lookShows(e.shown_if) then return false end
    if e.kind == 'feed' then
      -- Always there (its lines come and go), on the HUD only; never one of a group's turns.
      local top = e
      for _ = 1, 64 do
        if not (top.parent and byId[top.parent]) then break end
        top = byId[top.parent]
      end
      return (top.layer or 'hud') == 'hud', nil, nil
    end
    if e.visible ~= 'shown' and not exclusiveParent(e) then return true, nil, nil end
    local s = shown[e.id]
    if not s then return false end
    return true, s, s.hiding
  end

  local function field(e, k)
    local o = over[e.id]
    if o and o[k] ~= nil then return o[k] end
    return bound(e[k], LOOK_KINDS[k])
  end

  local function optsFor(e, keyName, hiding)
    local o = copy(e.opts)
    local ov = over[e.id]
    if ov and ov.opts then for k, v in pairs(ov.opts) do o[k] = v end end
    for _, st in ipairs(e.states or {}) do
      if passes(st.test, nil) then for k, v in pairs(st.opts or {}) do o[k] = v end end
    end
    for k, kind in pairs(LOOK_OPTS) do
      if isBinding(o[k]) then
        local v = bound(o[k], kind)
        if kind == 'number' and type(v) == 'number' then
          v = k == 'alpha' and math.max(0, math.min(1, v)) or math.max(0, math.min(16, v))
        end
        o[k] = v
      end
    end
    local fillOpt = o.fill
    o.fill = nil
    if keyName then o.key = keyName end
    if hiding then
      o.alpha = 0
      o.ease = e.fade or o.ease
      o.from = nil
    end
    return o, fillOpt
  end

  -- Text effects (1.5.0) -------------------------------------------------------------------

  -- A shape's key within the client's 64 bytes: a longer one (a long id written by hand, or its
  -- copies' "~o1" after it) keeps its start and ends in a hash of the whole, so keys stay apart.
  local function fitKey(k)
    if #k <= 64 then return k end
    local h = 5381
    for i = 1, #k do h = (h * 33 + string.byte(k, i)) % 4294967296 end
    -- Cut on a character: back over UTF-8 continuation bytes (0x80-0xBF) so none is split.
    local cut = 55
    while cut > 0 do
      local b = string.byte(k, cut + 1)
      if not b or b < 0x80 or b >= 0xC0 then break end
      cut = cut - 1
    end
    return string.sub(k, 1, cut) .. '~' .. string.format('%08x', math.floor(h))
  end

  local function within(v, lo, hi, dflt)
    if type(v) ~= 'number' or v ~= v then return dflt end
    if v < lo then return lo elseif v > hi then return hi end
    return v
  end

  -- An element's anchor and the offset a look anchor adds to it: (ANCHORS entry, dx, dy).
  local function anchorOf(e)
    local v = e.anchor
    if not isBinding(v) then return ANCHORS[v or 'top-left'] or ANCHORS['top-left'], 0, 0 end
    local a = bound(v, 'anchor')
    if not ofKind(a, 'anchor') then return ANCHORS['top-left'], 0, 0 end
    return ANCHORS[ANCHOR_CODES[a.anchor]], math.floor(within(a.dx, -200, 200, 0)), math.floor(within(a.dy, -200, 200, 0))
  end

  -- HUD panels (1.8.0): group id -> the panel's slot name, '<pack id>:<name>', for each group the
  -- client made a panel of.
  local panels = {}
  -- The design's own value of a field, without what a rule or design.set changed.
  local function own(e, k) return bound(e[k], LOOK_KINDS[k]) end
  -- A group's panel name: its panel's `name`, or else its id with each - as _.
  local function nameOf(e)
    local n = type(e.panel) == 'table' and e.panel.name
    if type(n) == 'string' and #n <= 32 and string.match(n, '^[a-z0-9_]+$') then return n end
    return (string.gsub(e.id, '-', '_'))
  end
  local unread = {}  -- group id -> true: its panel couldn't be read (a pack id that isn't this pack's)
  local CODE_OF = {}
  for code, name in pairs(ANCHOR_CODES) do CODE_OF[ANCHORS[name]] = code end
  local function isPanel(e)
    return e.kind == 'group' and not e.parent and (e.layer or 'hud') == 'hud' and type(e.panel) == 'table'
  end
  -- Asks the client for each panel, or changes its default place: at load, and when the look
  -- (which can move an anchor) changes. The player's own place always wins.
  local function placePanels()
    if type(oss.hud_panel) ~= 'function' or type(spec.pack) ~= 'string' then return end
    local used = {}  -- a second group with the same panel name is drawn at its anchor
    for _, e in ipairs(elements) do
      -- One released as unreadable keeps its name taken, so a later group of that name stays as it was.
      if isPanel(e) and (used[nameOf(e)] or unread[e.id]) then
        panels[e.id] = nil
        used[nameOf(e)] = true
      elseif isPanel(e) then
        local a, dx, dy = anchorOf(e)
        local p = e.panel
        local name = nameOf(e)
        local w, h = math.floor(within(p.w, 8, 1000, 64)), math.floor(within(p.h, 8, 1000, 24))
        local ok, made = pcall(oss.hud_panel, name, {
          w = w, h = h, min_w = w, min_h = h, max_w = math.min(1000, w * 4), max_h = math.min(1000, h * 4),
          place = { anchor = CODE_OF[a],
                    dx = math.floor(within(dx + (own(e, 'x') or 0), -1000, 1000, 0)),
                    dy = math.floor(within(dy + (own(e, 'y') or 0), -1000, 1000, 0)) },
          frame = p.frame == 'box' and 'box' or 'none',
        })
        used[name] = true
        panels[e.id] = (ok and made == true) and (spec.pack .. ':' .. name) or nil
      end
    end
  end

  local function hex(v, dflt)
    if type(v) == 'string' and (string.match(v, '^#%x%x%x%x%x%x$') or string.match(v, '^#%x%x%x%x%x%x%x%x$')) then
      return v
    end
    return dflt
  end

  -- The copies drawn beneath a text: its shadow, then its outline, each { dx, dy, color, suffix }.
  local function textCopies(outline, shadow, scale)
    local out = {}
    if type(shadow) == 'table' then
      local dx, dy = within(shadow.dx, -16, 16, 2), within(shadow.dy, -16, 16, 2)
      if dx ~= 0 or dy ~= 0 then
        out[#out + 1] = { dx = dx * scale, dy = dy * scale, color = hex(shadow.color, '#00000099'), suffix = '~s' }
      end
    end
    if type(outline) == 'table' then
      local w = math.floor(within(outline.width, 1, 3, 1) + 0.5) * scale
      local color = hex(outline.color, '#000000')
      for i, d in ipairs(OUTLINE_DIRS) do
        out[#out + 1] = { dx = d[1] * w, dy = d[2] * w, color = color, suffix = '~o' .. i }
      end
    end
    return out
  end

  -- Where a shaking text is now, as an offset in whole units.
  local function shakeOffset(shake)
    if type(shake) ~= 'table' then return 0, 0 end
    local amp, rate = within(shake.amp, 0, 20, 4), within(shake.rate, 0.5, 20, 12)
    local t = 2 * math.pi * rate * now
    return math.floor(amp * math.sin(t) + 0.5), math.floor(amp * math.sin(t * 1.3 + 2) + 0.5)
  end

  -- The shapes and keys an element takes before any text effects: a shape draws one of each, a
  -- group takes a key and draws nothing itself. Hidden ones take none.
  local function needs(e)
    if not visibleState(e) then return 0, 0 end
    if e.kind == 'feed' then
      -- A text for each part of each line, each keyed.
      local n = 0
      for _, l in ipairs(feeds[e.id] and feeds[e.id].lines or {}) do n = n + #l.parts end
      return n, n
    end
    if e.kind ~= 'group' then return 1, 1 end
    local c, k = 0, 1
    for _, ch in ipairs(children[e.id] or {}) do
      local cc, kk = needs(ch)
      c, k = c + cc, k + kk
    end
    return c, k
  end

  local function drawLayer(ctx, layer, usedCalls, usedKeys)
    local calls, keyed = usedCalls or 0, usedKeys or 0
    -- What the elements not drawn yet will take, so a text's copies never use up their room.
    local callsLeft, keysLeft = 0, 0
    for _, e in ipairs(elements) do
      if (e.layer or 'hud') == layer then
        local c, k = needs(e)
        callsLeft, keysLeft = callsLeft + c, keysLeft + k
      end
    end
    local me
    -- A feed's lines (1.9.0): each part a text at its own key, in slot order in the feed's box.
    local function drawFeed(e, x, y, fx, fy, hidingParent, k)
      local f = feeds[e.id]
      if not f or #f.lines == 0 then return end
      k = k or 1
      local fs = feedOf(e)
      local base = optsFor(e, nil, false)
      local s = type(base.scale) == 'number' and base.scale or 1
      if k ~= 1 then s = s * (s > 0 and math.min(k, 16 / s) or k) end
      local line = 16
      if base.font and ctx.image_size then
        local _, ih = ctx.image_size(base.font)
        if ih then line = math.floor(ih / 6) end
      end
      local lh, gap = line * s, fs.gap * k
      local align = base.align or ALIGN[fx] or 'left'
      local af = ({ left = 0, center = 0.5, right = 1 })[align] or 0
      local top = y - fy * fs.max * gap
      local function width(str)
        if type(ctx.text_width) == 'function' then
          local ok, n = pcall(ctx.text_width, str, { font = base.font, font_advance = base.font_advance, scale = s })
          if ok and tonumber(n) then return tonumber(n) end
        end
        local _, chars = string.gsub(str, '[^\128-\191]', '')
        return chars * (base.font_advance or 8) * s
      end
      -- The copies beneath each part (its outline and shadow): for every part of every line, or
      -- for none where the caps leave no room for them all and every element after the feed.
      local copies = textCopies(field(e, 'outline'), field(e, 'shadow'), s)
      local parts = 0
      for _, l in ipairs(f.lines) do parts = parts + #l.parts end
      local useKeys = keyed + parts <= MAX_KEYED
      if #copies > 0 and not (calls + parts * #copies + callsLeft <= MAX_CALLS
          and (not useKeys or keyed + parts * (#copies + 1) + keysLeft - parts <= MAX_KEYED)) then
        copies = {}
      end
      local n, widest = #f.lines, 0
      for i, l in ipairs(f.lines) do
        local age = n - i  -- 0: the newest
        local slot = fs.newest == 'bottom' and (fs.max - 1 - age) or age
        local ty = math.floor(top + slot * gap + (gap - lh) / 2 + 0.5)
        local hiding = l.hiding or hidingParent
        local widths, total = {}, 0
        for j, p in ipairs(l.parts) do widths[j] = width(p.text); total = total + widths[j] end
        widest = math.max(widest, total)
        local px = x - af * total
        for j, p in ipairs(l.parts) do
          if calls >= MAX_CALLS then return end
          local o = copy(base)
          o.align, o.pivot, o.scale, o.color = 'left', { 0, 0 }, s, p.color or base.color
          o.ease = type(o.ease) == 'number' and o.ease or 0.15
          o.from = type(o.from) == 'table' and o.from or { alpha = 0 }  -- a new line fades in
          if hiding then o.alpha, o.ease, o.from = 0, fs.fade, nil end
          local rawKey = e.id .. '#' .. l.n .. '~p' .. j
          local keyName
          if useKeys and keyed < MAX_KEYED then keyName = fitKey(rawKey); keyed = keyed + 1 end
          o.key = keyName
          keysLeft = keysLeft - 1
          callsLeft = callsLeft - 1
          for _, c in ipairs(copies) do
            local oc = copy(o)
            oc.color, oc.blend = c.color, nil
            if keyName then oc.key = fitKey(rawKey .. c.suffix); keyed = keyed + 1 end
            ctx.text(px + c.dx, ty + c.dy, p.text, oc)
            calls = calls + 1
          end
          ctx.text(px, ty, p.text, o)
          calls = calls + 1
          px = px + widths[j]
        end
      end
      boxes[e.id] = { x = x + (0.5 - af) * widest, y = top + fs.max * gap / 2, layer = layer }
    end
    -- Bursts the rules aimed at element `id` before it had a place: sent now it has one, if they
    -- waited a second at most.
    local function flushBursts(id)
      local queued = waiting[id]
      if not (queued and boxes[id]) then return end
      waiting[id] = nil
      local b = boxes[id]
      for _, w in ipairs(queued) do
        if now - w.at <= 1 and oss.burst and allow('burst', 8) then
          local sp = w.spec
          sp.layer, sp.x, sp.y = sp.layer or b.layer, b.x, b.y
          oss.burst(sp)
        end
      end
    end
    -- `k`: how much a panel the player resized grows what's in it (nil: 1).
    local function one(e, baseX, baseY, fx, fy, vars, hidingParent, genParent, streakParent, k)
      if calls >= MAX_CALLS then return end
      local ok, s, hiding = visibleState(e)
      if not ok then return end
      keysLeft = keysLeft - 1
      hiding = hiding or hidingParent
      vars = (s and s.vars) or vars
      local gen = (s and s.gen) or genParent
      local streak = (s and s.streak) or streakParent
      local rawKey = e.id .. (gen and ('#' .. gen) or '')
      local keyName
      if keyed < MAX_KEYED then
        keyName = fitKey(rawKey)
        keyed = keyed + 1
      end
      k = k or 1
      local function sc(v) return k == 1 and v or math.floor(v * k + 0.5) end
      local x, y = baseX + sc(field(e, 'x') or 0), baseY + sc(field(e, 'y') or 0)
      local w, h = sc(field(e, 'w') or 0), sc(field(e, 'h') or 0)
      local kind = e.kind
      if kind == 'group' then
        for _, c in ipairs(children[e.id] or {}) do one(c, x, y, fx, fy, vars, hiding, gen, streak, k) end
        return
      end
      if kind == 'feed' then
        -- Its parts take the keys (needs counted one each), not the feed itself.
        if keyName then keyed = keyed - 1 end
        keysLeft = keysLeft + 1
        drawFeed(e, x, y, fx, fy, hiding, k)
        flushBursts(e.id)
        return
      end
      callsLeft = callsLeft - 1
      local opts, fillOpt = optsFor(e, keyName, hiding)
      if layer ~= 'hud' and e.follow == 'me' then
        me = me or meNow()
        if not me then return end
        opts.follow = me.pid
      end
      local left, top = x - fx * w, y - fy * h
      if kind == 'text' then
        opts.align = opts.align or ALIGN[fx] or 'left'
        local s = type(opts.scale) == 'number' and opts.scale or 1
        local line, lh = 16, h  -- the font's line (the text's box is that tall), and its line height
        if opts.font and ctx.image_size then
          local _, ih = ctx.image_size(opts.font)
          if ih then line = math.floor(ih / 6) end
          if lh == 0 then lh = ih and line * s or 16 end
        end
        if lh == 0 then lh = 16 end
        if h == 0 then lh = lh * k end
        local raw = field(e, 'text') or ''
        local fromLook = isBinding(e.text) and not (over[e.id] and over[e.id].text ~= nil)
        local str, ty = fill(raw, vars, streak, fromLook), y - fy * lh
        local sx, sy = shakeOffset(field(e, 'shake'))
        if k ~= 1 then
          -- A resized panel: the text as drawn at k = 1, grown by k about the group's anchor point.
          -- Its own scale, pivot and motion stay; its scale is at most the client's 16.
          local kt = s > 0 and math.min(k, 16 / s) or k
          opts.scale = s * kt
          for _, o in ipairs({ 'pulse', 'from' }) do
            if type(opts[o]) == 'table' and type(opts[o].scale) == 'number' then
              opts[o] = copy(opts[o])
              opts[o].scale = math.min(16, opts[o].scale * kt)
            end
          end
          -- The pivot stays still under the text's own scale, so it's moved where the grown drawing
          -- has it: the box (left edge after align, the top) keeps its size about it.
          local pv = type(opts.pivot) == 'table' and opts.pivot or { 0.5, 0.5 }
          local px, py = tonumber(pv[1]) or 0.5, tonumber(pv[2]) or 0.5
          local af = ({ left = 0, center = 0.5, right = 1 })[opts.align] or 0
          local tw = 0
          if px ~= af and type(ctx.text_width) == 'function' then
            local ok, n = pcall(ctx.text_width, str, { font = opts.font, font_advance = opts.font_advance })
            tw = ok and tonumber(n) or 0
          end
          sx, sy = sx + (kt - 1) * (px - af) * tw, sy + (kt - 1) * py * line
        end
        local scale = type(opts.scale) == 'number' and opts.scale or 1
        local copies = textCopies(field(e, 'outline'), field(e, 'shadow'), scale)
        -- Copies only where they fit with room left for every element still to draw, and keyed
        -- (so they move with the text) only with a key left for each of those too.
        if #copies > 0 and calls + #copies + 1 + callsLeft <= MAX_CALLS
            and (not keyName or keyed + #copies + keysLeft <= MAX_KEYED) then
          if keyName then keyed = keyed + #copies end
          for _, c in ipairs(copies) do
            local o = copy(opts)
            o.color, o.blend = c.color, nil
            if keyName then o.key = fitKey(rawKey .. c.suffix) end
            if type(o.from) == 'table' then
              o.from = copy(o.from)
              if type(o.from.x) == 'number' then o.from.x = o.from.x + c.dx end
              if type(o.from.y) == 'number' then o.from.y = o.from.y + c.dy end
            end
            ctx.text(x + sx + c.dx, ty + sy + c.dy, str, o)
          end
          calls = calls + #copies
        end
        ctx.text(x + sx, ty + sy, str, opts)
        boxes[e.id] = { x = x, y = y - fy * lh + lh / 2, layer = layer }
      elseif kind == 'image' then
        local dw, dh = w > 0 and w or nil, h > 0 and h or nil
        if k ~= 1 and not (dw and dh) then
          -- A resized panel: a side the image takes at its own size (its src's, or the whole
          -- image's) is given k times that, so the image grows like everything else.
          local iw, ih
          if type(opts.src) == 'table' then iw, ih = tonumber(opts.src[3]), tonumber(opts.src[4])
          elseif type(ctx.image_size) == 'function' then iw, ih = ctx.image_size(field(e, 'asset')) end
          if iw and ih then dw, dh = dw or sc(iw), dh or sc(ih) end
        end
        ctx.image(field(e, 'asset'), left, top, dw, dh, opts)
        boxes[e.id] = { x = left + w / 2, y = top + h / 2, layer = layer }
      elseif kind == 'rect' then
        opts.fill = fillOpt or nil
        ctx.rect(left, top, w, h, opts)
        boxes[e.id] = { x = left + w / 2, y = top + h / 2, layer = layer }
      elseif kind == 'panel' then
        local title = field(e, 'title')
        if isBinding(e.title) and not (over[e.id] and over[e.id].title ~= nil) then title = lookTokens(title, vars) end
        opts.title = title
        ctx.panel(left, top, w, h, opts)
        boxes[e.id] = { x = left + w / 2, y = top + h / 2, layer = layer }
      elseif kind == 'line' then
        ctx.line(x, y, baseX + sc(field(e, 'x2') or 0), baseY + sc(field(e, 'y2') or 0), opts)
      end
      calls = calls + 1
      flushBursts(e.id)
    end
    for _, e in ipairs(elements) do
      if (e.layer or 'hud') == layer then
        if layer == 'hud' then
          local a, dx, dy = anchorOf(e)
          local slot = panels[e.id] and type(ctx.slot) == 'function' and ctx.slot(panels[e.id])
          if panels[e.id] and type(ctx.slot) == 'function' and type(slot) ~= 'table' then
            -- Made, but not readable by the id written in the design: take it away again, so the
            -- player isn't left an empty panel, and draw the group at its anchor from now on.
            if type(oss.hud_release) == 'function' then pcall(oss.hud_release, nameOf(e)) end
            panels[e.id], unread[e.id] = nil, true
          end
          if type(slot) == 'table' then
            -- Where the player put the panel: its rect's point at the group's anchor, grown by as much
            -- as the player grew the panel. The group's own x and y as designed are already in the
            -- panel's place, so only what a rule changed is added again.
            if slot.shown then
              local p = e.panel
              local pw, ph = math.floor(within(p.w, 8, 1000, 64)), math.floor(within(p.h, 8, 1000, 24))
              local k = within(math.min((tonumber(slot.w) or pw) / pw, (tonumber(slot.h) or ph) / ph), 0.25, 4, 1)
              local function sc(v) return k == 1 and v or math.floor(v * k + 0.5) end
              one(e, slot.x + math.floor(a[1] * slot.w) - sc(own(e, 'x') or 0),
                slot.y + math.floor(a[2] * slot.h) - sc(own(e, 'y') or 0), a[1], a[2], nil, nil, nil, nil, k)
            end
          else
            one(e, a[1] * ctx.width + dx, a[2] * ctx.height + dy, a[1], a[2], nil, nil, nil)
          end
        else
          one(e, 0, 0, 0, 0, nil, nil, nil)
        end
      end
    end
  end

  -- Name effects (1.11.0) ----------------------------------------------------------------

  local NFX_HELLO, NFX_ALL, NFX_SET, NFX_MAX = 0x01, 0x11, 0x12, 150
  local NFX_FULL, NFX_GLOWS, NFX_PER_NAME, NFX_FADE, NFX_BURSTS = 8, 16, 24, 0.5, 6
  local DEG = 3.141592653589793 / 180 -- radians a degree (the sandbox's math has no rad)
  local nfx = {}         -- effect id -> recipe
  -- Every table in the list, in order and past a nil written there too (ipairs would stop at it),
  -- as the page's tab lists them. An id is a whole number from 1 to 255; of two with one id, the
  -- first is the effect, as the tab edits the first.
  -- A key counts when it is a whole number from 1 up (not zero, negative, fractional or infinite);
  -- one written by hand past the list ([1e9]) is read like the rest, in its place. The keys are
  -- sorted, not counted up to the last, so a huge one costs one entry, not a billion steps; and
  -- sorted, not left to pairs, whose order for keys written out of order Lua doesn't promise.
  local list = type(spec.name_effects) == 'table' and spec.name_effects or {}
  local keys = {}
  for k in pairs(list) do
    if type(k) == 'number' and k >= 1 and k < math.huge and k == math.floor(k) then keys[#keys + 1] = k end
  end
  table.sort(keys)
  for _, k in ipairs(keys) do
    local r = list[k]
    local id = type(r) == 'table' and type(r.id) == 'number' and r.id
    if id and id == math.floor(id) and id >= 1 and id <= 255 and not nfx[id] then nfx[id] = r end
  end
  local hasNfx = next(nfx) ~= nil
  local worn = {}        -- pid -> effect id, from the zone
  local labels = {}      -- pid -> { dx, dy, w, h, x, y, tier }: the labels the HUD measured last
  local seen = {}        -- pid -> { fx, dx, dy, w, h, x, y, tier, fade, live, acc }
  -- pid -> the bursts started on that name and still alive ({ till, n }, up to 5 s): kept when its
  -- label goes, so a label or effect that comes back counts them toward its 24. The client keeps
  -- drawing a started particle to the end of its life, and a pack can't stop or fade it.
  local lives = {}
  local asked = false    -- HELLO sent in this arena
  local turn = 0         -- round robin over the emitters that have particles to start
  local seed = 20261231  -- a fixed sequence (Park-Miller), so a run is the same each time
  local function rnd()
    seed = seed * 48271 % 2147483647
    return seed / 2147483647
  end

  -- A message by the spec's rules, checked in its order: { msg = 'hello' }, or { msg = 'all' or
  -- 'set', entries = { { pid, effect }, ... } }; nil for one that breaks them.
  local function nfxDecode(p)
    local kind = type(p) == 'string' and string.byte(p, 1)
    if kind == NFX_HELLO then return { msg = 'hello' } end
    if kind ~= NFX_ALL and kind ~= NFX_SET then return nil end
    local all = kind == NFX_ALL
    local count = string.byte(p, 2)
    if not count or count > NFX_MAX or (not all and count == 0) or #p < 2 + 3 * count then return nil end
    local out, dup = {}, {}
    for i = 0, count - 1 do
      local lo, hi, effect = string.byte(p, 3 + 3 * i, 5 + 3 * i)
      local pid = lo + hi * 256
      if pid == 0xFFFF or dup[pid] or (all and effect == 0) then return nil end
      dup[pid] = true
      out[#out + 1] = { pid = pid, effect = effect }
    end
    return { msg = all and 'all' or 'set', entries = out }
  end

  local helloAt = nil    -- when HELLO was last tried: one that fails is tried again a second later
  local function nfxHello()
    if not (hasNfx and oss.send) then return end
    helloAt = now
    asked = oss.send(string.char(NFX_HELLO)) ~= false
  end
  local function nfxReset()
    worn, labels, seen, asked, helloAt = {}, {}, {}, false, nil
  end

  -- A number held to lo..hi, or the default; a pair { a, b } (or one number meaning both) likewise.
  local function held(v, lo, hi, d)
    v = tonumber(v)
    if not v or v ~= v then return d end
    return math.max(lo, math.min(hi, v))
  end
  local function heldPair(v, lo, hi, d1, d2)
    if type(v) == 'table' then return { held(v[1], lo, hi, d1), held(v[2], lo, hi, d2) } end
    if tonumber(v) then local x = held(v, lo, hi, d1); return { x, x } end
    return { d1, d2 }
  end
  local function colorOf(v, d) return isColor(v) and v or d end

  -- Where on label box b an emitter's particles start.
  local function emitAt(from, b)
    if from == 'below' then return b.x + b.w * rnd(), b.y + b.h end
    if from == 'sides' then return (rnd() < 0.5) and b.x or b.x + b.w, b.y + b.h * rnd() end
    if from == 'inside' then return b.x + b.w * rnd(), b.y + b.h * rnd() end
    if from == 'around' then
      local t = rnd() * 2 * (b.w + b.h)
      if t < b.w then return b.x + t, b.y end
      t = t - b.w
      if t < b.h then return b.x + b.w, b.y + t end
      t = t - b.h
      if t < b.w then return b.x + b.w - t, b.y + b.h end
      return b.x, b.y + b.h - (t - b.w)
    end
    return b.x + b.w * rnd(), b.y -- above
  end

  -- The longest a particle of emitter `em` lives: either end of its life range, whichever is longer.
  local function longest(em)
    local life = heldPair(em.life, 0.05, 5, 0.5, 1)
    return math.max(life[1], life[2])
  end

  -- The bursts started in the last second (the window allow() keeps).
  local function burstsNow()
    local r = rate.burst
    while r[1] and now - r[1] >= 1 do table.remove(r, 1) end
    return #r
  end

  local function liveOf(s)
    local n, keep = 0, {}
    for _, l in ipairs(s.live) do
      if l.till > now then n = n + l.n; keep[#keep + 1] = l end
    end
    -- The same list as lives[pid], so the tally outlasts the name's entry in seen.
    for i = #s.live, 1, -1 do s.live[i] = nil end
    for i, l in ipairs(keep) do s.live[i] = l end
    return n
  end

  -- One burst from emitter `em` of name `s`, as many particles as it has built up and the name has
  -- room for. Whether it started.
  local function nfxBurst(s, em, k)
    local n = math.min(math.floor(s.acc[k] or 0), 64, NFX_PER_NAME - liveOf(s))
    if n < 1 or not oss.burst then return false end
    local life = heldPair(em.life, 0.05, 5, 0.5, 1)
    local ang = heldPair(em.angle, -3600, 3600, 0, 360)
    local x, y = emitAt(em.from, { x = s.x + s.dx, y = s.y + s.dy, w = s.w, h = s.h })
    local burst = {
      layer = 'under', x = x, y = y, count = n,
      speed = heldPair(em.speed, 0, 2000, 10, 30), angle = { ang[1] * DEG, ang[2] * DEG },
      life = life, scale = heldPair(em.scale, 0, 16, 1, 1), alpha = heldPair(em.alpha, 0, 1, 1, 0),
      color = colorOf(em.color, '#ffffff'), blend = em.blend == 'add' and 'add' or 'normal',
      drag = held(em.drag, 0, 20, 0), gravity = held(em.gravity, -2000, 2000, 0),
      image = type(em.image) == 'string' and em.image or nil,
    }
    if not allow('burst', NFX_BURSTS) then return false end
    if not oss.burst(burst) then
      -- Refused (an image the pack no longer has, say): the slot is given back, and the emitter
      -- starts building up again rather than trying at every tick.
      table.remove(rate.burst)
      s.acc[k] = 0
      return false
    end
    s.acc[k] = (s.acc[k] or 0) - n
    table.insert(s.live, { till = now + longest(em), n = n })
    return true
  end

  -- Each tick: fades, each name's emitters building up their rate, and bursts round them in turn.
  if hasNfx then
    nfxStep = function(dt)
      if not asked and (not helloAt or now - helloAt >= 1) and oss.arena_name and oss.arena_name() then nfxHello() end
      for pid, s in pairs(seen) do
        if not labels[pid] or not nfx[worn[pid] or -1] then
          s.fade = s.fade - dt / NFX_FADE
          if s.fade <= 0 then seen[pid] = nil end
        end
      end
      for pid, l in pairs(lives) do
        -- Pruned in place: seen[pid].live is this same list.
        local j = 0
        for i = 1, #l do
          if l[i].till > now then j = j + 1; l[j] = l[i] end
        end
        for i = #l, j + 1, -1 do l[i] = nil end
        if j == 0 and not seen[pid] then lives[pid] = nil end
      end
      for pid, l in pairs(labels) do
        local fx = worn[pid]
        if nfx[fx or -1] then
          local s = seen[pid]
          if not s then
            lives[pid] = lives[pid] or {}
            s = { fade = 0, live = lives[pid], acc = {} }
            seen[pid] = s
          end
          if s.fx ~= fx then s.fx, s.acc = fx, {} end
          s.fade = math.min(1, s.fade + dt / NFX_FADE)
          s.dx, s.dy, s.w, s.h, s.x, s.y, s.tier = l.dx, l.dy, l.w, l.h, l.x, l.y, l.tier
        end
      end
      local streams, pids = {}, {}
      for pid, s in pairs(seen) do
        if s.tier == 2 and labels[pid] then pids[#pids + 1] = pid end
      end
      table.sort(pids)
      for _, pid in ipairs(pids) do
        local s = seen[pid]
        for k, em in ipairs(type(nfx[s.fx].emitters) == 'table' and nfx[s.fx].emitters or {}) do
          local per = type(em) == 'table' and held(em.rate, 0, 64, 0) or 0
          if per > 0 then
            s.acc[k] = math.min((s.acc[k] or 0) + per * dt, NFX_PER_NAME)
            streams[#streams + 1] = { s, em, k, per }
          end
        end
      end
      -- Each emitter waits for its share of the bursts: what it builds up between its turns (at
      -- most what it keeps alive), so the few bursts a second carry many particles, not one each.
      local ready = {}
      for _, st in ipairs(streams) do
        local keeps = st[4] * longest(st[2])
        local need = math.max(1, math.min(NFX_PER_NAME, keeps, st[4] * #streams / NFX_BURSTS))
        if st[1].acc[st[3]] >= need then ready[#ready + 1] = st end
      end
      local start = turn
      for i = 1, #ready do
        if burstsNow() >= NFX_BURSTS then break end
        local r = ready[(start + i - 1) % #ready + 1]
        if nfxBurst(r[1], r[2], r[3]) then turn = start + i end
      end
    end
  end

  -- The labels of the players wearing an effect, measured on the HUD (where a world pixel is drawn
  -- is known only there) relative to each one's ship in world pixels, and ranked by how near my
  -- ship they are.
  local function nfxMeasure(ui)
    labels = {}
    if not hasNfx or next(worn) == nil or not oss.visible_players or type(ui.from_world) ~= 'function' then return end
    local cx, cy = (ui.width or 0) / 2, (ui.height or 0) / 2
    local me = meNow()
    if me and me.x then cx, cy = ui.from_world(me.x, me.y) end
    local ranked = {}
    for _, p in ipairs(oss.visible_players()) do
      local l = p.label
      if type(l) == 'table' and p.on_screen and p.pid and nfx[worn[p.pid] or -1] then
        local hx, hy = ui.from_world(p.x, p.y)
        local zoom = (ui.from_world(p.x + 64, p.y) - hx) / 64
        if zoom > 0 then
          local mx, my = l.x + l.w / 2 - cx, l.y + l.h / 2 - cy
          ranked[#ranked + 1] = { pid = p.pid, d = mx * mx + my * my, x = p.x, y = p.y,
            dx = (l.x - hx) / zoom, dy = (l.y - hy) / zoom, w = l.w / zoom, h = l.h / zoom }
        end
      end
    end
    table.sort(ranked, function(a, b) if a.d ~= b.d then return a.d < b.d end return a.pid < b.pid end)
    for i, r in ipairs(ranked) do
      if i > NFX_FULL + NFX_GLOWS then break end
      r.tier = i <= NFX_FULL and 2 or 1
      labels[r.pid] = r
    end
  end

  -- The glows, beneath everything else on the under layer: calls and keyed shapes drawn.
  local function nfxDraw(g)
    local calls = 0
    for pid, s in pairs(seen) do
      local r = nfx[s.fx]
      local glow = r and type(r.glow) == 'table' and r.glow or nil
      local first = r and type(r.emitters) == 'table' and type(r.emitters[1]) == 'table' and r.emitters[1] or {}
      local a
      if glow then a = held(glow.alpha, 0, 1, 0.4)
      elseif s.tier == 1 then a = 0.25 end
      if a and a > 0 and calls < NFX_FULL + NFX_GLOWS then
        a = a * math.max(0, s.fade)
        local pad = 8
        local o = { key = 'nfx:' .. pid, follow = pid, blend = 'add', alpha = a, ease = 0.1 }
        local rateHz = glow and tonumber(glow.pulse)
        if rateHz and rateHz > 0 then o.pulse = { rate = held(rateHz, 0.05, 20, 1), alpha = a * 0.5 } end
        local colour = colorOf(glow and glow.color, colorOf(first.color, '#ffffff'))
        local x, y, w, h = s.dx - pad, s.dy - pad * 0.6, s.w + pad * 2, s.h + pad * 1.2
        if glow and type(glow.image) == 'string' then
          o.tint = colour
          g.image(glow.image, x, y, w, h, o)
        else
          o.color, o.fill = colour, true
          g.rect(x, y, w, h, o)
        end
        calls = calls + 1
      end
    end
    return calls
  end

  -- Public API ----------------------------------------------------------------------------

  function D.on(moment, fn)
    handlers[moment] = handlers[moment] or {}
    table.insert(handlers[moment], fn)
  end
  function D.fire(moment, ev) fire(moment, ev) end
  function D.show(id, vars) show(id, vars, 'replace') end
  function D.hide(id) hide(id) end
  function D.set(id, key, value)
    if not byId[id] then return end
    over[id] = over[id] or {}
    local optKey = string.match(key, '^opts%.(.+)$')
    if optKey then
      over[id].opts = over[id].opts or {}
      over[id].opts[optKey] = value
    else
      over[id][key] = value
    end
  end
  function D.chain(moment, secs)
    local c = chains[moment .. '|' .. secs]
    return c and now - c.last <= secs and c.n or 0
  end

  function D.counter(id)
    local c = counters[id]
    return c and c.value
  end

  function D.now() return now end
  function D.fill(text, vars, streak) return fill(text, vars, streak) end
  function D.test(cond, ev) return passes(cond, ev) end
  function D.streak() return stats.streak end
  function D.value(v, kind) return bound(v, kind) end
  function D.name_effect(pid) return worn[pid] end

  function D.on_load()
    readLook()
    placePanels()
    local keys = {}
    for _, k in ipairs(spec.keys or {}) do keys[k] = true end
    for moment in pairs(rulesFor) do
      local k = string.match(moment, '^key%.(.+)$')
      if k then keys[k] = true end
    end
    for k in pairs(keys) do oss.bind_key(k) end
    fire('load', {})
  end
  function D.on_arena_enter(name)
    stats.kills, stats.deaths, stats.streak = 0, 0, 0
    endKillChains()
    nfxReset()
    nfxHello()
    fire('arena_enter', { name = name })
  end
  function D.on_arena_leave()
    waiting = {}
    feeds = {}
    nfxReset()
    fire('arena_leave', {})
  end
  -- The zone's name effects: ALL replaces the table, SET changes it; anything else is ignored.
  function D.on_ext(payload)
    if not hasNfx then return end
    local m = nfxDecode(payload)
    if not m or m.msg == 'hello' then return end
    if m.msg == 'all' then worn = {} end
    for _, e in ipairs(m.entries) do worn[e.pid] = e.effect ~= 0 and e.effect or nil end
  end
  function D.on_tick(dt) tick(dt) end
  function D.on_kill(ev)
    fire('kill', { killer = ev.killer, killed = ev.killed, bounty = ev.bounty, flags = ev.flags })
  end
  function D.on_chat(ev) fire('chat', { kind = ev.kind, from = ev.from, text = ev.text }) end
  function D.on_goal(ev) fire('goal', copy(ev)) end
  function D.on_flag_victory(ev) fire('flag_victory', copy(ev)) end
  function D.on_ui_event(ev)
    if ev.kind == 'key' and ev.down then fire('key.' .. ev.key, ev)
    elseif ev.kind == 'click' then fire('click.' .. tostring(ev.id), ev) end
  end
  -- The look changed (a zone's settings arrived or went, or my own override): what's drawn reads
  -- it from the next frame.
  function D.on_look()
    readLook()
    placePanels()
  end
  function D.on_draw_hud(ui)
    nfxMeasure(ui)
    drawLayer(ui, 'hud')
  end
  function D.on_draw_world(g) drawLayer(g, 'world') end
  function D.on_draw_under(g)
    local n = nfxDraw(g)
    drawLayer(g, 'under', n, n)
  end

  local HOOKS = { 'on_load', 'on_arena_enter', 'on_arena_leave', 'on_tick', 'on_kill', 'on_chat', 'on_goal',
    'on_flag_victory', 'on_ui_event', 'on_look', 'on_draw_hud', 'on_draw_world', 'on_draw_under' }
  -- DATA is read only by a design with name effects, so a pack's own protocol is left alone.
  if hasNfx then table.insert(HOOKS, 'on_ext') end
  -- install() makes the design's hooks the pack's. install({ beside = true }) keeps hooks the
  -- pack's own Lua already defined and runs the design's after each: a design on top of a pack.
  function D.install(opts)
    local beside = opts and opts.beside
    for _, h in ipairs(HOOKS) do
      local own = beside and _G[h]
      if type(own) == 'function' then
        local mine = D[h]
        _G[h] = function(...)
          own(...)
          mine(...)
        end
      else
        _G[h] = D[h]
      end
    end
  end

  return D
end

return M
