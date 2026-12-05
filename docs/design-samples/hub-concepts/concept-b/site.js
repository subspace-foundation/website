(() => {
'use strict';
const API = [["Hooks", "on_load", "on_load()", "After the main chunk, when the pack starts."], ["Hooks", "on_unload", "on_unload()", "Before the pack stops or is replaced by a reload."], ["Hooks", "on_arena_enter", "on_arena_enter(name: string)", "The player entered an arena."], ["Hooks", "on_arena_leave", "on_arena_leave()", "The player left the arena."], ["Hooks", "on_tick", "on_tick(dt: number)", "Every client frame or logic tick."], ["Hooks", "on_draw_world", "on_draw_world(g: oss.Draw)", "While the world is drawn, in world pixels."], ["Hooks", "on_draw_hud", "on_draw_hud(ui: oss.Draw)", "While the HUD is drawn, in HUD units."], ["Hooks", "on_ui_event", "on_ui_event(ev: oss.UiEvent)", "Input for this pack: a key it bound, or a click on one of its buttons."], ["Hooks", "on_ext", "on_ext(payload: string)", "`DATA` arrived for this pack from the zone."], ["Hooks", "on_kill", "on_kill(ev: oss.KillEvent)", "A player in the arena was killed."], ["Hooks", "on_chat", "on_chat(ev: oss.ChatEvent)", "A chat message the player can see (public, team, freq or arena)."], ["Hooks", "on_commands", "on_commands()", "What `oss.commands()` returns changed."], ["oss", "oss.send", "oss.send(payload: string) -> boolean queued", "Sends `payload` (raw bytes, at most 472) to the zone as `DATA` for this pack."], ["oss", "oss.sound", "oss.sound(asset: string, volume?: number, x?: number, y?: number) -> boolean played", "Plays one of the pack's sounds by its pack path."], ["oss", "oss.me", "oss.me() -> oss.Me?", "The player's own state, or `nil` before the client knows the player."], ["oss", "oss.visible_players", "oss.visible_players() -> oss.VisiblePlayer[]", "The players the client shows right now, on screen or on the radar, including the player while in a ship."], ["oss", "oss.arena_name", "oss.arena_name() -> string?", "The arena name, or `nil` outside an arena."], ["oss", "oss.commands", "oss.commands() -> oss.Command[]", "The zone's commands the player may use, sorted by name; an empty list, never `nil`, when there is none."], ["oss", "oss.is_wall", "oss.is_wall(x: number, y: number) -> boolean?", "Whether the map stops a ship at world pixel (`x`, `y`): walls, and doors while closed."], ["oss", "oss.bind_key", "oss.bind_key(key: oss.Key|string) -> boolean bound", "Asks for a key, usually in `on_load`."], ["oss", "oss.save", "oss.save(key: string, value: string|number|nil) -> boolean saved", "Stores `value` under `key` in the pack's saved data (per zone and pack, kept across restarts); `nil` deletes."], ["oss", "oss.load", "oss.load(key: string) -> string|number|nil", "What was saved under `key`, with its type, or `nil`."], ["Drawing", "ui.panel", "ui.panel(x: number, y: number, w: number, h: number, opts?: oss.PanelOptions)", "."], ["Drawing", "ui.text", "ui.text(x: number, y: number, text: string, opts?: oss.TextOptions)", "."], ["Drawing", "ui.button", "ui.button(x: number, y: number, w: number, h: number, label: string, opts?: oss.ButtonOptions)", "."], ["Drawing", "ui.image", "ui.image(asset: string, x: number, y: number, w?: number, h?: number)", "Draws one of the pack's images by its pack path."], ["Drawing", "ui.rect", "ui.rect(x: number, y: number, w: number, h: number, opts?: oss.RectOptions)", "A rectangle, outlined (one unit wide, inside it) or filled."], ["Drawing", "ui.line", "ui.line(x1: number, y1: number, x2: number, y2: number, opts?: oss.LineOptions)", "A straight line, one unit wide."], ["Drawing", "ui.text_width", "ui.text_width(text: string) -> number", "The width `text` takes when drawn, in the context's units, with the client's own font."], ["Drawing", "ui.from_world", "ui.from_world(x: number, y: number) -> number x, number y", "Where world pixel (`x`, `y`) is on this context this frame."], ["timer", "timer.after", "timer.after(ms: number, fn: fun()) -> integer id", "Calls `fn` once, `ms` milliseconds of host time from now."], ["timer", "timer.every", "timer.every(ms: number, fn: fun()) -> integer id", "Calls `fn` every `ms` milliseconds of host time."], ["timer", "timer.cancel", "timer.cancel(id: integer) -> boolean", "Stops a timer, and returns whether it was active."]];

const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ------------------------------------------------------------------ data */
const KIND = { hud: 'HUD', sounds: 'Sounds', ship: 'Ship art', commands: 'Commands' };
const PACKS = [
  { id: 'example.kill-streak', name: 'Kill Streak', author: 'Open SubSpace contributors', line: "Counts your kills without dying: a banner and a rising tone from the second in a row. Type !streak in chat to see the arena's streaks.", kinds: ['hud', 'sounds'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 2, size: 15300, license: 'GPL-2.0-or-later', preset: 'streak', seed: 11 },
  { id: 'nova.flag-timer', name: 'Flag Timer', author: 'nova', line: 'Shows how long your team has held each flag.', kinds: ['hud'], state: 'ok', version: '1.2.0', updated: '2026-11-28', zones: 0, size: 4198, license: 'MIT', preset: 'flags', seed: 23 },
  { id: 'example.big-ship', name: 'Big Ship', author: 'Open SubSpace contributors', line: 'A larger ship sheet, drawn from code, for a zone to give a ship with SHIP_VISUAL: id 1, 56-pixel frames for a 28-pixel radius.', kinds: ['ship'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 1, size: 21598, license: 'GPL-2.0-or-later', preset: 'bigship', seed: 5 },
  { id: 'example.arena-clock', name: 'Arena Clock', author: 'Open SubSpace contributors', line: 'A small HUD panel: how long you have been in this arena, and how many players are in view.', kinds: ['hud'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 1, size: 1299, license: 'GPL-2.0-or-later', preset: 'clock', seed: 31 },
  { id: 'orbit.killfeed-plus', name: 'Killfeed Plus', author: 'orbit', line: 'Kill feed with weapon, bounty and streak.', kinds: ['hud'], state: 'ok', version: '2.0.1', updated: '2026-12-04', zones: 1, size: 10035, license: 'MIT', preset: 'feed', seed: 41 },
  { id: 'example.zone-commands', name: 'Zone Commands', author: 'Open SubSpace contributors', line: "The zone's commands in a panel on a key: browse them by category and read each one's help. Needs a zone that supports command discovery.", kinds: ['hud', 'commands'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 1, size: 2869, license: 'GPL-2.0-or-later', preset: 'commands', seed: 53 },
  { id: 'lumen.minimap-trails', name: 'Minimap Trails', author: 'lumen', line: 'Short trails behind teammates on the radar.', kinds: ['hud'], state: 'ok', version: '1.0.0', updated: '2026-11-16', zones: 1, size: 6861, license: 'MIT', preset: 'map', seed: 61 },
  { id: 'example.chimes', name: 'Chimes', author: 'Open SubSpace contributors', line: 'Plays a short tone when you enter an arena, when your ship changes and when a player comes into view.', kinds: ['sounds'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 1, size: 12218, license: 'GPL-2.0-or-later', preset: 'chimes', seed: 71 },
  { id: 'quill.duel-ladder', name: 'Duel Ladder', author: 'quill', line: '!challenge, !accept and a ladder panel.', kinds: ['commands', 'hud'], state: 'ok', version: '1.1.0', updated: '2026-11-21', zones: 1, size: 11878, license: 'GPL-2.0-or-later', preset: 'ladder', seed: 83 },
  { id: 'example.voice-menu', name: 'Voice Menu', author: 'Open SubSpace contributors', line: 'Open a menu, pick a clip, ask the zone to play it for the arena.', kinds: ['hud', 'commands'], state: 'ok', version: '1.0.0', updated: '2026-12-02', zones: 1, size: 6370, license: 'GPL-2.0-or-later', preset: 'menu', seed: 97 },
  { id: 'harbor.welcome-panel', name: 'Welcome Panel', author: 'harbor', line: "A zone's rules and links on first join.", kinds: ['hud'], state: 'ok', version: '1.3.2', updated: '2026-11-05', zones: 1, size: 2458, license: 'MIT', preset: 'welcome', seed: 103 },
  { id: 'kestrel.warbird-classic', name: 'Warbird Classic HD', author: 'kestrel', line: 'A redrawn Warbird sheet at 2×.', kinds: ['ship'], state: 'ok', version: '1.0.3', updated: '2026-11-12', zones: 0, size: 186368, license: 'CC-BY-4.0', preset: 'warbird', seed: 113 },
  { id: 'tarn.ball-cam', name: 'Ball Cam', author: 'tarn', line: 'Arrow to the ball in powerball arenas.', kinds: ['hud'], state: 'update', version: '0.4.0', updated: '2026-10-20', zones: 1, size: 3277, license: 'MIT', preset: 'ball', seed: 127 },
  { id: 'ember.retro-sounds', name: 'Retro Sounds', author: 'ember', line: 'The 1997 sound set, re-recorded.', kinds: ['sounds'], state: 'fail', version: '0.2.0', updated: '2026-11-30', zones: 0, size: 6186598, license: 'CC-BY-4.0', preset: 'wave', seed: 131 },
];
PACKS.forEach((p, i) => { p.order = i; });

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) { const k = b / 1024; return (k >= 100 ? Math.round(k) : k.toFixed(1)) + ' KiB'; }
  return (b / 1048576).toFixed(1) + ' MiB';
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(d) { const [, m, dd] = d.split('-').map(Number); return dd + ' ' + MONTHS[m - 1]; }

const SHIELD = '<svg viewBox="0 0 11 12" aria-hidden="true"><path d="M5.5 .6 10.2 2.3v3.4c0 2.9-2 4.9-4.7 5.8C2.8 10.6.8 8.6.8 5.7V2.3Z" fill="currentColor" opacity=".22"/><path d="M5.5 .6 10.2 2.3v3.4c0 2.9-2 4.9-4.7 5.8C2.8 10.6.8 8.6.8 5.7V2.3Z" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="m3.4 6 1.5 1.5 2.8-3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function badge(state, tag = 'span', href = '') {
  const h = href ? ` href="${href}"` : '';
  if (state === 'ok') return `<${tag} class="state state-ok"${h} title="Passed every check for API 1. Not a review of quality.">${SHIELD}Verified · API 1</${tag}>`;
  if (state === 'update') return `<${tag} class="state state-warn"${h} title="Passed for API 1; not yet checked against API 2.">Needs update for API 2</${tag}>`;
  return `<${tag} class="state state-fail"${h} title="This version failed a check and cannot be added to a zone.">Checks failed</${tag}>`;
}

/* ------------------------------------------------------------- the world */
const TILE = 16, WN = 128, WPX = TILE * WN;
const PERIOD = 60, W0 = TAU / PERIOD;
const C = {
  ground: '#05060A', wall: '#111724', wallHi: '#283350', wallLo: '#0A0E17',
  yellow: '#FFD447', blue: '#6FC3FF', ink: '#F1F3F7', muted: '#A0A8B8', faint: '#6E7789',
  panel: 'rgba(8,11,18,.88)', panelLine: '#263048', signal: '#D2F24A', ok: '#4FD1A0', warn: '#F5B94A', err: '#FF6B5E',
};
const FONT = { text: '"Inter Tight", system-ui, sans-serif', mono: '"JetBrains Mono", ui-monospace, monospace', display: '"Schibsted Grotesk", "Inter Tight", sans-serif' };

function pPath(t) {
  const a = W0 * t;
  return [
    WPX / 2 + 560 * Math.sin(a) + 210 * Math.sin(2 * a + 1.3),
    WPX / 2 + 400 * Math.sin(a + 0.6) + 170 * Math.sin(3 * a + 2.1),
  ];
}
const OTH = [
  { team: 'y', name: 'kestrel', lag: -2.4, R: [260, 180], k: [3, 2], ph: [0.2, 1.1] },
  { team: 'b', name: 'lumen', lag: 1.6, R: [150, 120], k: [2, 3], ph: [2.0, 0.4] },
  { team: 'y', name: 'orbit', lag: -4.2, R: [340, 220], k: [2, 4], ph: [1.4, 2.6] },
  { team: 'y', name: 'tarn', lag: 3.6, R: [300, 260], k: [4, 3], ph: [3.1, 0.9] },
  { team: 'b', name: 'quill', lag: -1.2, R: [200, 260], k: [5, 2], ph: [0.7, 2.2] },
  { team: 'y', name: 'ember', lag: 5.4, R: [380, 150], k: [3, 5], ph: [4.2, 1.7] },
  { team: 'b', name: 'harbor', lag: 2.8, R: [240, 320], k: [2, 2], ph: [5.0, 3.3] },
];
function oPath(k, t) {
  const o = OTH[k];
  const [x, y] = pPath(t - o.lag);
  return [x + o.R[0] * Math.sin(o.k[0] * W0 * t + o.ph[0]), y + o.R[1] * Math.cos(o.k[1] * W0 * t + o.ph[1])];
}
function heading(fn, t) {
  const a = fn(t - 0.04), b = fn(t + 0.04);
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

const WORLD = (() => {
  const g = new Uint8Array(WN * WN);
  const r = rng(1997);
  const set = (x, y, w, h) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g[mod(x + i, WN) + mod(y + j, WN) * WN] = 1; };
  for (let i = 0; i < 520; i++) {
    const x = (r() * WN) | 0, y = (r() * WN) | 0, s = r();
    const w = 2 + ((r() * 7) | 0), h = 1 + ((r() * 3) | 0);
    if (s < 0.4) set(x, y, w, h);
    else if (s < 0.7) { set(x, y, w + 2, 1); set(x, y, 1, h + 3); }
    else if (s < 0.85) set(x, y, 1, 3 + ((r() * 7) | 0));
    else { set(x, y, 2, 2); set(x + 4, y + 1, 2, 2); }
  }
  // keep every flight path clear of walls
  const clear = (px, py, rad) => {
    const ci = Math.floor(px / TILE), cj = Math.floor(py / TILE);
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) if (i * i + j * j <= rad * rad + 1) g[mod(ci + i, WN) + mod(cj + j, WN) * WN] = 0;
  };
  for (let t = 0; t < PERIOD; t += 0.05) {
    const p = pPath(t); clear(p[0], p[1], 2);
    for (let k = 0; k < OTH.length; k++) { const q = oPath(k, t); clear(q[0], q[1], 1); }
  }
  return g;
})();
const isWall = (x, y) => WORLD[mod(Math.floor(x / TILE), WN) + mod(Math.floor(y / TILE), WN) * WN] === 1;

const STARS = (() => {
  const r = rng(424242), S = 2048;
  const layers = [{ p: 0.15, n: 620, sz: 0.6 }, { p: 0.35, n: 400, sz: 1 }, { p: 0.6, n: 180, sz: 1.6 }];
  return layers.map((L) => {
    const buckets = [[], [], [], []];
    for (let i = 0; i < L.n; i++) buckets[(r() * 4) | 0].push(r() * S, r() * S);
    return { p: L.p, sz: L.sz, buckets: buckets.map((b) => Float32Array.from(b)), S };
  });
})();
const STAR_A = [0.35, 0.52, 0.7, 0.9];

/* ------------------------------------------------------------ simulation */
class Sim {
  constructor(seed, t0, hooks) {
    this.r = rng(seed); this.t = t0; this.t0 = t0; this.hooks = hooks || {};
    this.bullets = []; this.fx = []; this.hidden = new Array(OTH.length).fill(0);
    this.fire = OTH.map(() => t0 + this.r() * 1.4); this.pFire = t0 + 0.3;
    this.nextKill = t0 + 2.6; this.target = -1; this.streak = 2; this.ended = 0; this.pDead = 0; this.kills = [];
  }
  vis(k) { return this.t >= this.hidden[k]; }
  bullet(x, y, vx, vy, life, col, aimed) { this.bullets.push({ x, y, vx, vy, life, col, aimed }); }
  step(dt) {
    const t = (this.t += dt);
    const me = pPath(t), alive = t >= this.pDead;
    for (let k = 0; k < OTH.length; k++) {
      if (!this.vis(k) || t < this.fire[k]) continue;
      const p = oPath(k, t), h = heading((s) => oPath(k, s), t);
      this.bullet(p[0] + Math.cos(h) * 10, p[1] + Math.sin(h) * 10, Math.cos(h) * 420, Math.sin(h) * 420, 0.8, OTH[k].team === 'y' ? C.yellow : C.blue);
      this.fire[k] = t + 0.8 + this.r() * 1.6;
    }
    if (alive && t >= this.pFire) {
      const h = heading(pPath, t);
      this.bullet(me[0] + Math.cos(h) * 10, me[1] + Math.sin(h) * 10, Math.cos(h) * 460, Math.sin(h) * 460, 0.75, C.blue);
      this.pFire = t + 0.55;
    }
    if (alive && this.target < 0 && this.streak < 5 && t >= this.nextKill - 0.36) {
      let best = -1, bd = 1e9;
      const fut = pPath(this.nextKill);
      for (let k = 0; k < OTH.length; k++) {
        if (OTH[k].team !== 'y' || !this.vis(k) || this.hidden[k] > this.nextKill) continue;
        const q = oPath(k, this.nextKill), d = Math.hypot(q[0] - fut[0], q[1] - fut[1]);
        if (d < bd) { bd = d; best = k; }
      }
      if (best >= 0 && bd < 520) {
        this.target = best;
        const q = oPath(best, this.nextKill), span = this.nextKill - t;
        this.bullet(me[0], me[1], (q[0] - me[0]) / span, (q[1] - me[1]) / span, span, '#CFEAFF', true);
      } else this.nextKill += 1.2;
    }
    if (t >= this.nextKill) {
      if (this.streak >= 5 && alive) {
        this.burst(me[0], me[1], C.blue); this.pDead = t + 1.6; this.ended = this.streak; this.streak = 0;
        this.hooks.onStreak && this.hooks.onStreak(this);
        this.nextKill = t + 4.2;
      } else if (this.target >= 0) {
        const q = oPath(this.target, t);
        this.burst(q[0], q[1], C.yellow); this.hidden[this.target] = t + 2.6;
        this.kills.unshift({ t, k: this.target });
        this.streak++; if (this.streak >= 2) this.ended = 0;
        this.hooks.onStreak && this.hooks.onStreak(this);
        this.target = -1; this.nextKill = t + 5.6 + this.r() * 0.8;
        this.bullets = this.bullets.filter((b) => !b.aimed);
      } else if (!alive) { this.nextKill = t + 1; }
    }
    for (let k = 0; k < OTH.length; k++) {
      if (this.hidden[k] && Math.abs(t - this.hidden[k]) < dt * 0.6) { const q = oPath(k, t); this.fx.push({ x: q[0], y: q[1], age: 0, warp: true, col: OTH[k].team === 'y' ? C.yellow : C.blue }); }
    }
    for (const b of this.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (!b.aimed && isWall(b.x, b.y)) b.life = 0;
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    for (const f of this.fx) f.age += dt;
    this.fx = this.fx.filter((f) => f.age < 0.9);
  }
  burst(x, y, col) {
    const sp = [];
    for (let i = 0; i < 10; i++) { const a = this.r() * TAU, v = 50 + this.r() * 90; sp.push([Math.cos(a) * v, Math.sin(a) * v]); }
    this.fx.push({ x, y, age: 0, col, sp });
  }
  run(sec) { const n = Math.ceil(sec * 30); for (let i = 0; i < n; i++) this.step(1 / 30); return this; }
}

/* --------------------------------------------------------------- drawing */
const DART = [[0, -10], [2.4, -3.5], [3.2, 1], [8, 6.5], [8, 8.2], [3, 5.6], [1.6, 7.2], [-1.6, 7.2], [-3, 5.6], [-8, 8.2], [-8, 6.5], [-3.2, 1], [-2.4, -3.5]];
const HULL = [[0, -15], [3.2, -9], [4.2, -3], [10, 2], [13.5, 9], [12.5, 11.5], [5.5, 8.5], [4, 11.5], [-4, 11.5], [-5.5, 8.5], [-12.5, 11.5], [-13.5, 9], [-10, 2], [-4.2, -3], [-3.2, -9]];
const WARB = [[0, -12], [1.8, -6], [3.2, -1.5], [13.5, 4], [13.5, 6.5], [4.2, 5], [2.6, 9], [-2.6, 9], [-4.2, 5], [-13.5, 6.5], [-13.5, 4], [-3.2, -1.5], [-1.8, -6]];
function poly(ctx, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
function drawShip(ctx, x, y, ang, col, s = 1, img = null) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang + Math.PI / 2); ctx.scale(s, s);
  if (img) { ctx.drawImage(img, -12, -12, 24, 24); ctx.restore(); return; }
  ctx.globalAlpha = 0.35; ctx.fillStyle = col; ctx.fillRect(-0.9, 8.5, 1.8, 3); ctx.globalAlpha = 0.18; ctx.fillRect(-0.9, 12, 1.8, 3);
  ctx.globalAlpha = 1; poly(ctx, DART); ctx.fillStyle = col; ctx.fill();
  ctx.fillStyle = 'rgba(5,6,10,.55)'; poly(ctx, [[0, -5], [1.3, -1], [0, 1.5], [-1.3, -1]]); ctx.fill();
  ctx.restore();
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
function panel(ctx, x, y, w, h, u, line = C.panelLine) {
  rr(ctx, x, y, w, h, 5 * u); ctx.fillStyle = C.panel; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = line; ctx.stroke();
}
function txt(ctx, s, x, y, size, opt = {}) {
  ctx.font = `${opt.w || 500} ${size}px ${FONT[opt.f || 'text']}`;
  ctx.fillStyle = opt.c || C.ink; ctx.textAlign = opt.a || 'left'; ctx.textBaseline = opt.b || 'alphabetic';
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}
const mmss = (s) => { s = Math.max(0, Math.floor(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

function drawMinimap(ctx, x, y, size, sim, trails, u = 1) {
  ctx.save();
  rr(ctx, x, y, size, size, 8 * u); ctx.fillStyle = '#0B0E15'; ctx.fill(); ctx.clip();
  const me = pPath(sim.t), span = 1500, s = size / span;
  const ox = me[0] - span / 2, oy = me[1] - span / 2;
  ctx.fillStyle = '#26304A';
  const i0 = Math.floor(ox / TILE), j0 = Math.floor(oy / TILE), n = Math.ceil(span / TILE) + 1, ts = Math.max(1, TILE * s);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (WORLD[mod(i0 + i, WN) + mod(j0 + j, WN) * WN]) ctx.fillRect(x + ((i0 + i) * TILE - ox) * s, y + ((j0 + j) * TILE - oy) * s, ts, ts);
  }
  if (trails) {
    for (let k = 0; k < OTH.length; k++) {
      if (OTH[k].team !== 'b' || !sim.vis(k)) continue;
      for (let i = 1; i <= 10; i++) {
        const q = oPath(k, sim.t - i * 0.22);
        ctx.globalAlpha = 0.55 * (1 - i / 11); ctx.fillStyle = C.blue;
        ctx.fillRect(x + (q[0] - ox) * s - 1, y + (q[1] - oy) * s - 1, 2 * u, 2 * u);
      }
    }
    ctx.globalAlpha = 1;
  }
  for (let k = 0; k < OTH.length; k++) {
    if (!sim.vis(k)) continue;
    const q = oPath(k, sim.t);
    ctx.fillStyle = OTH[k].team === 'y' ? C.yellow : C.blue;
    ctx.fillRect(x + (q[0] - ox) * s - 1.5 * u, y + (q[1] - oy) * s - 1.5 * u, 3 * u, 3 * u);
  }
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x + size / 2 - 2 * u, y + size / 2 - 2 * u, 4 * u, 4 * u);
  ctx.restore();
  rr(ctx, x + 0.5, y + 0.5, size - 1, size - 1, 8 * u); ctx.strokeStyle = C.panelLine; ctx.lineWidth = 1; ctx.stroke();
}

/* the packs' effects, drawn into previews and stages */
const OVERLAY = {
  clock(ctx, w, h, v, sim, u) {
    const pw = 150 * u, ph = 56 * u, x = w - pw - 14 * u, y = 14 * u;
    panel(ctx, x, y, pw, ph, u);
    txt(ctx, 'IN ARENA', x + 12 * u, y + 18 * u, 8.5 * u, { w: 600, c: '#8C95A8' });
    txt(ctx, mmss(252 + sim.t - sim.t0), x + 12 * u, y + 44 * u, 19 * u, { f: 'mono', w: 500 });
    txt(ctx, `${v.inView} in view`, x + pw - 12 * u, y + 44 * u, 10.5 * u, { c: '#C8CEDA', a: 'right' });
  },
  streak(ctx, w, h, v, sim, u) {
    const sx = w * v.o.fx, sy = h * v.o.fy - 70 * u * v.o.zoom;
    const ended = sim.streak < 2 && sim.ended;
    const s = ended ? `Your streak ended at ${sim.ended}` : `${Math.max(2, sim.streak)} in a row`;
    ctx.font = `${ended ? 700 : 800} ${(ended ? 13 : 18) * u}px ${FONT.display}`;
    const tw = ctx.measureText(s).width, bw = tw + 26 * u, bh = 32 * u;
    const since = sim.kills.length ? sim.t - sim.kills[0].t : 9;
    const pop = since < 0.5 ? 1 + 0.16 * (1 - since / 0.5) : 1;
    ctx.save(); ctx.translate(sx, sy); ctx.scale(pop, pop);
    panel(ctx, -bw / 2, -bh / 2, bw, bh, u, ended ? C.panelLine : 'rgba(255,212,71,.42)');
    txt(ctx, s, 0, 1 * u, (ended ? 13 : 18) * u, { f: 'display', w: ended ? 700 : 800, c: ended ? '#C8CEDA' : '#FFE58A', a: 'center', b: 'middle' });
    ctx.restore();
  },
  map(ctx, w, h, v, sim, u) {
    const s = 118 * u; drawMinimap(ctx, w - s - 14 * u, h - s - 14 * u, s, sim, true, u);
  },
  flags(ctx, w, h, v, sim, u) {
    const pw = 176 * u, x = 14 * u, y = 14 * u, rows = [['1', 161, 'b'], ['2', 37, 'b'], ['3', 0, 'y']];
    panel(ctx, x, y, pw, 26 * u + rows.length * 22 * u, u);
    txt(ctx, 'FLAGS HELD', x + 12 * u, y + 18 * u, 8.5 * u, { w: 600, c: '#8C95A8' });
    rows.forEach(([n, base, team], i) => {
      const ry = y + 40 * u + i * 22 * u;
      ctx.fillStyle = team === 'b' ? C.blue : C.yellow;
      ctx.beginPath(); ctx.moveTo(x + 13 * u, ry - 9 * u); ctx.lineTo(x + 13 * u, ry + 1 * u); ctx.stroke();
      ctx.fillRect(x + 13 * u, ry - 9 * u, 7 * u, 5 * u);
      txt(ctx, `Flag ${n}`, x + 28 * u, ry, 11 * u, { w: 500 });
      txt(ctx, team === 'b' ? mmss(base + sim.t - sim.t0) : 'theirs', x + pw - 12 * u, ry, 11 * u, { f: team === 'b' ? 'mono' : 'text', c: team === 'b' ? C.ink : '#8C95A8', a: 'right' });
    });
  },
  feed(ctx, w, h, v, sim, u) {
    const lines = [['nova', 'b', 'bomb', 'kestrel', 'y', '+40'], ['orbit', 'y', 'gun', 'lumen', 'b', '+12'], ['quill', 'b', 'gun', 'tarn', 'y', '+25'], ['ember', 'y', 'mine', 'harbor', 'b', '+8']];
    const x = w - 14 * u; let y = 22 * u;
    lines.forEach((l, i) => {
      ctx.globalAlpha = 1 - i * 0.2;
      let cx = x;
      cx -= txt(ctx, l[5], cx, y, 10.5 * u, { f: 'mono', c: C.signal, a: 'right' }) + 10 * u;
      cx -= txt(ctx, l[3], cx, y, 11 * u, { w: 600, c: l[4] === 'y' ? C.yellow : C.blue, a: 'right' }) + 6 * u;
      cx -= txt(ctx, l[2], cx, y, 10 * u, { c: '#8C95A8', a: 'right' }) + 6 * u;
      txt(ctx, l[0], cx, y, 11 * u, { w: 600, c: l[1] === 'y' ? C.yellow : C.blue, a: 'right' });
      y += 18 * u;
    });
    ctx.globalAlpha = 1;
  },
  bigship(ctx, w, h, v, sim, u) { shipArt(ctx, w, h, sim, u, HULL, C.blue, '56 px frames · 28 px radius'); },
  warbird(ctx, w, h, v, sim, u) { shipArt(ctx, w, h, sim, u, WARB, C.yellow, '2× frames · 40 rotations'); },
  chimes(ctx, w, h, v, sim, u) { wave(ctx, w, h, sim, u, 'contact.wav', [[523, .12], [659, .12], [784, .3]]); },
  wave(ctx, w, h, v, sim, u) { wave(ctx, w, h, sim, u, 'loop.wav', [[220, .5], [330, .4], [196, .6]]); },
  menu(ctx, w, h, v, sim, u) {
    const x = 14 * u, y = h * 0.5 - 62 * u, pw = 168 * u;
    panel(ctx, x, y, pw, 112 * u, u);
    txt(ctx, 'VOICE', x + 12 * u, y + 19 * u, 8.5 * u, { w: 600, c: '#8C95A8' });
    ['Incoming', 'Need backup', 'Nice shot'].forEach((s, i) => {
      const ry = y + 30 * u + i * 25 * u, on = i === 2;
      if (on) { rr(ctx, x + 6 * u, ry, pw - 12 * u, 22 * u, 4 * u); ctx.fillStyle = '#1C2335'; ctx.fill(); }
      txt(ctx, String(i + 1), x + 14 * u, ry + 15 * u, 10.5 * u, { f: 'mono', c: on ? C.ink : '#8C95A8' });
      txt(ctx, s, x + 32 * u, ry + 15 * u, 11.5 * u, { w: on ? 600 : 500, c: on ? C.ink : '#C8CEDA' });
    });
    txt(ctx, 'quill played “Nice shot” for the arena', 14 * u, h - 16 * u, 10.5 * u, { c: '#C8CEDA' });
  },
  commands(ctx, w, h, v, sim, u) {
    const pw = Math.min(w - 28 * u, 300 * u), ph = 132 * u, x = w - pw - 14 * u, y = 14 * u;
    panel(ctx, x, y, pw, ph, u);
    const cats = ['Arena', 'Teams', 'Stats'];
    cats.forEach((c, i) => {
      const on = i === 0;
      if (on) { rr(ctx, x + 6 * u, y + 8 * u + i * 24 * u, 72 * u, 22 * u, 4 * u); ctx.fillStyle = '#1C2335'; ctx.fill(); }
      txt(ctx, c, x + 14 * u, y + 23 * u + i * 24 * u, 11 * u, { w: on ? 600 : 500, c: on ? C.ink : '#8C95A8' });
    });
    ctx.fillStyle = C.panelLine; ctx.fillRect(x + 86 * u, y + 8 * u, 1, ph - 16 * u);
    [['!spec', 'watch a player'], ['!teams', 'team sizes now'], ['!arena', 'list the arenas'], ['!rules', 'this zone’s rules']].forEach(([c, d], i) => {
      const ry = y + 23 * u + i * 26 * u;
      txt(ctx, c, x + 98 * u, ry, 11 * u, { f: 'mono', c: i === 0 ? C.ink : '#C8CEDA' });
      txt(ctx, d, x + 98 * u, ry + 11 * u, 9.5 * u, { c: '#8C95A8' });
    });
  },
  ball(ctx, w, h, v, sim, u) {
    const me = pPath(sim.t), a = sim.t * 0.15 + 0.6;
    const bx = me[0] + Math.cos(a) * 900, by = me[1] + Math.sin(a) * 520;
    const sx = w * v.o.fx, sy = h * v.o.fy, dx = bx - me[0], dy = by - me[1], ang = Math.atan2(dy, dx);
    const m = 34 * u, k = Math.min((w / 2 - m) / Math.abs(Math.cos(ang) || 1e-6), (h / 2 - m) / Math.abs(Math.sin(ang) || 1e-6));
    const ax = w / 2 + Math.cos(ang) * k, ay = h / 2 + Math.sin(ang) * k;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(14 * u, 0); ctx.lineTo(-6 * u, -9 * u); ctx.lineTo(-2 * u, 0); ctx.lineTo(-6 * u, 9 * u); ctx.closePath();
    ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.restore();
    const lx = clamp(ax - Math.cos(ang) * 40 * u, 40 * u, w - 40 * u), ly = clamp(ay - Math.sin(ang) * 30 * u, 20 * u, h - 14 * u);
    txt(ctx, `Ball · ${Math.round(Math.hypot(dx, dy) / TILE)} tiles`, lx, ly, 11 * u, { w: 600, a: 'center' });
    void sx; void sy;
  },
  ladder(ctx, w, h, v, sim, u) {
    const pw = 158 * u, x = w - pw - 14 * u, y = 14 * u, rows = [['orbit', 1840], ['quill', 1795], ['tarn', 1702], ['nova', 1688]];
    panel(ctx, x, y, pw, 28 * u + rows.length * 20 * u, u);
    txt(ctx, 'DUEL LADDER', x + 12 * u, y + 18 * u, 8.5 * u, { w: 600, c: '#8C95A8' });
    rows.forEach(([n, r], i) => {
      const ry = y + 40 * u + i * 20 * u;
      txt(ctx, String(i + 1), x + 12 * u, ry, 10.5 * u, { f: 'mono', c: '#8C95A8' });
      txt(ctx, n, x + 30 * u, ry, 11.5 * u, { w: 600 });
      txt(ctx, String(r), x + pw - 12 * u, ry, 10.5 * u, { f: 'mono', c: '#C8CEDA', a: 'right' });
    });
    txt(ctx, 'quill: !challenge orbit', 14 * u, h - 34 * u, 11 * u, { f: 'mono', c: C.blue });
    txt(ctx, 'orbit accepted. Duel starts in 10 s.', 14 * u, h - 16 * u, 11 * u, { c: '#C8CEDA' });
  },
  welcome(ctx, w, h, v, sim, u) {
    ctx.fillStyle = 'rgba(5,6,10,.45)'; ctx.fillRect(0, 0, w, h);
    const pw = Math.min(w - 40 * u, 280 * u), ph = 128 * u, x = (w - pw) / 2, y = (h - ph) / 2;
    panel(ctx, x, y, pw, ph, u, '#36405C');
    txt(ctx, 'Zone rules', x + 16 * u, y + 26 * u, 15 * u, { f: 'display', w: 800 });
    ['No base camping in the flag room', 'Teams of 10 at most', '!help lists the commands'].forEach((s, i) => {
      txt(ctx, String(i + 1), x + 16 * u, y + 50 * u + i * 19 * u, 10 * u, { f: 'mono', c: '#8C95A8' });
      txt(ctx, s, x + 32 * u, y + 50 * u + i * 19 * u, 11.5 * u, { c: '#D5DAE3' });
    });
    txt(ctx, 'Esc closes · !rules shows it again', x + 16 * u, y + ph - 12 * u, 9.5 * u, { c: '#8C95A8' });
  },
};
function shipArt(ctx, w, h, sim, u, shape, col, note) {
  ctx.fillStyle = 'rgba(5,6,10,.8)'; ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) / 46, ang = sim.t * 0.5;
  ctx.save(); ctx.translate(w / 2, h * 0.44); ctx.rotate(ang); ctx.scale(s, s);
  poly(ctx, shape); ctx.fillStyle = col === C.blue ? 'rgba(111,195,255,.16)' : 'rgba(255,212,71,.14)'; ctx.fill();
  ctx.lineWidth = 1.1 / s * 1.4; ctx.strokeStyle = col; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, 7); ctx.moveTo(-4, -2); ctx.lineTo(4, -2); ctx.globalAlpha = 0.5; ctx.stroke();
  ctx.globalAlpha = 1; ctx.beginPath(); ctx.ellipse(0, -6, 1.6, 3, 0, 0, TAU); ctx.fillStyle = col; ctx.fill();
  ctx.restore();
  const n = 10, fs = Math.min(26 * u, (w - 28 * u) / n - 4 * u), gx = (w - n * (fs + 4 * u)) / 2;
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.translate(gx + i * (fs + 4 * u) + fs / 2, h - 14 * u - fs / 2); ctx.rotate(i * TAU / n);
    const k = fs / 34; ctx.scale(k, k); poly(ctx, shape); ctx.fillStyle = col; ctx.globalAlpha = 0.75; ctx.fill(); ctx.restore();
  }
  ctx.globalAlpha = 1;
  txt(ctx, note, 14 * u, 22 * u, 10.5 * u, { c: '#C8CEDA' });
}
function wave(ctx, w, h, sim, u, name, notes) {
  const bh = 50 * u, y = h - bh - 12 * u, x = 12 * u, bw = w - 24 * u;
  panel(ctx, x, y, bw, bh, u);
  txt(ctx, name, x + 12 * u, y + 18 * u, 10 * u, { f: 'mono', c: '#C8CEDA' });
  const total = notes.reduce((a, n) => a + n[1], 0), cols = Math.floor((bw - 24 * u) / (3 * u));
  const play = ((sim.t * 0.45) % 1.3) / 1.0;
  for (let i = 0; i < cols; i++) {
    const f = i / cols; let acc = 0, amp = 0, fr = 0;
    for (const [hz, d] of notes) { const s = acc / total, e = (acc + d) / total; if (f >= s && f < e) { const k = (f - s) / (e - s); amp = Math.exp(-k * 3.2) * (k < 0.04 ? k / 0.04 : 1); fr = hz; } acc += d; }
    const a = amp * (0.55 + 0.45 * Math.abs(Math.sin(i * fr * 0.0021))) * (bh - 30 * u) / 2;
    ctx.fillStyle = f < play ? C.ink : '#3A4460';
    ctx.fillRect(x + 12 * u + i * 3 * u, y + 34 * u - a, 2 * u, Math.max(1, a * 2));
  }
}

/* ------------------------------------------------------------------ view */
const VIEWS = new Set();
class View {
  constructor(canvas, opts = {}) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.o = Object.assign({ fx: 0.5, fy: 0.55, zoom: 1, preset: null, seed: 7, t0: 14, warm: 3, names: true, live: false }, opts);
    this.sim = new Sim(this.o.seed, this.o.t0 + (this.o.seed % 17) * 3.1, opts.hooks).run(this.o.warm);
    this.live = this.o.live; this.onscreen = true; this.inView = 0; this.img = null;
    VIEWS.add(this);
    this.fit();
    new ResizeObserver(() => { this.fit(); this.draw(); }).observe(canvas);
    new IntersectionObserver((es) => { this.onscreen = es[es.length - 1].isIntersecting; if (this.onscreen) kick(); }, { threshold: 0 }).observe(canvas);
    this.draw();
  }
  fit() {
    const r = this.c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.dpr = d;
    const W = Math.round(this.w * d), H = Math.round(this.h * d);
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; }
  }
  setLive(on) { this.live = on && !RM; if (this.live) kick(); }
  draw() {
    const { ctx, w, h, dpr, sim } = this, z = this.o.zoom, t = sim.t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.ground; ctx.fillRect(0, 0, w, h);
    const me = pPath(t);
    for (const L of STARS) {
      const ox = -me[0] * L.p, oy = -me[1] * L.p;
      L.buckets.forEach((b, bi) => {
        ctx.fillStyle = `rgba(221,228,242,${STAR_A[bi]})`;
        for (let i = 0; i < b.length; i += 2) {
          const x = mod(b[i] + ox, L.S), y = mod(b[i + 1] + oy, L.S);
          if (x < w && y < h) ctx.fillRect(x, y, L.sz, L.sz);
          if (x + L.S < w && y < h) ctx.fillRect(x + L.S, y, L.sz, L.sz);
        }
      });
    }
    const cx = me[0] - (w * this.o.fx) / z, cy = me[1] - (h * this.o.fy) / z;
    ctx.save(); ctx.scale(z, z); ctx.translate(-cx, -cy);
    const i0 = Math.floor(cx / TILE), j0 = Math.floor(cy / TILE), i1 = Math.ceil((cx + w / z) / TILE), j1 = Math.ceil((cy + h / z) / TILE);
    const wall = (i, j) => WORLD[mod(i, WN) + mod(j, WN) * WN] === 1;
    ctx.fillStyle = C.wall;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (wall(i, j)) ctx.fillRect(i * TILE, j * TILE, TILE, TILE);
    ctx.fillStyle = C.wallHi;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!wall(i, j)) continue;
      if (!wall(i, j - 1)) ctx.fillRect(i * TILE, j * TILE, TILE, 1.5);
      if (!wall(i - 1, j)) ctx.fillRect(i * TILE, j * TILE, 1.5, TILE);
    }
    ctx.fillStyle = C.wallLo;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!wall(i, j)) continue;
      if (!wall(i, j + 1)) ctx.fillRect(i * TILE, j * TILE + TILE - 1.5, TILE, 1.5);
    }
    for (const b of sim.bullets) { ctx.fillStyle = b.col; ctx.fillRect(b.x - 1.25, b.y - 1.25, 2.5, 2.5); }
    let inView = 0;
    const names = [];
    for (let k = 0; k < OTH.length; k++) {
      if (!sim.vis(k)) continue;
      const q = oPath(k, t), col = OTH[k].team === 'y' ? C.yellow : C.blue;
      drawShip(ctx, q[0], q[1], heading((s) => oPath(k, s), t), col);
      const sx = (q[0] - cx) * z, sy = (q[1] - cy) * z;
      if (sx > -20 && sx < w + 20 && sy > -20 && sy < h + 20) { inView++; names.push([OTH[k].name, sx, sy, col]); }
    }
    if (t >= sim.pDead) drawShip(ctx, me[0], me[1], heading(pPath, t), C.blue, 1.1, this.img);
    for (const f of sim.fx) {
      const k = f.age / 0.9;
      if (f.warp) {
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(f.x, f.y, 18 * (1 - k) + 2, 0, TAU); ctx.stroke(); continue;
      }
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = '#FFF2C2'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(f.x, f.y, 4 + 20 * Math.sqrt(k), 0, TAU); ctx.stroke();
      ctx.fillStyle = f.col;
      for (const [vx, vy] of f.sp) ctx.fillRect(f.x + vx * f.age - 1, f.y + vy * f.age - 1, 2, 2);
      if (k < 0.25) { ctx.globalAlpha = 1 - k * 4; ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(f.x, f.y, 6 * (1 - k * 2), 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    this.inView = inView;
    if (this.o.names && w > 300) {
      for (const [n, sx, sy, col] of names) {
        ctx.globalAlpha = 0.7; txt(ctx, n, sx + 11, sy + 16, 10, { c: col }); ctx.globalAlpha = 1;
      }
    }
    if (this.o.preset && OVERLAY[this.o.preset]) {
      const u = clamp(w / 420, 0.9, 1.5);
      OVERLAY[this.o.preset](ctx, w, h, this, sim, u);
    }
    if (this.o.after) this.o.after(this);
  }
}
let raf = 0, last = 0;
function tick(now) {
  raf = 0;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  let any = false;
  if (!document.hidden) for (const v of VIEWS) if (v.live && v.onscreen) { v.sim.step(dt); v.draw(); any = true; }
  if (any) raf = requestAnimationFrame(tick);
}
function kick() { if (!raf && !RM) { last = performance.now(); raf = requestAnimationFrame(tick); } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const v of VIEWS) v.draw(); });

/* ----------------------------------------------------------------- sound */
let AC = null;
function tones(notes) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    let at = AC.currentTime + 0.02;
    for (const [hz, d] of notes) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'sine'; o.frequency.value = hz;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.22, at + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, at + d);
      o.connect(g).connect(AC.destination); o.start(at); o.stop(at + d + 0.02); at += d * 0.92;
    }
    return at - AC.currentTime;
  } catch (e) { return 0; }
}
const TONES = {
  chime: { label: 'Chime: three rising notes', n: [[523.25, .12], [659.25, .12], [783.99, .3]] },
  ding: { label: 'Ding: one bell note', n: [[880, .5]] },
  blip: { label: 'Blip: a short high blip', n: [[1760, .08]] },
  up: { label: 'Up: a rising step', n: [[300, .08], [520, .08], [800, .08], [1200, .14]] },
  down: { label: 'Down: a falling step', n: [[1200, .08], [800, .08], [520, .08], [300, .14]] },
};

/* ---------------------------------------------------------------- chrome */
function initChrome() {
  const btn = $('.menu-btn'), nav = $('#nav'), head = $('.site-head');
  if (btn && nav) {
    const set = (open) => {
      btn.setAttribute('aria-expanded', String(open)); nav.classList.toggle('open', open);
      head.classList.toggle('menu-open', open); btn.textContent = open ? 'Close' : 'Menu';
      document.documentElement.style.overflow = open ? 'hidden' : '';
    };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); btn.focus(); } });
    window.addEventListener('resize', () => { if (window.innerWidth > 760 && nav.classList.contains('open')) set(false); });
  }
  $$('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(b)));
  $$('[aria-disabled="true"]').forEach((b) => b.addEventListener('click', (e) => e.preventDefault()));
}
function copy(b) {
  const v = b.getAttribute('data-copy');
  const done = () => { const t = b.textContent; b.textContent = 'Copied'; b.classList.add('done'); setTimeout(() => { b.textContent = t; b.classList.remove('done'); }, 1600); };
  if (navigator.clipboard) navigator.clipboard.writeText(v).then(done, done);
  else { const ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* ignore */ } ta.remove(); done(); }
}

/* ------------------------------------------------------------------ home */
function initHome() {
  const cv = $('#game'); if (!cv) return;
  const banner = $('#hud-streak'), clock = $('#clock-time'), seen = $('#clock-seen'), mm = $('#minimap');
  const mctx = mm.getContext('2d');
  let lastSec = -1;
  const narrow = () => cv.getBoundingClientRect().width < 700;
  const v = new View(cv, {
    seed: 3, t0: 8, warm: 1.5, live: !RM, names: true, zoom: narrow() ? 1.2 : 1.45,
    fx: narrow() ? 0.5 : 0.68, fy: narrow() ? 0.55 : 0.56,
    hooks: {
      onStreak(sim) {
        if (sim.streak >= 2) { banner.textContent = `${sim.streak} in a row`; banner.classList.remove('ended'); }
        else if (sim.ended && sim.streak === 0) { banner.textContent = `Your streak ended at ${sim.ended}`; banner.classList.add('ended'); }
        else return;
        banner.classList.remove('flash'); void banner.offsetWidth; banner.classList.add('flash');
        leaders();
      },
    },
    after(view) {
      const r = mm.getBoundingClientRect(), d = view.dpr, W = Math.round(r.width * d);
      if (mm.width !== W) { mm.width = W; mm.height = W; }
      mctx.setTransform(d, 0, 0, d, 0, 0); mctx.clearRect(0, 0, r.width, r.width);
      drawMinimap(mctx, 0, 0, r.width, view.sim, true, r.width / 148);
      const s = Math.floor(view.sim.t - view.sim.t0);
      if (s !== lastSec) { lastSec = s; clock.textContent = mmss(252 + s); seen.textContent = `${view.inView} in view`; }
    },
  });
  if (RM) { v.sim.streak = 3; banner.textContent = '3 in a row'; v.draw(); }
  new ResizeObserver(() => { const n = narrow(); v.o.fx = n ? 0.5 : 0.68; v.o.fy = n ? 0.55 : 0.56; v.o.zoom = n ? 1.2 : 1.45; v.draw(); leaders(); }).observe(cv);
  const view = $('#hero-view'), svg = $('#leaders');
  function leaders() {
    if (!svg || getComputedStyle(svg).display === 'none') return;
    const V = view.getBoundingClientRect(); let out = '';
    $$('.callout', view).forEach((a) => {
      const tEl = document.getElementById(a.dataset.for); if (!tEl || getComputedStyle(a).display === 'none') return;
      const L = a.getBoundingClientRect(), T = tEl.getBoundingClientRect();
      const lc = L.left + L.width / 2 - V.left, ly = L.top + L.height / 2 - V.top, ty = T.top + T.height / 2 - V.top;
      let S, E;
      if (lc < T.left - V.left) { S = [L.right - V.left + 6, ly]; E = [T.left - V.left - 6, ty]; }
      else { S = [L.left - V.left - 6, ly]; E = [T.right - V.left + 6, ty]; }
      const dx = E[0] - S[0], dy = E[1] - S[1];
      const pts = Math.abs(dx) > Math.abs(dy) ? [S, [E[0] - Math.sign(dx) * Math.abs(dy), S[1]], E] : [S, E];
      out += `<polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}"/><circle cx="${E[0].toFixed(1)}" cy="${E[1].toFixed(1)}" r="2.5"/>`;
    });
    svg.innerHTML = out;
  }
  leaders();
  if (document.fonts) document.fonts.ready.then(leaders);
  window.addEventListener('resize', leaders);
  initStills();
}
function initStills() {
  $$('canvas[data-preset]').forEach((c) => {
    const p = PACKS.find((x) => x.preset === c.dataset.preset) || {};
    new View(c, { preset: c.dataset.preset, seed: p.seed || 9, zoom: 1.5, names: false, live: false });
  });
}

/* ------------------------------------------------------------------- hub */
function tileHTML(p, h = 'h2') {
  return `<a class="tile-a" href="pack.html"><div class="tile-media"><canvas aria-hidden="true"></canvas><span class="live">Live preview</span></div>
  <div class="tile-body"><div class="tile-title"><${h}>${esc(p.name)}</${h}><span class="ver">${p.version}</span></div>
  <p class="tile-line">${esc(p.line)}</p><div class="tile-state">${badge(p.state)}</div>
  <p class="tile-meta"><span>${p.kinds.map((k) => KIND[k]).join(' · ')}</span><span>${p.zones === 1 ? '1 zone' : p.zones + ' zones'}</span><span>${fmtSize(p.size)}</span><span>Updated ${fmtDate(p.updated)}</span></p>
  <p class="tile-by">by ${esc(p.author)} · ${p.license}</p></div></a>`;
}
function mountTile(li, p) {
  const v = new View($('canvas', li), { preset: p.preset, seed: p.seed, zoom: 1.5, names: false, live: false });
  const a = $('a', li);
  const on = () => v.setLive(true), off = () => v.setLive(false);
  a.addEventListener('mouseenter', on); a.addEventListener('mouseleave', off);
  a.addEventListener('focus', on); a.addEventListener('blur', off);
  return v;
}
function initHomeTiles() {
  const ul = $('#home-tiles'); if (!ul) return;
  ['example.kill-streak', 'nova.flag-timer', 'example.big-ship'].forEach((id) => {
    const p = PACKS.find((x) => x.id === id), li = document.createElement('li');
    li.innerHTML = tileHTML(p, 'h3'); ul.appendChild(li);
    new View($('canvas', li), { preset: p.preset, seed: p.seed, zoom: 1.5, names: false, live: false });
  });
}
function initHub() {
  const grid = $('#grid'); if (!grid) return;
  const q = $('#q'), count = $('#count'), empty = $('#empty'), clr = $('#q-clear');
  const items = PACKS.map((p) => {
    const li = document.createElement('li'); li.className = p.state === 'fail' ? 'is-failed' : '';
    li.innerHTML = tileHTML(p); grid.appendChild(li); mountTile(li, p);
    return { p, li, hay: [p.name, p.id, p.author, p.line].join(' ').toLowerCase() };
  });
  const kinds = new Set();
  const segs = $$('.seg button');
  segs.forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.kind;
    if (k === 'all') kinds.clear(); else if (kinds.has(k)) kinds.delete(k); else kinds.add(k);
    segs.forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.kind === 'all' ? kinds.size === 0 : kinds.has(s.dataset.kind))));
    apply();
  }));
  ['#f-api', '#f-verified', '#f-sort'].forEach((s) => $(s).addEventListener('change', apply));
  q.addEventListener('input', apply);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { q.value = ''; apply(); }
    if (e.key === 'Enter') { const first = items.find((i) => !i.li.hidden); if (first) location.href = 'pack.html'; }
  });
  clr.addEventListener('click', () => { q.value = ''; apply(); q.focus(); });
  $('#empty-clear').addEventListener('click', () => {
    q.value = ''; kinds.clear(); $('#f-api').value = ''; $('#f-verified').checked = false;
    segs.forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.kind === 'all'))); apply(); q.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== q && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); q.select(); }
  });
  function apply() {
    const s = q.value.trim().toLowerCase(), api = $('#f-api').value, ver = $('#f-verified').checked, sort = $('#f-sort').value;
    clr.hidden = !s;
    let shown = items.filter((i) => {
      if (s && !s.split(/\s+/).every((w) => i.hay.includes(w))) return false;
      if (kinds.size && !i.p.kinds.some((k) => kinds.has(k))) return false;
      if (api === '2') return false;
      if (ver && i.p.state !== 'ok') return false;
      return true;
    });
    const score = (i) => (s ? (i.p.name.toLowerCase().startsWith(s) ? 0 : i.p.name.toLowerCase().includes(s) ? 1 : 2) : 0);
    if (sort === 'updated') shown.sort((a, b) => b.p.updated.localeCompare(a.p.updated) || a.p.order - b.p.order);
    else if (sort === 'zones') shown.sort((a, b) => b.p.zones - a.p.zones || a.p.order - b.p.order);
    else shown.sort((a, b) => score(a) - score(b) || a.p.order - b.p.order);
    items.forEach((i) => { i.li.hidden = true; });
    shown.forEach((i) => { i.li.hidden = false; grid.appendChild(i.li); });
    const n = shown.length, filtered = s || kinds.size || api || ver;
    count.innerHTML = filtered ? `<b>${n}</b> of ${items.length} packs` : `<b>${items.length}</b> packs`;
    empty.hidden = n > 0;
    if (!n) {
      $('#empty-title').textContent = api === '2' && !s ? 'No packs are Verified for API 2 yet.' : s ? `No packs match “${q.value.trim()}”.` : 'No packs match these filters.';
    }
  }
  apply();
}

/* ------------------------------------------------------------------ pack */
function initPack() {
  const cv = $('#stage'); if (!cv) return;
  const v = new View(cv, { preset: 'streak', seed: 19, t0: 30, warm: 2, live: !RM, fx: 0.5, fy: 0.6, zoom: 1.25, names: true });
  if (RM) { v.sim.streak = 3; v.draw(); }
  const hear = $('#hear');
  hear.addEventListener('click', () => {
    hear.setAttribute('aria-pressed', 'true');
    const n = Math.max(2, Math.min(4, v.sim.streak));
    const d = tones([[523.25 * Math.pow(1.122, n - 2), .1], [659.25 * Math.pow(1.122, n - 2), .1], [783.99 * Math.pow(1.122, n - 2), .26]]);
    setTimeout(() => hear.setAttribute('aria-pressed', 'false'), Math.max(300, d * 1000));
  });
  const bar = $('#stickybar'), title = $('#title-row');
  new IntersectionObserver(([e]) => bar.classList.toggle('on', !e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 }).observe(title);
  const tabs = $$('.tabs a'), secs = tabs.map((a) => document.getElementById(a.hash.slice(1)));
  const spy = () => {
    let cur = 0; const y = 180;
    secs.forEach((s, i) => { if (s.getBoundingClientRect().top <= y) cur = i; });
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) cur = secs.length - 1;
    tabs.forEach((a, i) => a.setAttribute('aria-current', String(i === cur)));
  };
  window.addEventListener('scroll', spy, { passive: true }); spy();
}

/* --------------------------------------------------------------- publish */
const RUNS = {
  pass: {
    id: 'nova.flag-timer', version: '1.3.0', file: 'flag-timer-1.3.0.zip', size: '4.3 KiB', hash: '7c41e0b29d6a1f5c3e8b04a7d2c9e61f08b35a4d7e2c19f6b0a83d5e4c7a9d35f18', preset: 'flags',
    rows: [
      ['pass', 'Manifest', '11 fields valid, API 1', 'name, pack_id, version, api_version, description, authors, license, homepage, files, sounds, scripts'],
      ['pass', 'Files and hashes', '3 files, every SHA-256 matches', ['scripts/main.lua|2f9c…a10e', 'scripts/flags.lua|b71d…04c2', 'assets/flag.png|e5a0…9b17']],
      ['pass', 'Content hash', '<code>7c41e0b2…a9d35f18</code>', 'The identity a zone pins: the same bytes always give this hash.'],
      ['pass', 'Scripts (LuaLS, API 1 stubs)', '0 errors, 0 warnings', '2 scripts, 214 lines, checked against lua-client-api 0.6.0.'],
      ['pass', 'Headless run', 'Loaded in 27 ms, 0 errors, within budget', 'on_load 3 ms · on_tick 0.2 ms peak · on_draw_hud 0.4 ms peak'],
      ['pass', 'Limits', '4.3 KiB of 4 MiB, 3 of 256 files, types allowed', 'Unpacked 9.1 KiB of 16 MiB. Largest script 6.2 KiB of 256 KiB.'],
    ],
  },
  fail: {
    id: 'ember.retro-sounds', version: '0.3.0', file: 'retro-sounds-0.3.0.zip', size: '5.9 MiB', hash: 'e03b5c91f2a84d67c0e9b13a5f7d28e64c1a9b0d3e5f7a2c8b6d4e0f2a1c44d07a2c', preset: null,
    rows: [
      ['pass', 'Manifest', '10 fields valid, API 1', 'name, pack_id, version, api_version, description, authors, license, files, sounds, scripts'],
      ['pass', 'Files and hashes', '9 files, every SHA-256 matches', ['scripts/main.lua|8a3e…77f0', 'sounds/loop.wav|c4d1…2e9b', 'sounds/gun.wav|19ab…f3c0', '…and 6 more sounds|']],
      ['pass', 'Content hash', '<code>e03b5c91…44d07a2c</code>', 'The identity a zone would pin.'],
      ['warn', 'Scripts (LuaLS, API 1 stubs)', '<code>oss.hud_txt</code> is not part of API 1 (did you mean <code>oss.hud_text</code>?)', 'Line 14 of <code>scripts/main.lua</code>. Rename the call; the pack loads, but that text will not show.'],
      ['pass', 'Headless run', 'Loaded in 33 ms, 0 errors, within budget', 'on_load 4 ms · on_tick 0.1 ms peak'],
      ['fail', 'Limits', '<code>sounds/loop.wav</code> is 1.4 MiB, over the 512 KiB sound limit', 'Shorten the loop, or save it as 8-bit mono at 22050 Hz, then drop the zip again.'],
    ],
  },
};
const ICON_OK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m3 7.4 2.6 2.6L11 4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_WARN = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.8 13 12H1Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7 5.6v3M7 10.3v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const ICON_FAIL = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m4.9 4.9 4.2 4.2M9.1 4.9 4.9 9.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const TW = '<svg class="tw" viewBox="0 0 14 14" aria-hidden="true"><path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function chkRow(state, name, msg, det) {
  const mk = { pass: ICON_OK, warn: ICON_WARN, fail: ICON_FAIL, wait: '<span class="dot-wait"></span>', run: '<span class="spin"></span>' }[state];
  const word = { pass: 'Passed', warn: 'Warning', fail: 'Failed', wait: 'Waiting', run: 'Checking' }[state];
  let d = '';
  if (Array.isArray(det)) d = `<ul class="det-files">${det.map((f) => { const [a, b] = f.split('|'); return `<li><span>${a}</span><span>${b}</span></li>`; }).join('')}</ul>`;
  else if (det) d = state === 'warn' || state === 'fail' ? `<p class="fix"><b>Fix:</b> ${det}</p>` : `<p>${det}</p>`;
  const open = state === 'warn' || state === 'fail' ? ' open' : '';
  return `<details class="chk ${state}"${open}><summary><span class="mk">${mk}</span><span class="nm">${name}</span><span class="msg">${msg}</span><span class="st">${word}</span>${TW}</summary><div class="det">${d || '<p>Runs when the check before it passes.</p>'}</div></details>`;
}
function initPublish() {
  const drop = $('#drop'); if (!drop) return;
  const paneDrop = $('#pane-drop'), paneRun = $('#pane-run'), list = $('#run-checks'), verdict = $('#verdict'), summary = $('#summary');
  const ph = $('#ph'), phText = $('#ph-text'), fileIn = $('#zip');
  const steps = $$('.step'), lines = $$('.step-line');
  let view = null, timer = 0, run = null;
  const setStep = (n) => {
    steps.forEach((s, i) => { s.classList.toggle('on', i === n); s.classList.toggle('done', i < n); const b = $('.b', s); b.innerHTML = i < n ? ICON_OK : String(i + 1); });
    lines.forEach((l, i) => l.classList.toggle('full', i < n));
  };
  const swap = (from, to) => { from.classList.add('fade'); setTimeout(() => { from.hidden = true; from.classList.remove('fade'); to.hidden = false; to.classList.add('fade'); requestAnimationFrame(() => requestAnimationFrame(() => to.classList.remove('fade'))); }, RM ? 0 : 180); };
  function render(states) {
    list.innerHTML = run.rows.map((r, i) => chkRow(states[i], r[1], states[i] === 'wait' ? 'Waiting' : states[i] === 'run' ? 'Checking…' : r[2], states[i] === 'wait' || states[i] === 'run' ? '' : r[3])).join('');
  }
  function start(kind, fname, instant) {
    clearTimeout(timer); run = RUNS[kind];
    $('#run-file').innerHTML = `<code>${esc(fname || run.file)}</code><span>${run.size}</span>`;
    $('#run-id').textContent = `${run.id} ${run.version}`;
    summary.hidden = true; verdict.textContent = ''; verdict.className = 'verdict';
    ph.classList.remove('gone'); phText.textContent = 'The preview appears when the headless run passes.'; $('.spin', ph).hidden = false;
    if (view) view.setLive(false);
    setStep(1);
    if (!paneRun.hidden) { /* already showing */ } else swap(paneDrop, paneRun);
    const states = run.rows.map(() => 'wait');
    const delays = [420, 520, 380, 900, 760, 450];
    let i = 0;
    const finishRow = () => {
      states[i] = run.rows[i][0];
      if (run.rows[i][1] === 'Headless run' && kind === 'pass') showPreview();
      i++; next();
    };
    const next = () => {
      if (i >= states.length) { render(states); return done(); }
      states[i] = 'run'; render(states);
      if (instant || RM) { finishRow(); return; }
      timer = setTimeout(finishRow, delays[i]);
    };
    if (kind === 'pass' && !instant && !RM) { for (; i < 3; i++) states[i] = 'pass'; }
    next();
  }
  function showPreview() {
    ph.classList.add('gone');
    if (!view) view = new View($('#run-canvas'), { preset: run.preset, seed: 23, t0: 40, warm: 2, live: !RM, fx: 0.5, fy: 0.58, zoom: 1.1 });
    else { view.o.preset = run.preset; view.setLive(true); view.draw(); }
  }
  function done() {
    const failed = run.rows.some((r) => r[0] === 'fail'), warned = run.rows.filter((r) => r[0] === 'warn').length;
    if (failed) {
      verdict.className = 'verdict bad';
      verdict.textContent = `1 check failed${warned ? ' and 1 warned' : ''}, so ${run.version} can't be published. Fix it and drop the zip again.`;
      phText.textContent = 'Not shown: fix the failed check first.'; $('.spin', ph).hidden = true;
      $('#again').hidden = false;
    } else {
      verdict.className = 'verdict ok'; verdict.textContent = 'Every check passed. This version will show Verified · API 1.';
      setStep(2); summary.hidden = false; $('#again').hidden = true;
      $('#s-name').textContent = 'Flag Timer'; $('#publish').textContent = `Publish ${run.version}`; $('#publish').disabled = false;
    }
  }
  const choose = () => fileIn.click();
  drop.addEventListener('click', (e) => { if (!e.target.closest('button,label,a')) choose(); });
  drop.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === drop) { e.preventDefault(); choose(); } });
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; start(f && /retro/i.test(f.name) ? 'fail' : 'pass', f && f.name); });
  fileIn.addEventListener('change', () => { const f = fileIn.files[0]; if (f) start(/retro/i.test(f.name) ? 'fail' : 'pass', f.name); fileIn.value = ''; });
  $('#sample').addEventListener('click', () => start('pass'));
  $('#failing').addEventListener('click', () => start('fail'));
  $('#again').addEventListener('click', () => { clearTimeout(timer); if (view) view.setLive(false); setStep(0); swap(paneRun, paneDrop); });
  $('#publish').addEventListener('click', () => {
    const b = $('#publish'); b.disabled = true; b.textContent = 'Published';
    $('#published').hidden = false;
  });
  const h = location.hash;
  if (h === '#run') start('pass');
  else if (h === '#done') start('pass', null, true);
  else if (h === '#fail') start('fail', null, true);
  else setStep(0);
}

/* ---------------------------------------------------------------- create */
function initCreate() {
  const root = $('#creator'); if (!root) return;
  const tabs = $$('.ctabs button'), panels = $$('.cpanel');
  tabs.forEach((b) => b.addEventListener('click', () => {
    tabs.forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    panels.forEach((p) => { p.hidden = p.id !== b.getAttribute('aria-controls'); });
  }));
  root.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click(); }
  });
  const stage = new View($('#c-stage'), { seed: 17, t0: 20, warm: 2, live: !RM, fx: 0.5, fy: 0.55, zoom: 1.35, names: true });
  // fields
  const F = (id) => $('#f-' + id);
  const files = [{ p: 'scripts/main.lua', n: 0 }];
  const sounds = [];
  const LIM = 4194304;
  const ed = $('#script'), gut = $('#gutter');
  function problems() {
    const out = [];
    const name = F('name').value.trim(), id = F('id').value.trim(), ver = F('version').value.trim(), desc = F('desc').value.trim();
    const msg = (k, m) => { const f = F(k).closest('.field'); f.classList.toggle('bad', !!m); $('.err', f).textContent = m || ''; if (m) out.push(m); };
    msg('name', name ? '' : 'Give the pack a name.');
    msg('id', !id ? 'Give the pack an id, like myzone.kill-counter.' : /^[a-z0-9._-]{1,64}$/.test(id) ? '' : 'Pack ids use lowercase letters, digits, ".", "_" and "-".');
    msg('version', /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(ver) ? '' : `"${ver || ' '}" is not a version like 1.0.0.`);
    msg('desc', desc ? '' : 'Say what the pack does in a sentence.');
    const w = scriptWarnings(); w.forEach((x) => out.push(x));
    return out;
  }
  function scriptWarnings() {
    const known = new Set(API.map((e) => e[1])), out = [];
    ed.value.split('\n').forEach((ln, i) => {
      const code = ln.replace(/--.*$/, '').replace(/"[^"]*"/g, '');
      for (const m of code.matchAll(/\b(oss\.[a-z_]+|timer\.[a-z_]+)\b/g)) {
        if (!known.has(m[1])) {
          const near = [...known].find((k) => k.startsWith(m[1].slice(0, m[1].length - 2)));
          out.push(`Line ${i + 1}: ${m[1]} is not in the API${near ? `; did you mean ${near}?` : '.'}`);
        }
      }
      const hk = code.match(/^\s*function\s+(on_[a-z_]+)/);
      if (hk && !known.has(hk[1])) out.push(`Line ${i + 1}: ${hk[1]} is not a hook the client calls.`);
    });
    return out;
  }
  function bytes() { return new TextEncoder().encode(ed.value).length; }
  function update() {
    files[0].n = bytes();
    const list = problems();
    const st = $('#c-status');
    st.textContent = list.length ? (list.length === 1 ? '1 problem' : `${list.length} problems`) : 'Ready to build';
    st.className = 'status ' + (list.length ? 'bad' : 'good');
    $('#c-problems').innerHTML = list.length ? list.map((p) => `<li>${esc(p)}</li>`).join('') : '<li class="none">No problems. The pack is valid for API 1.</li>';
    $('#c-pcount').textContent = list.length ? `${list.length} to fix` : 'none';
    const total = files.reduce((a, f) => a + f.n, 0) + sounds.reduce((a, s) => a + s.n, 0) + 420;
    const nfiles = files.length + sounds.length + 1;
    $('#c-size').textContent = `${fmtSize(total)} of 4 MiB`; $('#c-files').textContent = `${nfiles} of 256 files`;
    $('#c-bar').style.width = Math.max(1, (total / LIM) * 100) + '%';
    $('#t-files').textContent = nfiles; $('#t-sounds').textContent = sounds.length || '';
    const sw = scriptWarnings();
    const ts = $('#t-scripts'); ts.textContent = sw.length ? sw.length : 'OK'; ts.className = 'c ' + (sw.length ? 'warn' : 'ok');
    const td = $('#t-details'), dp = list.length - sw.length; td.textContent = dp ? dp : 'OK'; td.className = 'c ' + (dp ? 'warn' : 'ok');
    $('#warns').innerHTML = sw.length ? sw.map((x) => `<li>${esc(x)}</li>`).join('') : '<li class="okk">Every hook and function is in API 1.</li>';
    $('#ed-size').textContent = fmtSize(bytes()) + ' of 256 KiB';
    $('#build').disabled = list.length > 0;
    renderFiles();
  }
  function renderFiles() {
    const rows = [['manifest.toml', 420, 'made when you build']].concat(files.map((f) => [f.p, f.n, ''])).concat(sounds.map((s) => [s.p, s.n, '']));
    $('#c-filelist').innerHTML = rows.map(([p, n, note]) => `<tr><td class="mono">${esc(p)}</td><td class="muted">${note || fmtSize(n)}</td><td></td></tr>`).join('');
  }
  function gutter() { const n = ed.value.split('\n').length; gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
  ed.addEventListener('input', () => { gutter(); update(); });
  ed.addEventListener('scroll', () => { gut.scrollTop = ed.scrollTop; });
  ed.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const s = ed.selectionStart; ed.setRangeText('  ', s, ed.selectionEnd, 'end'); gutter(); update(); } });
  ['name', 'id', 'version', 'desc', 'authors', 'license'].forEach((k) => F(k).addEventListener('input', update));
  // api list
  const apiList = $('#api-list');
  function renderApi(f = '') {
    const s = f.trim().toLowerCase();
    const items = API.filter((e) => !s || (e[1] + ' ' + e[3]).toLowerCase().includes(s));
    apiList.innerHTML = items.length ? items.map((e) => `<button type="button" class="api-item" data-ins="${esc(e[1])}"><span class="g">${esc(e[0])}</span><code>${esc(e[2])}</code><span>${esc(e[3].replace(/`/g, ''))}</span></button>`).join('') : '<p class="api-item"><span>Nothing matches.</span></p>';
  }
  apiList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ins]'); if (!b) return;
    const s = ed.selectionStart; ed.focus(); ed.setRangeText(b.dataset.ins, s, ed.selectionEnd, 'end'); gutter(); update();
  });
  $('#api-filter').addEventListener('input', (e) => renderApi(e.target.value));
  renderApi();
  // add files
  $('#add-files').addEventListener('change', (e) => {
    const folder = $('#folder').value;
    for (const f of e.target.files) {
      const p = `${folder}/${f.name.toLowerCase().replace(/\s+/g, '-')}`;
      (folder === 'sounds' ? sounds : files).push({ p, n: f.size });
    }
    e.target.value = ''; update(); renderSounds();
  });
  // ship sheet
  $('#sheet-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => {
      stage.img = img; stage.draw(); $('#ship-tag').textContent = `Your ship: ${f.name}`;
      const fc = $('#frames'), r = fc.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
      fc.width = r.width * d; fc.height = r.height * d; const x = fc.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0);
      const n = 10, s = Math.min(r.height - 24, (r.width - 24) / n - 6);
      for (let i = 0; i < n; i++) { x.save(); x.translate(12 + i * (s + 6) + s / 2, r.height / 2); x.rotate(i * TAU / 40); x.drawImage(img, -s / 2, -s / 2, s, s); x.restore(); }
      $('#frames-note').hidden = true; fc.hidden = false;
      files.push({ p: `assets/${f.name.toLowerCase().replace(/\s+/g, '-')}`, n: f.size }); update();
    };
    img.src = URL.createObjectURL(f);
  });
  // sounds
  const tk = $('#tone-kind');
  tk.innerHTML = Object.entries(TONES).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
  $('#tone-play').addEventListener('click', () => tones(TONES[tk.value].n));
  $('#tone-add').addEventListener('click', () => {
    const name = ($('#tone-name').value.trim() || tk.value).toLowerCase().replace(/\.wav$/, '').replace(/[^a-z0-9._-]+/g, '-');
    const dur = TONES[tk.value].n.reduce((a, n) => a + n[1], 0);
    sounds.push({ p: `sounds/${name}.wav`, n: Math.round(44 + dur * 22050) }); $('#tone-name').value = ''; renderSounds(); update();
  });
  function renderSounds() {
    $('#snd-list').innerHTML = sounds.length ? sounds.map((s) => `<li><code>${esc(s.p)}</code><span>${fmtSize(s.n)}</span></li>`).join('') : '<li><span>No sounds in the pack yet.</span></li>';
  }
  // build
  $('#build').addEventListener('click', async () => {
    const m = `name = "${F('name').value.trim()}"\npack_id = "${F('id').value.trim()}"\nversion = "${F('version').value.trim()}"\napi_version = 1\ndescription = "${F('desc').value.trim()}"\nauthors = [${F('authors').value.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `"${a}"`).join(', ')}]\nlicense = "${F('license').value.trim()}"\n`;
    let hex = '';
    try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(m + ed.value)); hex = Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch (e) { hex = '0'.repeat(64); }
    $('#b-hash').textContent = hex.slice(0, 8) + '…' + hex.slice(-8); $('#b-copy').setAttribute('data-copy', hex);
    $('#b-size').textContent = $('#c-size').textContent.replace(' of 4 MiB', '');
    $('#b-manifest').innerHTML = esc(m).replace(/^(\w+)/gm, '<span class="tk-k">$1</span>').replace(/(&quot;[^&]*&quot;)/g, '<span class="tk-s">$1</span>').replace(/= (\d+)/g, '= <span class="tk-n">$1</span>');
    $('#build-out').hidden = false;
    tabs.find((t) => t.getAttribute('aria-controls') === 'p-build').click();
  });
  gutter(); renderSounds(); update();
}

document.addEventListener('DOMContentLoaded', () => {
  initChrome(); initHome(); initHomeTiles(); initHub(); initPack(); initPublish(); initCreate();
  if (!$('#game')) initStills();
});
})();
