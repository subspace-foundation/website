/* Open SubSpace — Concept C "Index". One script for every page: each part runs only if its elements exist. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const mod = (a, n) => ((a % n) + n) % n;
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

  /* ---------------------------------------------------------------- Data */
  const ICONS = {
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.8l8.6 3.2v6.3c0 5.4-3.7 9.4-8.6 11-4.9-1.6-8.6-5.6-8.6-11V5z"/><path d="M7.6 12.2l3 3 5.8-6" fill="none" stroke="#E3F2EA" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chev: '<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    arrow: '<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    dl: '<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  function fakeHash(s) {
    let h = 2166136261 >>> 0, out = '';
    for (let k = 0; k < 8; k++) {
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + k * 31; h = Math.imul(h, 16777619) >>> 0; }
      out += h.toString(16).padStart(8, '0');
    }
    return out;
  }

  const OSC = 'Open SubSpace contributors';
  const PACKS = [
    { id: 'example.kill-streak', name: 'Kill Streak', line: 'Counts your kills without dying: a banner and a rising tone from the second in a row. Type !streak in chat to see the arena’s streaks.', kinds: ['HUD', 'Sounds'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 2, size: 15300, lic: 'GPL-2.0-or-later', author: OSC, hash: '1de9a4d6f7a768d216b737a61fc520c9581c984effe1296f85ff3f9038393a7e', files: 'scripts/main.lua, 3 sounds', zip: true },
    { id: 'example.arena-clock', name: 'Arena Clock', line: 'A small HUD panel: how long you have been in this arena, and how many players are in view.', kinds: ['HUD'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 1, size: 1299, lic: 'GPL-2.0-or-later', author: OSC, hash: 'a4fbd9fdc2dbc44022ebaeadb3025a58b7555eb7b52d79760505b1e41c4a21ba', files: 'scripts/main.lua', zip: true },
    { id: 'example.big-ship', name: 'Big Ship', line: 'A larger ship sheet, drawn from code, for a zone to give a ship with SHIP_VISUAL: id 1, 56-pixel frames for a 28-pixel radius.', kinds: ['Ship art'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 1, size: 21598, lic: 'GPL-2.0-or-later', author: OSC, hash: 'ca081921b7af909b87b43a91469e163faa42cd0a34620bb50eb1bb5af5d0e52d', files: '1 ship sheet', zip: true },
    { id: 'example.chimes', name: 'Chimes', line: 'Plays a short tone when you enter an arena, when your ship changes and when a player comes into view.', kinds: ['Sounds'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 1, size: 12218, lic: 'GPL-2.0-or-later', author: OSC, hash: 'e19145ece77f17f40b266deade950190cfecb2e2a51a2e848207900a73650c8c', files: 'scripts/main.lua, 3 sounds', zip: true },
    { id: 'example.voice-menu', name: 'Voice Menu', line: 'Open a menu, pick a clip, ask the zone to play it for the arena.', kinds: ['HUD', 'Commands'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 1, size: 6370, lic: 'GPL-2.0-or-later', author: OSC, hash: '3948b4939a6787ccf7b11f19b5022bdc174db387e8c436f910aaa55ae6417e1a', files: 'scripts/main.lua, 3 sounds', zip: true },
    { id: 'example.zone-commands', name: 'Zone Commands', line: 'The zone’s commands in a panel on a key: browse them by category and read each one’s help. Needs a zone that supports command discovery.', kinds: ['HUD', 'Commands'], state: 'ok', ver: '1.0.0', upd: '2026-12-02', zones: 1, size: 2869, lic: 'GPL-2.0-or-later', author: OSC, hash: '751b8331799e15a58bdfe7c5fdad43eb130b77aee668be02d79c1bd2650f1d84', files: 'scripts/main.lua', zip: true },
    { id: 'nova.flag-timer', name: 'Flag Timer', line: 'Shows how long your team has held each flag.', kinds: ['HUD'], state: 'ok', ver: '1.2.0', upd: '2026-11-28', zones: 0, size: 4198, lic: 'MIT', author: 'nova', files: 'scripts/main.lua, 1 asset' },
    { id: 'orbit.killfeed-plus', name: 'Killfeed Plus', line: 'Kill feed with weapon, bounty and streak.', kinds: ['HUD'], state: 'ok', ver: '2.0.1', upd: '2026-12-04', zones: 1, size: 10035, lic: 'MIT', author: 'orbit', files: 'scripts/main.lua, scripts/feed.lua' },
    { id: 'kestrel.warbird-classic', name: 'Warbird Classic HD', line: 'A redrawn Warbird sheet at 2×.', kinds: ['Ship art'], state: 'ok', ver: '1.0.3', upd: '2026-11-15', zones: 0, size: 186368, lic: 'CC-BY-4.0', author: 'kestrel', files: '1 ship sheet' },
    { id: 'tarn.ball-cam', name: 'Ball Cam', line: 'Arrow to the ball in powerball arenas.', kinds: ['HUD'], state: 'upd', ver: '0.4.0', upd: '2026-11-11', zones: 1, size: 3277, lic: 'MIT', author: 'tarn', files: 'scripts/main.lua', note: 'Calls oss.ball_pos, which API 2 renames. Works on API 1 zones.' },
    { id: 'quill.duel-ladder', name: 'Duel Ladder', line: '!challenge, !accept and a ladder panel.', kinds: ['Commands', 'HUD'], state: 'ok', ver: '1.1.0', upd: '2026-11-21', zones: 1, size: 11878, lic: 'GPL-2.0-or-later', author: 'quill', files: 'scripts/main.lua, scripts/ladder.lua' },
    { id: 'ember.retro-sounds', name: 'Retro Sounds', line: 'The 1997 sound set, re-recorded.', kinds: ['Sounds'], state: 'fail', ver: '0.2.0', upd: '2026-10-30', zones: 0, size: 6186598, lic: 'CC-BY-4.0', author: 'ember', files: '38 sounds', note: 'Limits failed: the zip is 5.9 MiB, over the 4 MiB limit.' },
    { id: 'lumen.minimap-trails', name: 'Minimap Trails', line: 'Short trails behind teammates on the radar.', kinds: ['HUD'], state: 'ok', ver: '1.0.0', upd: '2026-11-06', zones: 1, size: 6861, lic: 'MIT', author: 'lumen', files: 'scripts/main.lua' },
    { id: 'harbor.welcome-panel', name: 'Welcome Panel', line: 'A zone’s rules and links on first join.', kinds: ['HUD'], state: 'ok', ver: '1.3.2', upd: '2026-10-20', zones: 1, size: 2458, lic: 'MIT', author: 'harbor', files: 'scripts/main.lua, 1 asset' },
  ];
  PACKS.forEach((p) => { p.hash = p.hash || fakeHash(p.id + p.ver); p.key = p.id.split('.')[1]; });

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (d) => { const [, m, day] = d.split('-'); return MONTHS[+m - 1] + ' ' + (+day); };
  const fmtSize = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MiB' : (b / 1024).toFixed(1) + ' KiB';
  const shortHash = (h) => h.slice(0, 8) + '…' + h.slice(-8);
  const hashHTML = (h) => `<span class="hash"><code title="${h}">${shortHash(h)}</code><button class="copy" type="button" data-copy="${h}">Copy</button></span>`;
  function badge(p) {
    if (p.state === 'ok') return `<a class="badge badge-ok" href="pack.html#checks" title="Passed every check for API 1. Not a review of quality.">${ICONS.shield}Verified · API 1</a>`;
    if (p.state === 'upd') return '<span class="badge badge-warn" title="Passed for API 1; needs changes to load on API 2 zones.">Needs update for API 2</span>';
    return '<span class="badge badge-err" title="At least one check failed. Zones cannot add this version.">Checks failed</span>';
  }

  /* ---------------------------------------------------------------- Chrome */
  const menuBtn = $('#menu-btn'), nav = $('#nav');
  if (menuBtn && nav) {
    const set = (open) => { nav.classList.toggle('open', open); menuBtn.setAttribute('aria-expanded', open); menuBtn.textContent = open ? 'Close' : 'Menu'; };
    menuBtn.addEventListener('click', () => set(!nav.classList.contains('open')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); menuBtn.focus(); } });
  }
  document.addEventListener('click', (e) => {
    const dis = e.target.closest('[aria-disabled="true"]');
    if (dis) { e.preventDefault(); return; }
    const c = e.target.closest('[data-copy]');
    if (c) {
      const v = c.dataset.copy;
      const done = () => { c.textContent = 'Copied'; c.classList.add('done'); setTimeout(() => { c.textContent = 'Copy'; c.classList.remove('done'); }, 1600); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(done, done);
      else { const t = document.createElement('textarea'); t.value = v; t.setAttribute('readonly', ''); t.className = 'vh'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (_) { /* ignore */ } t.remove(); done(); }
    }
  });

  /* ---------------------------------------------------------------- Audio (tones made in the page) */
  let actx;
  function tones(freqs, len = 0.16, gap = 0.05) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime + 0.02;
      freqs.forEach((f) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + len);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + len + 0.02);
        t += len + gap;
      });
    } catch (_) { /* no audio */ }
  }

  /* ---------------------------------------------------------------- The game world (top-down corridor) */
  const T = 16, YEL = '#FFD447', BLU = '#6FC3FF';
  const NAMES = ['nova', 'orbit', 'kestrel', 'tarn', 'quill', 'ember', 'lumen', 'harbor', 'vex', 'sable', 'drift', 'koi', 'mako', 'rune', 'pike', 'wren'];

  class World {
    constructor(o) {
      this.o = o; this.r = rng(o.seed || 7);
      this.rows = o.rows || 18; this.cols = 400; this.H = this.rows * T;
      this.map = new Uint8Array(this.cols * this.rows);
      this.genMap();
      this.stars = [];
      const sr = rng((o.seed || 7) + 99);
      for (let i = 0; i < 300; i++) this.stars.push({ x: sr() * 2400, y: sr(), b: 0.25 + sr() * 0.6, s: sr() < 0.08 ? 1.6 : 1 });
      this.ships = []; this.bullets = []; this.bombs = []; this.fx = []; this.feed = [];
      this.t = 0; this.camX = 0; this.viewW = 900; this.pan = o.pan == null ? 24 : o.pan;
      this.msg = null; this.flash = 0;
      const n = o.ships || 16;
      for (let i = 0; i < n; i++) {
        const s = { team: i % 2, name: NAMES[i % NAMES.length], kills: 0, streak: 0, alive: false, respawn: 0, player: i === 0 };
        s.maxE = s.player ? 170 : 100;
        this.spawn(s, true);
        this.ships.push(s);
      }
      this.player = this.ships[0];
    }
    genMap() {
      const r = this.r, R = this.rows, C = this.cols;
      const edge = (top) => {
        let c = 0;
        while (c < C) {
          const len = 3 + Math.floor(r() * 7);
          const th = r() < 0.12 ? 0 : 1 + Math.floor(r() * (R > 15 ? 3 : 2));
          for (let k = 0; k < len && c < C; k++, c++) for (let y = 0; y < th; y++) this.map[(top ? y : R - 1 - y) * C + c] = 1;
        }
      };
      edge(true); edge(false);
      let c = 6 + Math.floor(r() * 6);
      while (c < C - 4) {
        const w = 2 + Math.floor(r() * 2), h = 2 + Math.floor(r() * 3);
        const top = 4 + Math.floor(r() * Math.max(1, R - 8 - h));
        for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) this.map[(top + y) * C + c + x] = 1;
        c += 11 + Math.floor(r() * 10);
      }
    }
    solid(x, y) {
      if (y < 2 || y > this.H - 2) return true;
      const c = mod(Math.floor(x / T), this.cols), rr = Math.floor(y / T);
      return this.map[rr * this.cols + c] === 1;
    }
    clear(x, y, rad) { return !this.solid(x, y) && !this.solid(x + rad, y) && !this.solid(x - rad, y) && !this.solid(x, y + rad) && !this.solid(x, y - rad); }
    spawn(s, initial) {
      const r = this.r, cx = this.camX + this.viewW / 2;
      for (let k = 0; k < 40; k++) {
        const side = s.team === 0 ? -1 : 1;
        const x = initial ? cx + (r() - 0.5) * this.viewW * 0.8 : cx + side * this.viewW * (0.15 + r() * 0.25);
        const y = T * 3 + r() * (this.H - T * 6);
        if (this.clear(x, y, 14)) {
          Object.assign(s, { x, y, vx: 0, vy: 0, a: s.team === 0 ? 0 : Math.PI, energy: s.maxE, alive: true, cool: r() * 0.5, bombT: 2 + r() * 4, thrust: false, streak: 0 });
          if (s.player) s.streak = this._keep || 0;
          return;
        }
      }
    }
    step(dt) {
      const r = this.r;
      this.t += dt; this.camX += this.pan * dt;
      const cx = this.camX + this.viewW / 2, half = this.viewW * 0.42;
      const alive = this.ships.filter((s) => s.alive);
      for (const s of this.ships) {
        if (!s.alive) { s.respawn -= dt; if (s.respawn <= 0) this.spawn(s); continue; }
        let tgt = null, bd = 1e12;
        for (const e of alive) if (e.team !== s.team && e.alive) { const d = (e.x - s.x) ** 2 + (e.y - s.y) ** 2; if (d < bd) { bd = d; tgt = e; } }
        let dx = 1, dy = 0, dist = 1e6;
        if (tgt) {
          dist = Math.sqrt(bd);
          const tx = tgt.x + tgt.vx * 0.3 - s.x, ty = tgt.y + tgt.vy * 0.3 - s.y;
          const l = Math.hypot(tx, ty) || 1;
          if (dist < 120) { const side = (s.name.length % 2) ? 1 : -1; dx = (-ty / l) * side - (tx / l) * 0.35; dy = (tx / l) * side - (ty / l) * 0.35; }
          else { dx = tx / l; dy = ty / l; }
        }
        if (s.x < cx - half) dx += 1.6; else if (s.x > cx + half) dx -= 1.6;
        if (s.y < T * 3) dy += 0.8; else if (s.y > this.H - T * 3) dy -= 0.8;
        for (const off of [0, 0.6, -0.6]) {
          const pa = s.a + off;
          if (this.solid(s.x + Math.cos(pa) * 44, s.y + Math.sin(pa) * 44)) { dx -= Math.cos(pa) * 1.7; dy -= Math.sin(pa) * 1.7; }
        }
        const want = Math.atan2(dy, dx), diff = angDiff(s.a, want);
        s.a += Math.max(-4.2 * dt, Math.min(4.2 * dt, diff));
        s.thrust = Math.abs(diff) < 1.2;
        if (s.thrust) { s.vx += Math.cos(s.a) * 230 * dt; s.vy += Math.sin(s.a) * 230 * dt; }
        s.vx *= 1 - 0.7 * dt; s.vy *= 1 - 0.7 * dt;
        const sp = Math.hypot(s.vx, s.vy), mx = 175;
        if (sp > mx) { s.vx *= mx / sp; s.vy *= mx / sp; }
        let nx = s.x + s.vx * dt, ny = s.y + s.vy * dt;
        if (this.solid(nx, s.y)) { s.vx *= -0.6; nx = s.x; }
        if (this.solid(nx, ny)) { s.vy *= -0.6; ny = s.y; }
        s.x = nx; s.y = ny;
        s.energy = Math.min(s.maxE, s.energy + 14 * dt);
        s.cool -= dt; s.bombT -= dt;
        if (tgt) {
          const aim = Math.abs(angDiff(s.a, Math.atan2(tgt.y - s.y, tgt.x - s.x)));
          if (dist < 300 && aim < (s.player ? 0.3 : 0.2) && s.cool <= 0) {
            this.bullets.push({ x: s.x + Math.cos(s.a) * 10, y: s.y + Math.sin(s.a) * 10, vx: s.vx + Math.cos(s.a) * 460, vy: s.vy + Math.sin(s.a) * 460, life: 0.75, team: s.team, from: s });
            s.cool = 0.3 + r() * 0.3;
          }
          if (dist < 380 && aim < 0.3 && s.bombT <= 0) {
            this.bombs.push({ x: s.x + Math.cos(s.a) * 10, y: s.y + Math.sin(s.a) * 10, vx: s.vx * 0.5 + Math.cos(s.a) * 300, vy: s.vy * 0.5 + Math.sin(s.a) * 300, life: 1.6, team: s.team, from: s });
            s.bombT = 3.5 + r() * 3;
          }
        }
      }
      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const b = this.bullets[i];
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        let dead = b.life <= 0;
        if (!dead && this.solid(b.x, b.y)) { dead = true; this.fx.push({ k: 'spark', x: b.x, y: b.y, t: 0, d: 0.18, c: b.team }); }
        if (!dead) for (const s of this.ships) {
          if (s.alive && s.team !== b.team && Math.abs(s.x - b.x) < 9 && Math.abs(s.y - b.y) < 9) {
            dead = true; s.energy -= 24; this.fx.push({ k: 'spark', x: b.x, y: b.y, t: 0, d: 0.2, c: b.team });
            if (s.energy <= 0) this.kill(s, b.from, 'gun');
            break;
          }
        }
        if (dead) this.bullets.splice(i, 1);
      }
      for (let i = this.bombs.length - 1; i >= 0; i--) {
        const b = this.bombs[i];
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        let boom = b.life <= 0 || this.solid(b.x, b.y);
        if (!boom) for (const s of this.ships) if (s.alive && s.team !== b.team && Math.hypot(s.x - b.x, s.y - b.y) < 13) { boom = true; break; }
        if (boom) {
          this.fx.push({ k: 'ring', x: b.x, y: b.y, t: 0, d: 0.45, R: 22, c: b.team });
          for (const s of this.ships) {
            if (!s.alive || s.team === b.team) continue;
            const d = Math.hypot(s.x - b.x, s.y - b.y);
            if (d < 34) { s.energy -= 80 * (1 - d / 40); if (s.energy <= 0) this.kill(s, b.from, 'bomb'); }
          }
          this.bombs.splice(i, 1);
        }
      }
      for (let i = this.fx.length - 1; i >= 0; i--) {
        const f = this.fx[i]; f.t += dt;
        if (f.p) for (const p of f.p) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 2 * dt; p.vy *= 1 - 2 * dt; }
        if (f.t >= f.d) this.fx.splice(i, 1);
      }
      if (this.msg && this.t > this.msg.until) this.msg = null;
      this.flash = Math.max(0, this.flash - dt);
      this.feed = this.feed.filter((f) => this.t - f.t < 6);
    }
    kill(s, by, how) {
      if (!s.alive) return;
      s.alive = false; s.respawn = 1.6 + this.r() * 1.4;
      const p = [];
      for (let i = 0; i < 12; i++) { const a = this.r() * Math.PI * 2, v = 40 + this.r() * 110; p.push({ x: s.x, y: s.y, vx: Math.cos(a) * v + s.vx * 0.4, vy: Math.sin(a) * v + s.vy * 0.4 }); }
      this.fx.push({ k: 'boom', x: s.x, y: s.y, t: 0, d: 0.75, p, c: s.team });
      const ended = s.streak;
      if (s.player) this._keep = 0;
      s.streak = 0;
      if (by) {
        by.kills++; by.streak++;
        if (by.player) { this._keep = by.streak; this.flash = 0.6; }
        if (ended >= 3) this.msg = { text: `${by.name} ended ${s.name}’s streak of ${ended}`, until: this.t + 3 };
        this.feed.unshift({ t: this.t, a: by.name, b: s.name, how, team: by.team, bounty: 10 + ended * 10 });
        this.feed.length = Math.min(this.feed.length, 4);
      }
    }
    // ---- rendering
    render(ctx, w, h, dpr, hud) {
      const k = h / this.H; this.k = k; this.viewW = w / k;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#06070B'; ctx.fillRect(0, 0, w, h);
      for (const st of this.stars) {
        const sx = mod(st.x - this.camX * k * 0.3, 2400);
        if (sx > w) continue;
        ctx.globalAlpha = st.b; ctx.fillStyle = '#C8D2E6';
        ctx.fillRect(sx, st.y * h, st.s, st.s);
      }
      ctx.globalAlpha = 1;
      // tiles
      const c0 = Math.floor(this.camX / T) - 1, c1 = Math.ceil((this.camX + this.viewW) / T) + 1, C = this.cols;
      const at = (c, rr) => rr < 0 || rr >= this.rows ? 0 : this.map[rr * C + mod(c, C)];
      ctx.setTransform(dpr * k, 0, 0, dpr * k, -this.camX * dpr * k, 0);
      ctx.fillStyle = '#141A27';
      for (let c = c0; c <= c1; c++) for (let rr = 0; rr < this.rows; rr++) if (at(c, rr)) ctx.fillRect(c * T, rr * T, T + 0.5, T + 0.5);
      ctx.fillStyle = '#1C2436';
      for (let c = c0; c <= c1; c++) for (let rr = 0; rr < this.rows; rr++) if (at(c, rr)) ctx.fillRect(c * T + 3, rr * T + 3, T - 6, T - 6);
      ctx.strokeStyle = '#41506F'; ctx.lineWidth = 1 / k; ctx.beginPath();
      for (let c = c0; c <= c1; c++) for (let rr = 0; rr < this.rows; rr++) {
        if (!at(c, rr)) continue;
        const x = c * T, y = rr * T;
        if (!at(c, rr - 1) && rr > 0) { ctx.moveTo(x, y); ctx.lineTo(x + T, y); }
        if (!at(c, rr + 1) && rr < this.rows - 1) { ctx.moveTo(x, y + T); ctx.lineTo(x + T, y + T); }
        if (!at(c - 1, rr)) { ctx.moveTo(x, y); ctx.lineTo(x, y + T); }
        if (!at(c + 1, rr)) { ctx.moveTo(x + T, y); ctx.lineTo(x + T, y + T); }
      }
      ctx.stroke();
      if (this.o.flags) this.drawFlags(ctx);
      if (this.o.ball) this.drawBall(ctx);
      // bombs + bullets
      for (const b of this.bombs) { ctx.fillStyle = b.team ? '#BFE4FF' : '#FFE9A0'; ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, 6.283); ctx.fill(); }
      for (const b of this.bullets) { ctx.fillStyle = b.team ? BLU : YEL; ctx.fillRect(b.x - 1, b.y - 1, 2, 2); }
      // ships
      for (const s of this.ships) if (s.alive) this.drawShip(ctx, s);
      // effects
      for (const f of this.fx) {
        const q = f.t / f.d;
        if (f.k === 'ring') { ctx.strokeStyle = `rgba(255,240,210,${1 - q})`; ctx.lineWidth = 1 / k; ctx.beginPath(); ctx.arc(f.x, f.y, 3 + f.R * q, 0, 6.283); ctx.stroke(); }
        else if (f.k === 'spark') { ctx.fillStyle = `rgba(255,255,255,${1 - q})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
        else if (f.k === 'boom') {
          ctx.fillStyle = `rgba(255,236,190,${(1 - q) * 0.9})`; ctx.beginPath(); ctx.arc(f.x, f.y, 4 + 10 * q, 0, 6.283); ctx.fill();
          ctx.fillStyle = f.c ? `rgba(111,195,255,${1 - q})` : `rgba(255,212,71,${1 - q})`;
          for (const p of f.p) ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
        }
      }
      if (this.o.chimes) this.drawChimes(ctx);
      // names (screen space)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '500 11px "Hanken Grotesk", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (const s of this.ships) {
        if (!s.alive) continue;
        const sx = (s.x - this.camX) * k, sy = s.y * k;
        if (sx < -40 || sx > w + 40) continue;
        ctx.fillStyle = s.team ? 'rgba(111,195,255,.78)' : 'rgba(255,212,71,.82)';
        ctx.fillText(`${s.name}(${3 + s.kills * 7})`, sx, sy + 13 * Math.max(1, k * 0.9));
      }
      ctx.textAlign = 'left';
      // edge fades
      const fw = Math.min(48, w * 0.06);
      let g = ctx.createLinearGradient(0, 0, fw, 0); g.addColorStop(0, 'rgba(6,7,11,1)'); g.addColorStop(1, 'rgba(6,7,11,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, fw, h);
      g = ctx.createLinearGradient(w - fw, 0, w, 0); g.addColorStop(0, 'rgba(6,7,11,0)'); g.addColorStop(1, 'rgba(6,7,11,1)');
      ctx.fillStyle = g; ctx.fillRect(w - fw, 0, fw, h);
      if (hud) hud(ctx, w, h, this);
    }
    drawShip(ctx, s) {
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.a);
      const big = this.o.bigPlayer && s.player ? 2 : 1;
      ctx.scale(big, big);
      const col = s.team ? BLU : YEL;
      if (s.thrust) { ctx.fillStyle = 'rgba(255,255,255,' + (0.35 + 0.3 * Math.sin(this.t * 40 + s.x)) + ')'; ctx.fillRect(-10, -1, 3, 2); }
      ctx.fillStyle = col;
      ctx.beginPath();
      if (this.o.fine || big > 1) {
        ctx.moveTo(10, 0); ctx.lineTo(2, -2.2); ctx.lineTo(-3, -7.5); ctx.lineTo(-7, -7.5); ctx.lineTo(-5, -2.2); ctx.lineTo(-8, -2);
        ctx.lineTo(-8, 2); ctx.lineTo(-5, 2.2); ctx.lineTo(-7, 7.5); ctx.lineTo(-3, 7.5); ctx.lineTo(2, 2.2);
      } else { ctx.moveTo(9, 0); ctx.lineTo(-7, -6); ctx.lineTo(-3.5, 0); ctx.lineTo(-7, 6); }
      ctx.closePath(); ctx.fill();
      if (this.o.fine || big > 1) { ctx.fillStyle = '#06070B'; ctx.fillRect(-1, -1, 4, 2); ctx.strokeStyle = 'rgba(6,7,11,.55)'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-3, -5.5); ctx.lineTo(-1, -2.4); ctx.moveTo(-3, 5.5); ctx.lineTo(-1, 2.4); ctx.stroke(); }
      ctx.restore();
    }
    drawFlags(ctx) {
      const cx = this.camX + this.viewW / 2;
      this._flags = this._flags || [];
      const pos = [[-0.28, 0.35, 0], [0.22, 0.62, 1]];
      pos.forEach(([fx, fy, team], i) => {
        const x = cx + fx * this.viewW, y = this.H * fy;
        ctx.strokeStyle = '#C9D1E0'; ctx.lineWidth = 1.2 / this.k; ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x, y - 8); ctx.stroke();
        ctx.fillStyle = team ? BLU : YEL; ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 9, y - 5); ctx.lineTo(x, y - 2); ctx.closePath(); ctx.fill();
        this._flags[i] = { x, y, team };
      });
    }
    drawBall(ctx) {
      const cx = this.camX + this.viewW / 2;
      const x = cx + Math.sin(this.t * 0.35) * this.viewW * 0.78, y = this.H * (0.5 + 0.28 * Math.sin(this.t * 0.9));
      this.ballPos = { x, y };
      ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.283); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1 / this.k; ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.283); ctx.stroke();
    }
    drawChimes(ctx) {
      const p = this.player; if (!p.alive) return;
      const per = 1.4, q = (this.t % per) / per;
      for (let i = 0; i < 3; i++) {
        const qq = (q + i / 3) % 1;
        ctx.strokeStyle = `rgba(255,${this.o.warm ? 190 : 255},${this.o.warm ? 150 : 255},${(1 - qq) * 0.55})`; ctx.lineWidth = 1.2 / this.k;
        ctx.beginPath(); ctx.arc(p.x, p.y, 10 + qq * 46, 0, 6.283); ctx.stroke();
      }
    }
  }

  /* ---------------------------------------------------------------- HUD drawn by packs (in the well) */
  const INK = '#EEF1F6', MUT = '#9AA3B5';
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function panel(ctx, x, y, w, h, a = 1) {
    ctx.globalAlpha = a; rr(ctx, x, y, w, h, 6); ctx.fillStyle = 'rgba(6,7,11,.74)'; ctx.fill();
    ctx.strokeStyle = 'rgba(238,241,246,.12)'; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
  }
  function text(ctx, s, x, y, font, col, a = 1) { ctx.globalAlpha = a; ctx.font = font; ctx.fillStyle = col; ctx.textBaseline = 'alphabetic'; ctx.fillText(s, x, y); ctx.globalAlpha = 1; }
  const F = (wgt, px) => `${wgt} ${px}px "Hanken Grotesk", sans-serif`;
  const FM = (px) => `500 ${px}px "JetBrains Mono", monospace`;
  const mmss = (s) => { s = Math.floor(s); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  function measure(ctx, s, font) { ctx.font = font; return ctx.measureText(s).width; }

  function hudClock(ctx, x, y, wd) {
    const inView = wd.ships.filter((s) => s.alive && s.x > wd.camX && s.x < wd.camX + wd.viewW).length - 1;
    const a = `Arena ${mmss(724 + wd.t)}`, b = `${inView} in view`;
    const w = 24 + measure(ctx, a, F(600, 13)) + 14 + measure(ctx, b, F(600, 13));
    panel(ctx, x, y, w, 30);
    text(ctx, a, x + 12, y + 20, F(600, 13), INK);
    text(ctx, b, x + w - 12 - measure(ctx, b, F(600, 13)), y + 20, F(600, 13), MUT);
    return w;
  }
  function hudStreak(ctx, x, y, wd, big) {
    const center = big;
    const p = wd.player;
    if (wd.msg) {
      const w = 24 + measure(ctx, wd.msg.text, F(600, 13)), a = Math.min(1, (wd.msg.until - wd.t) * 2);
      const mx = center ? x - w / 2 : x; panel(ctx, mx, y, w, 30, a); text(ctx, wd.msg.text, mx + 12, y + 20, F(600, 13), INK, a); return;
    }
    if (!p.alive || p.streak < 2) return;
    const n = `${p.streak}`, rest = ' in a row';
    if (big && x * 2 < 520) big = false;
    const fs = big ? 22 : 13, h = big ? 44 : 30;
    const lab = 'nova  ';
    const w = 24 + measure(ctx, lab, F(600, fs)) + measure(ctx, n, F(800, fs)) + measure(ctx, rest, F(600, fs));
    const xx = big || center ? x - w / 2 : x;
    panel(ctx, xx, y, w, h);
    if (wd.flash > 0) { ctx.globalAlpha = wd.flash; rr(ctx, xx, y, w, h, 6); ctx.strokeStyle = YEL; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1; }
    let cx = xx + 12; const by = y + (big ? 30 : 20);
    text(ctx, lab, cx, by, F(600, fs), MUT); cx += measure(ctx, lab, F(600, fs));
    text(ctx, n, cx, by, F(800, fs), YEL); cx += measure(ctx, n, F(800, fs));
    text(ctx, rest, cx, by, F(600, fs), INK);
  }
  function list(ctx, x, y, title, rows, opts = {}) {
    const fs = 13, lh = 20;
    let w = measure(ctx, title, F(700, 12)) + 24;
    rows.forEach((r) => { w = Math.max(w, 24 + measure(ctx, r[0], FM(12)) + 12 + measure(ctx, r[1] || '', F(500, fs))); });
    w = Math.max(w, opts.minW || 0);
    const h = 30 + rows.length * lh + (opts.foot ? 18 : 0);
    const xx = opts.right ? x - w : x;
    panel(ctx, xx, y, w, h);
    text(ctx, title, xx + 12, y + 19, F(700, 12), MUT);
    const kw = Math.max(...rows.map((r) => measure(ctx, r[0], FM(12))));
    rows.forEach((r, i) => {
      const yy = y + 38 + i * lh, on = opts.hi === i;
      if (on) { ctx.fillStyle = 'rgba(255,92,200,.16)'; ctx.fillRect(xx + 4, yy - 14, w - 8, 19); }
      text(ctx, r[0], xx + 12, yy, FM(12), on ? '#FF5CC8' : (opts.keyCol || '#8FCBFF'));
      text(ctx, r[1] || '', xx + 24 + kw, yy, F(500, fs), on ? INK : '#D7DCE6');
    });
    if (opts.foot) text(ctx, opts.foot, xx + 12, y + h - 9, F(500, 11), MUT);
  }

  const HUDS = {
    'kill-streak': (c, w, h, wd) => hudStreak(c, w / 2, 14, wd, true),
    'arena-clock': (c, w, h, wd) => hudClock(c, 14, 14, wd),
    'big-ship': () => {},
    'warbird-classic': () => {},
    chimes: (c, w, h, wd) => {
      const names = ['contact.wav', 'ship.wav', 'arena.wav'], i = Math.floor(wd.t / 1.4) % 3;
      const s = `♪ ${names[i]}`.replace('♪ ', '');
      const tw = 24 + measure(c, 'Playing  ' + s, F(600, 13));
      panel(c, 14, h - 44, tw, 30); text(c, 'Playing', 26, h - 24, F(600, 13), MUT); text(c, s, 26 + measure(c, 'Playing  ', F(600, 13)), h - 24, F(600, 13), INK);
    },
    'retro-sounds': (c, w, h, wd) => {
      const names = ['laser1.wav', 'bomb.wav', 'explode0.wav'], s = names[Math.floor(wd.t / 1.4) % 3];
      const tw = 24 + measure(c, 'Playing  ' + s, F(600, 13));
      panel(c, 14, h - 44, tw, 30); text(c, 'Playing', 26, h - 24, F(600, 13), MUT); text(c, s, 26 + measure(c, 'Playing  ', F(600, 13)), h - 24, F(600, 13), INK);
    },
    'voice-menu': (c, w, h, wd) => list(c, 14, 14, 'VOICE', [['1', 'Nice shot'], ['2', 'Regroup on me'], ['3', 'Hold the flag']], { hi: Math.floor(wd.t / 1.2) % 3 }),
    'zone-commands': (c, w, h, wd) => list(c, w - 14, 14, 'COMMANDS · ARENA', [['!streak', 'Show streaks'], ['!teams', 'Who is on which'], ['!spec', 'Watch a player']], { right: true, foot: '9 back · 0 next page', hi: Math.floor(wd.t / 1.5) % 3 }),
    'duel-ladder': (c, w, h, wd) => {
      list(c, w - 14, 14, 'LADDER', [['1', 'quill  1840'], ['2', 'tarn   1795'], ['3', 'nova   1760']], { right: true, keyCol: MUT });
      const s = 'orbit: !challenge nova';
      panel(c, 14, h - 40, 24 + measure(c, s, FM(12)), 26); text(c, s, 26, h - 23, FM(12), '#A6E3B8');
    },
    'flag-timer': (c, w, h, wd) => list(c, 14, 14, 'FLAGS HELD', [['A', `yellow  ${mmss(42 + wd.t)}`], ['B', `blue    ${mmss(75 + wd.t)}`]], { keyCol: MUT }),
    'killfeed-plus': (c, w, h, wd) => {
      const rows = (wd.feed.length ? wd.feed : [{ a: 'nova', b: 'orbit', how: 'bomb', bounty: 40, team: 0 }]).slice(0, 3);
      rows.forEach((f, i) => {
        const s1 = f.a, s2 = ` ${f.how} `, s3 = f.b, s4 = `  +${f.bounty}`;
        const tw = measure(c, s1, F(600, 13)) + measure(c, s2, F(500, 12)) + measure(c, s3, F(600, 13)) + measure(c, s4, FM(12)) + 20;
        const x = w - 14 - tw, y = 14 + i * 30;
        panel(c, x, y, tw, 26, 1 - i * 0.25);
        let cx = x + 10;
        text(c, s1, cx, y + 18, F(600, 13), f.team ? BLU : YEL); cx += measure(c, s1, F(600, 13));
        text(c, s2, cx, y + 18, F(500, 12), MUT); cx += measure(c, s2, F(500, 12));
        text(c, s3, cx, y + 18, F(600, 13), f.team ? YEL : BLU); cx += measure(c, s3, F(600, 13));
        text(c, s4, cx, y + 18, FM(12), '#A6E3B8');
      });
    },
    'ball-cam': (c, w, h, wd) => {
      const b = wd.ballPos; if (!b) return;
      const sx = (b.x - wd.camX) * wd.k, sy = b.y * wd.k;
      const inside = sx > 30 && sx < w - 30;
      const ex = Math.max(28, Math.min(w - 28, sx)), ey = Math.max(28, Math.min(h - 28, sy));
      c.save(); c.translate(ex, ey);
      if (inside) { c.strokeStyle = '#FF5CC8'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, 14, 0, 6.283); c.stroke(); }
      else { c.rotate(sx < w / 2 ? Math.PI : 0); c.fillStyle = '#FF5CC8'; c.beginPath(); c.moveTo(12, 0); c.lineTo(-4, -8); c.lineTo(-1, 0); c.lineTo(-4, 8); c.closePath(); c.fill(); }
      c.restore();
      const d = Math.round(Math.abs(b.x - (wd.camX + wd.viewW / 2)));
      const s = `Ball ${d} px`;
      panel(c, 14, h - 40, 24 + measure(c, s, F(600, 13)), 26); text(c, s, 26, h - 22, F(600, 13), INK);
    },
    'minimap-trails': (c, w, h, wd) => {
      const mw = 120, mh = 76, x = w - mw - 14, y = h - mh - 14;
      panel(c, x, y, mw, mh);
      wd._trail = wd._trail || {};
      const span = wd.viewW * 2.2, cx = wd.camX + wd.viewW / 2;
      for (const s of wd.ships) {
        if (!s.alive) continue;
        const px = x + mw / 2 + ((s.x - cx) / span) * mw, py = y + 4 + (s.y / wd.H) * (mh - 8);
        if (px < x + 3 || px > x + mw - 3) continue;
        if (s.team === 0) {
          const tr = (wd._trail[s.name] = wd._trail[s.name] || []);
          tr.push([s.x, s.y]); if (tr.length > 24) tr.shift();
          c.strokeStyle = 'rgba(255,212,71,.45)'; c.lineWidth = 1; c.beginPath();
          tr.forEach(([tx, ty], i) => { const qx = x + mw / 2 + ((tx - cx) / span) * mw, qy = y + 4 + (ty / wd.H) * (mh - 8); i ? c.lineTo(qx, qy) : c.moveTo(qx, qy); });
          c.stroke();
        }
        c.fillStyle = s.team ? BLU : YEL; c.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    },
    'welcome-panel': (c, w, h) => {
      const pw = Math.min(250, w - 40), ph = 104, x = (w - pw) / 2, y = (h - ph) / 2;
      panel(c, x, y, pw, ph);
      text(c, 'Welcome to the zone', x + 14, y + 26, F(700, 14), INK);
      text(c, 'No spawn camping. Be kind in chat.', x + 14, y + 50, F(500, 12), '#D7DCE6');
      text(c, 'Help: ?help  ·  Discord: see ?links', x + 14, y + 70, F(500, 12), '#D7DCE6');
      text(c, 'Esc closes', x + 14, y + 92, F(500, 11), MUT);
    },
  };
  const WORLD_OPTS = {
    'big-ship': { bigPlayer: true }, 'warbird-classic': { fine: true }, chimes: { chimes: true }, 'retro-sounds': { chimes: true, warm: true },
    'flag-timer': { flags: true }, 'ball-cam': { ball: true },
  };

  /* ---------------------------------------------------------------- One loop for every live canvas */
  const Live = {
    items: new Set(), raf: 0, last: 0,
    add(it) {
      it.visible = true; it.paused = false;
      it.fit = () => {
        const r = it.cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
        it.w = Math.max(1, r.width); it.h = Math.max(1, r.height); it.dpr = dpr;
        const W = Math.round(it.w * dpr), H = Math.round(it.h * dpr);
        if (it.cv.width !== W || it.cv.height !== H) { it.cv.width = W; it.cv.height = H; }
      };
      it.ctx = it.cv.getContext('2d');
      it.fit(); it.draw();
      it.ro = new ResizeObserver(() => { it.fit(); it.draw(); }); it.ro.observe(it.cv);
      it.io = new IntersectionObserver((es) => { it.visible = es[es.length - 1].isIntersecting; Live.kick(); }, { threshold: 0 }); it.io.observe(it.cv);
      this.items.add(it); this.kick();
      return it;
    },
    remove(it) { if (!it) return; it.ro.disconnect(); it.io.disconnect(); this.items.delete(it); },
    kick() { if (!this.raf && !RM && !document.hidden) this.raf = requestAnimationFrame((t) => this.loop(t)); },
    loop(ts) {
      this.raf = 0;
      const dt = this.last ? Math.min(0.05, (ts - this.last) / 1000) : 1 / 60;
      let any = false;
      for (const it of this.items) if (it.visible && !it.paused) { it.step(dt); it.draw(); any = true; }
      if (any) { this.last = ts; this.kick(); } else this.last = 0;
    },
  };
  document.addEventListener('visibilitychange', () => { Live.last = 0; Live.kick(); });
  if (document.fonts) document.fonts.ready.then(() => Live.items.forEach((it) => it.draw()));

  function worldItem(cv, opts, hud, after) {
    const wd = new World(opts);
    wd.viewW = (cv.getBoundingClientRect().width || 900) / ((cv.getBoundingClientRect().height || 300) / wd.H);
    wd.camX = 0;
    for (const s of wd.ships) if (s.alive) { s.x = wd.viewW * (0.1 + wd.r() * 0.8); }
    for (const s of wd.ships) if (!wd.clear(s.x, s.y, 12)) wd.spawn(s, true);
    for (let i = 0; i < (opts.warmup || 480); i++) wd.step(1 / 60);
    if (after) after(wd);
    return Live.add({ cv, wd, step: (dt) => wd.step(dt), draw() { wd.render(this.ctx, this.w, this.h, this.dpr, hud); } });
  }
  const keepStreak = (wd) => { if (wd.player.alive && wd.player.streak < 2) { wd.player.streak = 2; wd._keep = 2; } };

  /* ---------------------------------------------------------------- Home: flight strip */
  const stripCv = $('#strip-cv');
  if (stripCv) {
    const it = worldItem(stripCv, { seed: 11, rows: 18, ships: 16, warmup: 420 }, (c, w, h, wd) => {
      const cw = hudClock(c, 20, 18, wd);
      hudStreak(c, 20 + cw + 10, 18, wd, false);
    }, keepStreak);
    const pb = $('#strip-pause');
    if (RM && pb) pb.hidden = true;
    pb && pb.addEventListener('click', () => { it.paused = !it.paused; pb.textContent = it.paused ? 'Play' : 'Pause'; pb.setAttribute('aria-pressed', it.paused); Live.kick(); });
  }

  /* ---------------------------------------------------------------- Pack page well */
  const packCv = $('#pack-cv');
  if (packCv) {
    worldItem(packCv, { seed: 5, rows: 13, ships: 10, pan: 18, warmup: 360 }, (c, w, h, wd) => {
      hudStreak(c, w / 2, 18, wd, true);
    }, keepStreak);
    const tb = $('#tone');
    tb && tb.addEventListener('click', () => tones([523.25, 659.25, 783.99]));
    const rb = $('#report-btn'), rs = $('#report-status');
    rb && rb.addEventListener('click', () => { rs.textContent = 'Reports open with author accounts. Nothing was sent from this sample.'; });
  }

  /* ---------------------------------------------------------------- Ledger rows */
  function rowHTML(p, compact) {
    const chg = p.kinds.map((k) => compact ? `<span>${k}</span>` : `<button type="button" data-kind="${k}" title="Show only ${k} packs">${k}</button>`).join('<span class="sep">,</span> ');
    const zones = `${p.zones} zone${p.zones === 1 ? '' : 's'}`;
    return `<tr class="main" data-id="${p.id}">
      <td class="c-pack"><a class="p-name" href="pack.html">${esc(p.name)}</a><span class="p-id">${p.id}</span><p class="p-line">${esc(p.line)}</p></td>
      <td class="c-chg"><div class="chg">${chg}</div></td>
      <td class="c-state">${badge(p)}</td>
      <td class="c-ver mono">${p.ver}</td>
      <td class="c-upd"><time datetime="${p.upd}">${fmtDate(p.upd)}</time></td>
      <td class="num c-zones">${p.zones}</td>
      <td class="num c-size">${fmtSize(p.size)}</td>
      ${compact ? '' : `<td class="c-more"><button class="chev" type="button" aria-expanded="false" aria-controls="more-${p.key}" aria-label="Preview ${esc(p.name)}">${ICONS.chev}</button></td>`}
      <td class="c-meta">${p.kinds.join(', ')} · ${p.ver} · ${zones} · ${fmtSize(p.size)}</td>
    </tr>`;
  }
  function moreHTML(p) {
    const dl = p.zip ? `<a class="btn btn-2 btn-sm" href="files/${p.id}-${p.ver}.zip" download>${ICONS.dl}Download zip</a>`
      : '<a class="btn btn-2 btn-sm" href="#" aria-disabled="true" title="Sample pack: there is no file">Download zip</a>';
    return `<tr class="more" id="more-${p.key}"><td colspan="8"><div class="more-grid">
      <div class="well well-sm"><canvas role="img" aria-label="Live preview of ${esc(p.name)}"></canvas></div>
      <dl class="facts-inline">
        <dt>Pack id</dt><dd class="mono">${p.id}</dd>
        <dt>Author</dt><dd>${esc(p.author)}</dd>
        <dt>Licence</dt><dd>${p.lic}</dd>
        <dt>Contains</dt><dd>${p.files}</dd>
        <dt>Hash</dt><dd>${hashHTML(p.hash)}</dd>
        ${p.note ? `<dt>State</dt><dd>${esc(p.note)}</dd>` : ''}
      </dl>
      <div class="more-actions"><a class="btn btn-sm" href="pack.html">Open pack page</a>${dl}</div>
    </div></td></tr>`;
  }

  const recent = $('#recent');
  if (recent) {
    const rows = [...PACKS].sort((a, b) => b.upd.localeCompare(a.upd) || b.zones - a.zones).slice(0, 5);
    recent.insertAdjacentHTML('beforeend', rows.map((p) => `<tbody>${rowHTML(p, true)}</tbody>`).join(''));
  }

  /* ---------------------------------------------------------------- Hub: search, filters, sort, preview */
  const ledger = $('#ledger');
  if (ledger) {
    const q = $('#q'), count = $('#count'), sortSel = $('#sort'), vonly = $('#vonly');
    const st = { q: '', kinds: new Set(), api: '', v: false, sort: 'rel', dir: 1, open: 'example.kill-streak' };
    let live = null;

    function score(p, s) {
      if (!s) return 0;
      const n = p.name.toLowerCase();
      let sc = 0;
      if (n.startsWith(s)) sc += 4; else if (n.includes(s)) sc += 3;
      if (p.id.includes(s)) sc += 2;
      if (p.author.toLowerCase().includes(s)) sc += 1.5;
      if (p.line.toLowerCase().includes(s)) sc += 1;
      if (p.kinds.join(' ').toLowerCase().includes(s)) sc += 1;
      return sc;
    }
    function results() {
      const s = st.q.trim().toLowerCase();
      let list = PACKS.map((p) => ({ p, sc: score(p, s) })).filter(({ p, sc }) =>
        (!s || sc > 0) && (!st.kinds.size || p.kinds.some((k) => st.kinds.has(k))) && (!st.api || st.api === '1') && (!st.v || p.state === 'ok'));
      const by = {
        rel: (a, b) => (b.sc - a.sc) || (b.p.zones - a.p.zones) || ((a.p.state === 'ok' ? 0 : 1) - (b.p.state === 'ok' ? 0 : 1)) || b.p.upd.localeCompare(a.p.upd),
        upd: (a, b) => st.dir * b.p.upd.localeCompare(a.p.upd) || a.p.name.localeCompare(b.p.name),
        zones: (a, b) => st.dir * (b.p.zones - a.p.zones) || a.p.name.localeCompare(b.p.name),
        name: (a, b) => st.dir * a.p.name.localeCompare(b.p.name),
        size: (a, b) => st.dir * (a.p.size - b.p.size),
      };
      return list.sort(by[st.sort]).map((x) => x.p);
    }
    function render() {
      Live.remove(live); live = null;
      $$('tbody', ledger).forEach((t) => t.remove());
      const list = results();
      count.textContent = list.length === PACKS.length ? `${PACKS.length} packs` : `${list.length} of ${PACKS.length}`;
      if (!list.length) {
        const why = st.api === '2' ? 'No pack is Verified for API 2 yet.' : st.q ? `No packs match “${esc(st.q)}”.` : 'No packs match these filters.';
        ledger.insertAdjacentHTML('beforeend', `<tbody class="ledger-empty"><tr><td colspan="8"><p><strong>${why}</strong></p><p><button class="textbtn" type="button" id="clear">Clear the search and filters</button> &nbsp;or&nbsp; <a class="link" href="create.html">make it yourself</a></p></td></tr></tbody>`);
        $('#clear').addEventListener('click', clearAll);
        return;
      }
      if (!list.some((p) => p.id === st.open)) st.open = null;
      ledger.insertAdjacentHTML('beforeend', list.map((p) => `<tbody data-id="${p.id}"${p.id === st.open ? ' class="open"' : ''}>${rowHTML(p)}${p.id === st.open ? moreHTML(p) : ''}</tbody>`).join(''));
      if (st.open) startPreview(st.open);
      $$('th[data-sort]', ledger).forEach((th) => {
        if (th.dataset.sort === st.sort) th.setAttribute('aria-sort', (st.sort === 'name' || st.sort === 'size') === (st.dir === 1) ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
      });
      sortSel.value = st.sort;
    }
    function startPreview(id) {
      const tb = $(`tbody[data-id="${id}"]`, ledger); if (!tb) return;
      const p = PACKS.find((x) => x.id === id);
      $('.chev', tb).setAttribute('aria-expanded', 'true');
      const cv = $('.well canvas', tb);
      const hud = HUDS[p.key] || (() => {});
      live = worldItem(cv, Object.assign({ seed: 3 + p.key.length, rows: 12, ships: 8, pan: 16, warmup: 300 }, WORLD_OPTS[p.key] || {}), hud, p.key === 'kill-streak' ? keepStreak : null);
    }
    function toggle(id) {
      const was = st.open;
      Live.remove(live); live = null;
      if (was) { const tb = $(`tbody[data-id="${was}"]`, ledger); if (tb) { tb.classList.remove('open'); $('tr.more', tb)?.remove(); $('.chev', tb).setAttribute('aria-expanded', 'false'); } }
      st.open = was === id ? null : id;
      if (st.open) {
        const tb = $(`tbody[data-id="${id}"]`, ledger), p = PACKS.find((x) => x.id === id);
        tb.classList.add('open'); tb.insertAdjacentHTML('beforeend', moreHTML(p)); startPreview(id);
      }
    }
    function clearAll() {
      st.q = ''; q.value = ''; st.kinds.clear(); st.api = ''; st.v = false; vonly.checked = false;
      $$('#chg .tog').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      $$('#api button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.api === '')));
      render(); q.focus();
    }
    function setKind(k, on) {
      on ? st.kinds.add(k) : st.kinds.delete(k);
      $$('#chg .tog').forEach((b) => b.setAttribute('aria-pressed', String(st.kinds.has(b.dataset.kind))));
      render();
    }

    q.addEventListener('input', () => { st.q = q.value; if (st.q && st.sort !== 'rel') { st.sort = 'rel'; } render(); });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { if (q.value) { e.preventDefault(); q.value = ''; st.q = ''; render(); } else q.blur(); }
      if (e.key === 'Enter') { const f = results()[0]; if (f) location.href = 'pack.html'; }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); q.focus(); q.select(); }
    });
    $('#chg').addEventListener('click', (e) => { const b = e.target.closest('.tog'); if (b) setKind(b.dataset.kind, b.getAttribute('aria-pressed') !== 'true'); });
    $('#api').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      st.api = b.dataset.api; $$('#api button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); render();
    });
    vonly.addEventListener('change', () => { st.v = vonly.checked; render(); });
    sortSel.addEventListener('change', () => { st.sort = sortSel.value; st.dir = 1; render(); });
    ledger.addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort] button');
      if (th) { const k = th.parentElement.dataset.sort; st.dir = st.sort === k ? -st.dir : 1; st.sort = k; render(); return; }
      const kb = e.target.closest('.chg button');
      if (kb) { setKind(kb.dataset.kind, true); return; }
      if (e.target.closest('a, .copy, tr.more')) return;
      const tr = e.target.closest('tr.main');
      if (tr) toggle(tr.dataset.id);
    });
    render();
  }

  /* ---------------------------------------------------------------- Publish: the receipt */
  const rcRows = $('#rc-rows');
  if (rcRows) {
    const NAMES6 = ['Manifest', 'Files and hashes', 'Content hash', 'Scripts', 'Headless run', 'Limits'];
    const H1 = fakeHash('nova.flag-timer1.3.0'), H2 = fakeHash('ember.retro-sounds0.3.0');
    const RUNS = {
      pass: { id: 'nova.flag-timer', ver: '1.3.0', size: '4.2 KiB', durs: [420, 520, 380, 1500, 900, 520], res: [
        ['pass', '12 fields valid, API 1'], ['pass', '5 files, every SHA-256 matches'], ['pass', hashHTML(H1), true],
        ['pass', '0 errors, 0 warnings'], ['pass', 'Loaded in 28 ms, 0 errors, within budget'], ['pass', '4.2 KiB of 4 MiB, 5 of 256 files, types allowed']] },
      fail: { id: 'ember.retro-sounds', ver: '0.3.0', size: '3.1 MiB', durs: [400, 700, 420, 900, 760, 600], res: [
        ['pass', '11 fields valid, API 1'], ['pass', '38 files, every SHA-256 matches'], ['pass', hashHTML(H2), true],
        ['warn', '<code>oss.hud_txt</code> is not part of API 1 (did you mean <code>oss.hud_text</code>?)', false, 'Fix: rename the call in scripts/main.lua, line 14.'],
        ['pass', 'Loaded in 63 ms, 0 errors, within budget'],
        ['fail', '<code>sounds/loop.wav</code> is 1.4 MiB, over the 512 KiB sound limit (illustrative).', false, 'Fix: shorten it or save it as 8-bit mono, then upload again.']] },
    };
    const WORD = { pass: 'passed', warn: 'warning', fail: 'failed' };
    const pub = $('#publish'), result = $('#rc-result'), size = $('#rc-size'), status = $('#pub-status');
    let token = 0;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    function rowEl(i) { return rcRows.children[i]; }
    function setRow(i, cls, stWord, msg, fix, dur) {
      const li = rowEl(i);
      li.className = 'rc-row ' + cls + (cls === 'wait' ? '' : ' in');
      li.innerHTML = `<span class="n">${i + 1}</span><span class="name">${NAMES6[i]}<span class="lead" aria-hidden="true"></span></span><span class="st">${stWord}</span><span class="msg">${msg || ''}</span>${fix ? `<span class="fix">${fix}</span>` : ''}${dur ? `<span class="bar" aria-hidden="true"></span>` : ''}`;
      if (dur) $('.bar', li).style.setProperty('--dur', dur + 'ms');
    }
    async function run(key, doneFirst = 0) {
      const my = ++token, R = RUNS[key];
      $('#rc-id').textContent = `${R.id} · ${R.ver} · API 1`;
      pub.disabled = true; pub.textContent = `Publish ${R.ver}`; status.textContent = ''; status.className = 'status';
      result.innerHTML = 'Result: <b>checking…</b>'; size.textContent = '';
      rcRows.innerHTML = NAMES6.map(() => '<li></li>').join('');
      NAMES6.forEach((_, i) => setRow(i, 'wait', 'waiting'));
      for (let i = 0; i < 6; i++) {
        const [s, msg, , fix] = R.res[i];
        if (!RM && i >= doneFirst) {
          setRow(i, 'run', 'checking…', '', '', R.durs[i]);
          await sleep(R.durs[i]);
          if (my !== token) return;
        }
        setRow(i, s, WORD[s], msg, fix);
      }
      const fails = R.res.filter((r) => r[0] === 'fail').length, warns = R.res.filter((r) => r[0] === 'warn').length;
      size.textContent = R.size;
      if (fails || warns) {
        result.innerHTML = `Result: <b class="bad">Not publishable</b>: ${fails} check failed${warns ? `, ${warns} warning` : ''}.`;
      } else {
        result.innerHTML = 'Result: <b class="ok">Publishable</b>. Verified for API 1 once published.';
        pub.disabled = false;
      }
    }
    pub.addEventListener('click', () => {
      pub.disabled = true; pub.textContent = 'Published';
      status.className = 'status ok';
      status.textContent = 'Published nova.flag-timer 1.3.0. (Sample: nothing was uploaded.)';
    });
    $('#sample').addEventListener('click', () => run('pass'));
    $('#run-pass').addEventListener('click', () => run('pass'));
    $('#run-fail').addEventListener('click', () => run('fail'));
    const drop = $('#drop'), file = $('#file');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', () => run('pass'));
    file.addEventListener('change', () => { if (file.files.length) run('pass'); });
    run('pass', 3);
  }

  /* ---------------------------------------------------------------- Create */
  const toc = $('#toc');
  if (toc) {
    const links = $$('a', toc), secs = links.map((a) => $(a.getAttribute('href')));
    const sel = $('#toc-sel');
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) { links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); if (sel) sel.value = e.target.id; } });
    }, { rootMargin: '-20% 0px -70% 0px' });
    secs.forEach((s) => s && io.observe(s));
    sel && sel.addEventListener('change', () => $('#' + sel.value).scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }));

    const desc = $('#f-desc'), fld = $('#fld-desc'), prob = $('#prob'), tstate = $('#t-details');
    function check() {
      const ok = desc.value.trim().length > 0;
      fld.classList.toggle('bad', !ok); $('#m-desc').hidden = ok;
      desc.setAttribute('aria-invalid', String(!ok));
      prob.classList.toggle('ok', ok);
      prob.innerHTML = ok ? '<span class="dot" aria-hidden="true"></span><b>No problems.</b> Ready to build.'
        : '<span class="dot" aria-hidden="true"></span><b>1 problem:</b> <a href="#f-desc" id="prob-link">Description is required</a>';
      tstate.textContent = ok ? 'OK' : '1'; tstate.className = 'tstate ' + (ok ? 'ok' : 'bad');
      return ok;
    }
    desc.addEventListener('input', check);
    prob.addEventListener('click', (e) => { if (e.target.closest('#prob-link')) { e.preventDefault(); desc.focus(); desc.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' }); } });
    function build() {
      const bs = $('#b-status');
      if (!check()) { bs.textContent = 'Fix 1 problem first: Description is required.'; bs.className = 'status'; desc.focus(); desc.scrollIntoView({ block: 'center' }); return; }
      const id = $('#f-id').value.trim(), ver = $('#f-ver').value.trim();
      const h = fakeHash(id + ver + desc.value);
      $('#b-id').textContent = `${id} · ${ver} · API 1`;
      const bh = $('#b-hash'); bh.className = ''; bh.innerHTML = hashHTML(h);
      $('#dl').setAttribute('aria-disabled', 'false'); $('#to-hub').setAttribute('aria-disabled', 'false');
      bs.className = 'status ok'; bs.textContent = 'Built. Download it, or publish it to the Hub to run the checks.';
      $('#s-build').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
    }
    $('#build').addEventListener('click', build);
    $('#build-dock').addEventListener('click', build);
    $('#dl').addEventListener('click', (e) => { if (e.currentTarget.getAttribute('aria-disabled') === 'false') { e.preventDefault(); $('#b-status').textContent = 'Sample: the shipped creator saves the zip here.'; } });
    const aq = $('#api-q');
    aq.addEventListener('input', () => { const s = aq.value.toLowerCase(); $$('#api-list li').forEach((li) => { li.hidden = !li.textContent.toLowerCase().includes(s); }); });
    $$('[data-play]').forEach((b) => b.addEventListener('click', () => tones([+b.dataset.play], 0.14)));

    // waveforms (static)
    $$('canvas.wave').forEach((cv) => {
      const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = r.width * dpr; cv.height = r.height * dpr;
      const c = cv.getContext('2d'); c.scale(dpr, dpr);
      const f = +cv.dataset.f / 110, mid = r.height / 2;
      c.fillStyle = '#0E1014';
      for (let x = 0; x < r.width; x += 3) {
        const q = x / r.width, env = Math.exp(-q * 4) * Math.min(1, q * 40);
        const a = Math.abs(Math.sin(q * f * 40)) * env * (mid - 2) + 0.75;
        c.fillRect(x, mid - a, 2, a * 2);
      }
    });

    // ship sheet + spin
    function drawShipAt(c, x, y, size, ang) {
      c.save(); c.translate(x, y); c.rotate(ang - Math.PI / 2); const k = size / 22; c.scale(k, k);
      c.fillStyle = '#FFD447'; c.beginPath();
      c.moveTo(10, 0); c.lineTo(2, -2.2); c.lineTo(-3, -7.5); c.lineTo(-7, -7.5); c.lineTo(-5, -2.2); c.lineTo(-8, -2); c.lineTo(-8, 2); c.lineTo(-5, 2.2); c.lineTo(-7, 7.5); c.lineTo(-3, 7.5); c.lineTo(2, 2.2);
      c.closePath(); c.fill(); c.fillStyle = '#06070B'; c.fillRect(-1, -1, 4, 2); c.restore();
    }
    const sheet = $('#sheet-cv');
    if (sheet) Live.add({ cv: sheet, step() {}, draw() {
      const c = this.ctx, w = this.w, h = this.h; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.fillStyle = '#06070B'; c.fillRect(0, 0, w, h);
      const fw = w / 10, fh = h / 4;
      c.strokeStyle = '#1C2232'; c.lineWidth = 1;
      for (let i = 0; i <= 10; i++) { c.beginPath(); c.moveTo(Math.round(i * fw) + 0.5, 0); c.lineTo(Math.round(i * fw) + 0.5, h); c.stroke(); }
      for (let j = 0; j <= 4; j++) { c.beginPath(); c.moveTo(0, Math.round(j * fh) + 0.5); c.lineTo(w, Math.round(j * fh) + 0.5); c.stroke(); }
      for (let i = 0; i < 40; i++) drawShipAt(c, (i % 10 + 0.5) * fw, (Math.floor(i / 10) + 0.5) * fh, Math.min(fw, fh) * 0.62, (i * 9 * Math.PI) / 180);
      this.paused = true;
    } });
    const spin = $('#spin-cv');
    if (spin) {
      let a = 0.6;
      Live.add({ cv: spin, step(dt) { a += dt * 1.2; }, draw() {
        const c = this.ctx, w = this.w, h = this.h; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        c.fillStyle = '#06070B'; c.fillRect(0, 0, w, h);
        const fr = Math.round((a / (Math.PI * 2)) * 40) % 40;
        drawShipAt(c, w / 2, h / 2, w * 0.42, (fr * 9 * Math.PI) / 180);
        c.font = '500 12px "JetBrains Mono", monospace'; c.fillStyle = '#9AA3B5'; c.textAlign = 'center';
        c.fillText(`frame ${String(fr).padStart(2, '0')}`, w / 2, h - 10);
      } });
    }
  }
})();
