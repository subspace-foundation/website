/* Open SubSpace — Concept A "Radar Room". One file for every page; each part runs only if its
   elements are on the page. Sample data: zones, accounts, uploads and invented packs are placeholders. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DPR = () => Math.min(2, window.devicePixelRatio || 1);
  const YELLOW = "#FFD447", BLUE = "#6FC3FF";
  const C = {
    ground: "#06070B", surface: "#0C0F16", raised: "#131826", line: "#1C2232", line2: "#273049",
    ink: "#EEF1F6", muted: "#9AA3B5", faint: "#7D8699", signal: "#46E0EE", ok: "#5BD49A",
    warn: "#F5B94A", err: "#FF6B5E",
  };
  const FONT = '"Inter Tight", system-ui, sans-serif';
  const MONO = '"JetBrains Mono", ui-monospace, monospace';

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------- data */

  const PACKS = [
    { id: "example.kill-streak", name: "Kill Streak", ver: "1.0.0", line: "Counts your kills without dying: a banner and a rising tone from the second in a row. Type !streak in chat to see the arena's streaks.", kinds: ["HUD", "Sounds"], state: "ok", api: 1, zones: 2, size: 15300, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "streak" },
    { id: "example.arena-clock", name: "Arena Clock", ver: "1.0.0", line: "A small HUD panel: how long you have been in this arena, and how many players are in view.", kinds: ["HUD"], state: "ok", api: 1, zones: 1, size: 1299, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "clock" },
    { id: "nova.flag-timer", name: "Flag Timer", ver: "1.2.0", line: "Shows how long your team has held each flag.", kinds: ["HUD"], state: "ok", api: 1, zones: 0, size: 4198, updated: "2026-12-04", licence: "MIT", author: "nova", thumb: "flag" },
    { id: "orbit.killfeed-plus", name: "Killfeed Plus", ver: "2.0.1", line: "Kill feed with weapon, bounty and streak.", kinds: ["HUD"], state: "ok", api: 1, zones: 1, size: 10035, updated: "2026-11-28", licence: "GPL-2.0-or-later", author: "orbit", thumb: "feed" },
    { id: "example.big-ship", name: "Big Ship", ver: "1.0.0", line: "A larger ship sheet, drawn from code, for a zone to give a ship with SHIP_VISUAL: id 1, 56-pixel frames for a 28-pixel radius.", kinds: ["Ship art"], state: "ok", api: 1, zones: 1, size: 21598, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "ship" },
    { id: "example.zone-commands", name: "Zone Commands", ver: "1.0.0", line: "The zone's commands in a panel on a key: browse them by category and read each one's help. Needs a zone that supports command discovery.", kinds: ["HUD", "Commands"], state: "ok", api: 1, zones: 1, size: 2869, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "cmds" },
    { id: "quill.duel-ladder", name: "Duel Ladder", ver: "1.1.0", line: "!challenge, !accept and a ladder panel.", kinds: ["Commands", "HUD"], state: "ok", api: 1, zones: 1, size: 11878, updated: "2026-11-21", licence: "GPL-2.0-or-later", author: "quill", thumb: "ladder" },
    { id: "example.chimes", name: "Chimes", ver: "1.0.0", line: "Plays a short tone when you enter an arena, when your ship changes and when a player comes into view.", kinds: ["Sounds"], state: "ok", api: 1, zones: 1, size: 12218, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "wave" },
    { id: "example.voice-menu", name: "Voice Menu", ver: "1.0.0", line: "Open a menu, pick a clip, ask the zone to play it for the arena.", kinds: ["HUD", "Commands"], state: "ok", api: 1, zones: 1, size: 6370, updated: "2026-12-02", licence: "GPL-2.0-or-later", author: "Open SubSpace contributors", thumb: "menu" },
    { id: "lumen.minimap-trails", name: "Minimap Trails", ver: "1.0.0", line: "Short trails behind teammates on the radar.", kinds: ["HUD"], state: "ok", api: 1, zones: 1, size: 6861, updated: "2026-11-16", licence: "MIT", author: "lumen", thumb: "trails" },
    { id: "harbor.welcome-panel", name: "Welcome Panel", ver: "1.3.2", line: "A zone's rules and links on first join.", kinds: ["HUD"], state: "ok", api: 1, zones: 1, size: 2458, updated: "2026-11-30", licence: "MIT", author: "harbor", thumb: "panel" },
    { id: "kestrel.warbird-classic", name: "Warbird Classic HD", ver: "1.0.3", line: "A redrawn Warbird sheet at 2×.", kinds: ["Ship art"], state: "ok", api: 1, zones: 0, size: 186368, updated: "2026-11-12", licence: "CC-BY-4.0", author: "kestrel", thumb: "ship2" },
    { id: "tarn.ball-cam", name: "Ball Cam", ver: "0.4.0", line: "Arrow to the ball in powerball arenas.", kinds: ["HUD"], state: "warn", api: 1, zones: 1, size: 3277, updated: "2026-10-20", licence: "MIT", author: "tarn", thumb: "ball" },
    { id: "ember.retro-sounds", name: "Retro Sounds", ver: "0.2.0", line: "The 1997 sound set, re-recorded.", kinds: ["Sounds"], state: "err", api: 1, zones: 0, size: 6186598, updated: "2026-12-01", licence: "CC-BY-4.0", author: "ember", thumb: "wave2" },
  ];
  PACKS.forEach((p, i) => { p.rank = i; });

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = (d) => { const [, m, day] = d.split("-"); return MONTHS[+m - 1] + " " + (+day); };
  const fmtLong = (d) => { const [y, m, day] = d.split("-"); return MONTHS[+m - 1] + " " + (+day) + ", " + y; };
  function fmtSize(b) {
    if (b >= 1048576) return (b / 1048576).toFixed(1) + " MiB";
    const k = b / 1024;
    return (k >= 100 ? Math.round(k) : k.toFixed(1)) + " KiB";
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const zonesText = (n) => n === 0 ? "No zones yet" : n === 1 ? "1 zone" : n + " zones";

  // The Verified mark is the ringed blip, glyph only (see .vok). Failed packs keep the six-cell report:
  // the six checks of the pipeline (manifest, files, content hash, scripts,
  // headless run, limits) as six cells. Lit cells passed; the badge's glyph is the report in small.
  function vmark(cells) {
    let r = "";
    for (let i = 0; i < 6; i++) r += '<rect x="' + (i * 6) + '" y="0" width="4" height="10" rx=".6"' + (cells[i] ? ' class="' + cells[i] + '"' : "") + "/>";
    return '<svg class="vmark" viewBox="0 0 34 10" aria-hidden="true">' + r + "</svg>";
  }
  // Lit always means passed. A failed check keeps its slot, in red, and is named in words.
  const STATE_RANK = { ok: 0, warn: 1, err: 2 };
  function badge(state) {
    if (state === "ok") return '<span class="vok" tabindex="0" role="img" aria-label="Verified pack: passed every check for the API it needs. Not a review of quality." data-tip="Verified pack: passed every check for the API it needs. Not a review of quality."><svg class="vblip" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity=".55"/><path d="M6 2.6l2.7 6.2L6 7.3 3.3 8.8z" fill="currentColor"/></svg></span>';
    if (state === "warn") return '<span class="badge badge-warn"><svg class="vblip" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity=".55"/><path d="M6 2.6l2.7 6.2L6 7.3 3.3 8.8z" fill="currentColor"/></svg>Needs update for API 2</span>';
    return '<span class="badge badge-err" title="Failed the Limits check.">' + vmark(["pass", "pass", "pass", "pass", "pass", "bad"]) + 'Checks failed · Limits</span>';
  }
  // Placeholder content hash for sample packs (the real one exists only for the example packs).
  function fakeHash(id) {
    let h = 2166136261 >>> 0, out = "";
    for (let k = 0; k < 8; k++) { for (const c of id + k) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } out += h.toString(16).padStart(8, "0"); }
    return out;
  }
  const HASH = { "example.kill-streak": "1de9a4d6f7a768d216b737a61fc520c9581c984effe1296f85ff3f9038393a7e" };
  const hashOf = (p) => HASH[p.id] || fakeHash(p.id);

  /* ------------------------------------------------------- frame loop */

  const tasks = new Set();
  let rafId = 0, last = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    let any = false;
    tasks.forEach((t) => {
      if (t.running && t.visible && !document.hidden) { t.tick(dt, now / 1000); any = true; }
    });
    rafId = any ? requestAnimationFrame(frame) : 0;
    if (!any) last = 0;
  }
  function wake() { if (!rafId && !REDUCED) rafId = requestAnimationFrame(frame); }
  function addTask(el, tick, opts = {}) {
    const t = { tick, visible: true, running: opts.running !== false };
    tasks.add(t);
    if (el && "IntersectionObserver" in window) {
      new IntersectionObserver((es) => { t.visible = es[es.length - 1].isIntersecting; if (t.visible) wake(); }, { threshold: 0 }).observe(el);
    }
    wake();
    return t;
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

  function fit(canvas) {
    const r = canvas.getBoundingClientRect();
    const d = DPR();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(d, 0, 0, d, 0, 0);
    return { ctx, w, h };
  }

  /* ------------------------------------------------------------ header */

  const menuBtn = $(".menu-btn");
  if (menuBtn) {
    const nav = $("#nav");
    const set = (open) => {
      menuBtn.setAttribute("aria-expanded", String(open));
      nav.classList.toggle("open", open);
      menuBtn.textContent = open ? "Close" : "Menu";
    };
    menuBtn.addEventListener("click", () => set(menuBtn.getAttribute("aria-expanded") !== "true"));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.classList.contains("open")) { set(false); menuBtn.focus(); } });
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  }
  $$(".signin").forEach((b) => b.addEventListener("click", (e) => e.preventDefault()));

  /* ------------------------------------------------------------ copy */

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const v = b.getAttribute("data-copy");
    const done = () => {
      const old = b.textContent;
      b.textContent = "Copied";
      b.classList.add("done");
      setTimeout(() => { b.textContent = old; b.classList.remove("done"); }, 1400);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(done, done);
    else {
      const ta = document.createElement("textarea");
      ta.value = v; ta.setAttribute("readonly", ""); ta.className = "sr-only";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (_) { /* ignore */ }
      ta.remove(); done();
    }
  });

  /* ------------------------------------------------------------ arena */

  const AW = 64, AH = 40;
  const ARENA = (() => {
    const g = new Uint8Array(AW * AH);
    const set = (x, y) => { if (x >= 0 && y >= 0 && x < AW && y < AH) g[y * AW + x] = 1; };
    const hline = (x0, x1, y) => { for (let x = x0; x <= x1; x++) set(x, y); };
    const vline = (x, y0, y1) => { for (let y = y0; y <= y1; y++) set(x, y); };
    const rect = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) hline(x0, x1, y); };
    hline(0, AW - 1, 0); hline(0, AW - 1, AH - 1); vline(0, 0, AH - 1); vline(AW - 1, 0, AH - 1);
    // flag room 12x8 with doors on the left and right
    hline(26, 37, 16); hline(26, 37, 23);
    vline(26, 16, 18); vline(26, 22, 23); vline(37, 16, 18); vline(37, 22, 23);
    // four L blocks
    hline(9, 17, 9); vline(9, 9, 14);
    hline(46, 54, 9); vline(54, 9, 14);
    hline(9, 17, 30); vline(9, 25, 30);
    hline(46, 54, 30); vline(54, 25, 30);
    // pillars and short walls
    rect(20, 4, 21, 5); rect(42, 4, 43, 5); rect(20, 34, 21, 35); rect(42, 34, 43, 35);
    rect(17, 19, 18, 20); rect(45, 19, 46, 20);
    vline(31, 1, 5); vline(32, 1, 5); vline(31, 34, 38); vline(32, 34, 38);
    const r = rng(7);
    for (let i = 0; i < 10; i++) {
      const x = 3 + Math.floor(r() * 58), y = 3 + Math.floor(r() * 34);
      if ((x > 23 && x < 40 && y > 13 && y < 26)) continue;
      set(x, y);
    }
    return g;
  })();
  const solid = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= AW || iy >= AH) return true;
    return ARENA[iy * AW + ix] === 1;
  };
  const FLAG = { x: 31.5, y: 19.5 };

  function drawWalls(ctx, s, ox, oy, x0 = 0, y0 = 0, x1 = AW, y1 = AH) {
    ctx.fillStyle = "#121726";
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (ARENA[y * AW + x]) ctx.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5);
    }
    ctx.strokeStyle = C.line2;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (!ARENA[y * AW + x]) continue;
      const px = Math.round(ox + x * s) + 0.5, py = Math.round(oy + y * s) + 0.5;
      const q = Math.round(s);
      if (y === 0 || !ARENA[(y - 1) * AW + x]) { ctx.moveTo(px, py); ctx.lineTo(px + q, py); }
      if (y === AH - 1 || !ARENA[(y + 1) * AW + x]) { ctx.moveTo(px, py + q); ctx.lineTo(px + q, py + q); }
      if (x === 0 || !ARENA[y * AW + x - 1]) { ctx.moveTo(px, py); ctx.lineTo(px, py + q); }
      if (x === AW - 1 || !ARENA[y * AW + x + 1]) { ctx.moveTo(px + q, py); ctx.lineTo(px + q, py + q); }
    }
    ctx.stroke();
  }
  function drawGrid(ctx, s, ox, oy, w, h, every = 4) {
    ctx.strokeStyle = "rgba(238,241,246,.04)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= AW; x += every) { const px = Math.round(ox + x * s) + 0.5; if (px > -1 && px < w + 1) { ctx.moveTo(px, 0); ctx.lineTo(px, h); } }
    for (let y = 0; y <= AH; y += every) { const py = Math.round(oy + y * s) + 0.5; if (py > -1 && py < h + 1) { ctx.moveTo(0, py); ctx.lineTo(w, py); } }
    ctx.stroke();
  }
  function drawShip(ctx, x, y, a, col, L, alpha = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(L * 0.55, 0);
    ctx.lineTo(-L * 0.45, L * 0.4);
    ctx.lineTo(-L * 0.2, 0);
    ctx.lineTo(-L * 0.45, -L * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  function clearLine(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d * 2);
    for (let i = 1; i < n; i++) if (solid(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
    return true;
  }

  /* ---------------------------------------------------- home: radar */

  const radar = $("#radar");
  if (radar) initRadar(radar);

  function initRadar(canvas) {
    const hero = canvas.closest(".hero");
    const tagLayer = $("#tags");
    const R = rng(7);
    const ships = [];
    const bullets = [];
    const rings = [];
    const labels = [];
    const flag = { team: -1, since: 0 };
    let simT = 0;

    function spawnPoint(team) {
      for (let i = 0; i < 50; i++) {
        const x = team === 0 ? 2 + R() * 5 : AW - 7 + R() * 5;
        const y = 2 + R() * (AH - 4);
        if (!solid(x, y) && !solid(x + .5, y) && !solid(x - .5, y)) return { x, y };
      }
      return { x: team === 0 ? 4 : AW - 4, y: AH / 2 };
    }
    function openPoint() {
      for (let i = 0; i < 60; i++) {
        const x = 12 + R() * 40, y = 4 + R() * 32;
        if (!solid(x, y)) return { x, y };
      }
      return { x: 20, y: 20 };
    }
    for (let i = 0; i < 24; i++) {
      const team = i % 2;
      const sp = i < 12 ? spawnPoint(team) : openPoint();
      ships.push({
        id: i, team, x: sp.x, y: sp.y, px: sp.x, py: sp.y, vx: 0, vy: 0,
        a: team === 0 ? 0 : Math.PI, pa: 0, alive: true, respawn: 0, cool: R(), streak: 0,
        wx: 0, wy: 0, wt: 0,
      });
    }

    function newWander(s) {
      if (R() < 0.3) { s.wx = FLAG.x + (R() - .5) * 6; s.wy = FLAG.y + (R() - .5) * 4; }
      else { const p = openPoint(); s.wx = p.x; s.wy = p.y; }
      s.wt = 4 + R() * 5;
    }

    function step(dt) {
      simT += dt;
      for (const s of ships) {
        s.px = s.x; s.py = s.y; s.pa = s.a;
        if (!s.alive) {
          s.respawn -= dt;
          if (s.respawn <= 0) {
            const p = spawnPoint(s.team);
            Object.assign(s, { x: p.x, y: p.y, px: p.x, py: p.y, vx: 0, vy: 0, alive: true, a: s.team === 0 ? 0 : Math.PI, streak: 0, wt: 0 });
            s.pa = s.a;
          }
          continue;
        }
        let target = null, td = 14;
        for (const o of ships) {
          if (!o.alive || o.team === s.team) continue;
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d < td && clearLine(s.x, s.y, o.x, o.y)) { td = d; target = o; }
        }
        let want;
        if (target) {
          want = Math.atan2(target.y - s.y, target.x - s.x);
          if (td < 3.2) want += (s.id % 2 ? 1 : -1) * 1.2;
        } else {
          s.wt -= dt;
          if (s.wt <= 0 || Math.hypot(s.wx - s.x, s.wy - s.y) < 1.5) newWander(s);
          want = Math.atan2(s.wy - s.y, s.wx - s.x);
        }
        // feelers
        const f = (off, d) => solid(s.x + Math.cos(s.a + off) * d, s.y + Math.sin(s.a + off) * d);
        if (f(0, 2.4) || f(0.45, 1.8) || f(-0.45, 1.8)) {
          const l = f(-0.7, 2.2), r = f(0.7, 2.2);
          want = s.a + (l && !r ? 1.4 : r && !l ? -1.4 : (s.id % 2 ? 1.6 : -1.6));
        }
        const turn = Math.max(-4 * dt, Math.min(4 * dt, angDiff(s.a, want)));
        s.a += turn;
        const thrust = Math.abs(angDiff(s.a, want)) < 1 ? 11 : 4;
        s.vx += Math.cos(s.a) * thrust * dt;
        s.vy += Math.sin(s.a) * thrust * dt;
        const sp = Math.hypot(s.vx, s.vy);
        if (sp > 6) { s.vx *= 6 / sp; s.vy *= 6 / sp; }
        s.vx *= 0.992; s.vy *= 0.992;
        const nx = s.x + s.vx * dt;
        if (solid(nx + Math.sign(s.vx) * 0.4, s.y)) s.vx = -s.vx * 0.6; else s.x = nx;
        const ny = s.y + s.vy * dt;
        if (solid(s.x, ny + Math.sign(s.vy) * 0.4)) s.vy = -s.vy * 0.6; else s.y = ny;

        s.cool -= dt;
        if (target && td < 9 && s.cool <= 0 && Math.abs(angDiff(s.a, Math.atan2(target.y - s.y, target.x - s.x))) < 0.175) {
          bullets.push({ x: s.x + Math.cos(s.a) * .6, y: s.y + Math.sin(s.a) * .6, vx: s.vx * .4 + Math.cos(s.a) * 18, vy: s.vy * .4 + Math.sin(s.a) * 18, life: .6, team: s.team, owner: s, trail: [] });
          s.cool = 0.55 + R() * 0.45;
        }
        if (Math.hypot(FLAG.x - s.x, FLAG.y - s.y) < 0.9 && flag.team !== s.team) { flag.team = s.team; flag.since = simT; }
      }
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.trail.unshift({ x: b.x, y: b.y });
        if (b.trail.length > 3) b.trail.pop();
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        let dead = b.life <= 0 || solid(b.x, b.y);
        if (!dead) {
          for (const o of ships) {
            if (!o.alive || o.team === b.team) continue;
            if (Math.hypot(o.x - b.x, o.y - b.y) < 0.6) {
              o.alive = false; o.respawn = 2.5;
              rings.push({ x: o.x, y: o.y, col: b.team === 0 ? YELLOW : BLUE, t: 0 });
              const k = b.owner;
              if (k.alive) { k.streak++; if (k.streak >= 2) streakLabel(k); }
              o.streak = 0;
              dead = true;
              break;
            }
          }
        }
        if (dead) bullets.splice(i, 1);
      }
      if (!labels.length && Math.floor(simT * 30) % 75 === 0) ensureLabel(2.6);
      for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > .4) rings.splice(i, 1); }
      for (let i = labels.length - 1; i >= 0; i--) {
        const l = labels[i];
        l.life -= dt;
        if (!l.ship.alive && l.life > .3) l.life = .3;
        if (l.life <= 0) { l.el.remove(); labels.splice(i, 1); }
      }
    }

    // ---- camera + exclusion zones
    let W = 1, H = 1, S = 10, OX = 0, OY = 0, ctx, wallsLayer, excl = [];
    function layout() {
      const f = fit(canvas);
      ctx = f.ctx; W = f.w; H = f.h;
      S = Math.max(W / AW, H / AH) * (W < 600 ? 1.25 : 1);
      OX = (W - AW * S) / 2;
      OY = (H - AH * S) / 2;
      if (W < 600) OY = Math.min(0, Math.max(H - AH * S, H * .3 - FLAG.y * S));
      wallsLayer = document.createElement("canvas");
      const d = DPR();
      wallsLayer.width = Math.round(W * d); wallsLayer.height = Math.round(H * d);
      const wc = wallsLayer.getContext("2d");
      wc.setTransform(d, 0, 0, d, 0, 0);
      drawGrid(wc, S, OX, OY, W, H);
      drawWalls(wc, S, OX, OY);
      const hb = hero.getBoundingClientRect();
      excl = $$(".hero-copy .wrap > *, .hud-clock, .site-header .wrap").map((el) => {
        const r = el.getBoundingClientRect();
        return { x0: r.left - hb.left - 24, y0: r.top - hb.top - 24, x1: r.right - hb.left + 24, y1: r.bottom - hb.top + 24 };
      });
    }
    const toScreen = (x, y) => [OX + x * S, OY + y * S];
    const blocked = (sx, sy, w = 190, h = 30) => sx < 12 || sy < 12 || sx + w > W - 12 || sy + h > H - 12 ||
      excl.some((r) => sx + w > r.x0 && sx < r.x1 && sy + h > r.y0 && sy < r.y1);

    function makeTag(html) {
      const a = document.createElement("a");
      a.className = "tag";
      a.href = "pack.html";
      a.innerHTML = html;
      tagLayer.appendChild(a);
      return a;
    }
    function streakLabel(s, life = 1.8) {
      if (labels.some((l) => l.ship === s)) {
        const l = labels.find((q) => q.ship === s);
        l.life = life; l.el.innerHTML = "<b>Kill Streak</b><span class=sep>·</span>" + s.streak + " in a row";
        return;
      }
      if (labels.length >= 3) return;
      const [sx, sy] = toScreen(s.x, s.y);
      if (blocked(sx + 18, sy - 30)) return;
      const el = makeTag("<b>Kill Streak</b><span class=sep>·</span>" + s.streak + " in a row");
      el.setAttribute("aria-label", "Kill Streak pack: " + s.streak + " kills in a row");
      labels.push({ ship: s, life, el });
    }
    const flagTag = makeTag("<b>Flag Timer</b><span class=sep>·</span><span class=num>0:00</span>");
    flagTag.href = "hub.html";
    const flagNum = flagTag.querySelector(".num");

    let alpha = 1;
    function render() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = C.ground;
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(wallsLayer, 0, 0, W, H);
      const L = Math.max(12, Math.min(15, S * 0.64));
      const lerp = (a, b) => a + (b - a) * alpha;

      // flag
      const [fx, fy] = toScreen(FLAG.x, FLAG.y);
      const fs = Math.max(6, S * .42);
      const fcol = flag.team === 0 ? YELLOW : flag.team === 1 ? BLUE : C.muted;
      ctx.strokeStyle = fcol; ctx.globalAlpha = .35; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(fx - fs) + .5, Math.round(fy - fs) + .5, Math.round(fs * 2), Math.round(fs * 2));
      ctx.globalAlpha = 1; ctx.fillStyle = fcol;
      ctx.fillRect(Math.round(fx - fs / 2), Math.round(fy - fs / 2), Math.round(fs), Math.round(fs));

      // bullets
      for (const b of bullets) {
        const col = b.team === 0 ? YELLOW : BLUE;
        ctx.fillStyle = col;
        b.trail.forEach((p, i) => {
          ctx.globalAlpha = .45 - i * .14;
          const [x, y] = toScreen(p.x, p.y);
          ctx.fillRect(x - 1, y - 1, 2, 2);
        });
        ctx.globalAlpha = 1;
        const [x, y] = toScreen(b.x, b.y);
        ctx.fillRect(x - 1.25, y - 1.25, 2.5, 2.5);
      }
      // ships
      for (const s of ships) {
        if (!s.alive) continue;
        const [x, y] = toScreen(lerp(s.px, s.x), lerp(s.py, s.y));
        drawShip(ctx, x, y, s.pa + angDiff(s.pa, s.a) * alpha, s.team === 0 ? YELLOW : BLUE, L);
      }
      // death rings
      for (const r of rings) {
        const [x, y] = toScreen(r.x, r.y);
        const k = r.t / .4;
        ctx.strokeStyle = r.col; ctx.globalAlpha = 1 - k; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, 1 + 13 * k, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // labels + leaders
      ctx.strokeStyle = C.line2; ctx.lineWidth = 1;
      for (const l of labels) {
        const s = l.ship;
        const [x, y] = toScreen(lerp(s.px, s.x), lerp(s.py, s.y));
        const tx = Math.round(x + 18), ty = Math.round(y - 30);
        l.el.style.transform = "translate(" + tx + "px," + ty + "px)";
        if (blocked(tx, ty, l.el.offsetWidth || 170, 26) && l.life > .3) l.life = .3;
        l.el.classList.toggle("fading", l.life < .3);
        ctx.globalAlpha = l.life < .3 ? l.life / .3 : 1;
        ctx.beginPath(); ctx.moveTo(x + 4, y - 4); ctx.lineTo(tx, ty + 12); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const ftx = Math.round(fx + 20), fty = Math.round(fy - 62);
      flagTag.style.transform = "translate(" + ftx + "px," + fty + "px)";
      const fHide = blocked(ftx, fty, 130, 26);
      flagTag.hidden = fHide;
      if (!fHide) { ctx.beginPath(); ctx.moveTo(fx + fs * .6, fy - fs * .6); ctx.lineTo(ftx, fty + 12); ctx.stroke(); }
      const held = flag.team < 0 ? 0 : Math.floor(simT - flag.since);
      flagNum.textContent = Math.floor(held / 60) + ":" + String(held % 60).padStart(2, "0");
    }

    function ensureLabel(life) {
      if (labels.length) return;
      const cand = ships.filter((s) => s.alive).map((s) => [s, toScreen(s.x, s.y)])
        .filter(([, p]) => !blocked(p[0] + 18, p[1] - 30));
      cand.sort((a, b) => Math.abs(a[1][0] - W * .62) - Math.abs(b[1][0] - W * .62));
      if (cand[0]) { cand[0][0].streak = Math.max(3, cand[0][0].streak); streakLabel(cand[0][0], life); }
    }

    layout();
    const DT = 1 / 30;
    for (let i = 0; i < (REDUCED ? 300 : 260); i++) step(DT);
    if (flag.team < 0) { flag.team = 0; }
    flag.since = simT - 42;
    ensureLabel(REDUCED ? 999 : 8);
    render();
    if (document.fonts) document.fonts.ready.then(() => { layout(); render(); });

    let acc = 0;
    if (!REDUCED) {
      addTask(canvas, (dt) => {
        acc += dt;
        while (acc >= DT) { step(DT); acc -= DT; }
        alpha = acc / DT;
        render();
      });
    }
    let ro = null;
    if ("ResizeObserver" in window) {
      let first = true;
      ro = new ResizeObserver(() => { if (first) { first = false; return; } layout(); render(); });
      ro.observe(canvas);
    }

    // Arena Clock HUD overlay
    const clock = $("#hc-time"), view = $("#hc-view");
    if (clock) {
      let sec = 4 * 60 + 12;
      const upd = () => {
        clock.textContent = String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
        const n = Math.max(0, ships.filter((s) => s.alive && Math.abs(s.x - FLAG.x) < 16 && Math.abs(s.y - FLAG.y) < 10).length - 1);
        view.textContent = n;
      };
      upd();
      if (!REDUCED) setInterval(() => { if (!document.hidden) { sec++; upd(); } }, 1000);
    }
  }

  /* -------------------------------------------- pack page: live stage */

  const stage = $("#stage");
  if (stage) initStage(stage);

  function initStage(canvas) {
    const P = { x: 21.4, y: 19.6 };
    const CYCLE = 25;
    const KILLS = [4.5, 9.5, 14.5, 19.5];
    const DEATH = 24.5;
    const yel = (t) => ({ x: P.x + 1.4 * Math.cos(t * .55), y: P.y + 1.0 * Math.sin(t * .8) });
    const blu = (i, t) => {
      const w = i === 0 ? .34 : -.27, ph = i === 0 ? 0 : Math.PI + .6, r = i === 0 ? 3.3 : 2.9;
      return { x: P.x + .4 + r * Math.cos(t * w + ph), y: P.y + r * 1.25 * Math.sin(t * w + ph) };
    };
    const victim = (k) => k % 2;
    function state(t) {
      const u = ((t % CYCLE) + CYCLE) % CYCLE;
      const base = t - u;
      const st = { u, yAlive: !(u >= DEATH || u < 1.0), bAlive: [true, true], fade: [1, 1], streak: 0, banner: null, bullets: [], rings: [] };
      let k = 0;
      KILLS.forEach((kt, i) => { if (u >= kt) k = i + 1; });
      st.streak = u >= DEATH || u < 1.0 ? 0 : k;
      KILLS.forEach((kt, i) => {
        const v = victim(i);
        if (u >= kt && u < kt + 2.5) { st.bAlive[v] = false; }
        if (u >= kt + 2.5 && u < kt + 3) st.fade[v] = (u - kt - 2.5) / .5;
        if (u >= kt - .35 && u < kt) {
          const f = (u - (kt - .35)) / .35;
          const a = yel(base + kt - .35), b = blu(v, base + kt);
          st.bullets.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, col: YELLOW });
        }
        if (u >= kt && u < kt + .4) { const b = blu(v, base + kt); st.rings.push({ x: b.x, y: b.y, k: (u - kt) / .4, col: YELLOW }); }
        if (i >= 1 && u >= kt && u < kt + 2.6) st.banner = { text: (i + 1) + " in a row", k: u - kt };
      });
      if (u >= DEATH - .35 && u < DEATH) {
        const f = (u - (DEATH - .35)) / .35, a = blu(1, base + DEATH - .35), b = yel(base + DEATH);
        st.bullets.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, col: BLUE });
      }
      if (u >= DEATH && u < DEATH + .4) { const b = yel(base + DEATH); st.rings.push({ x: b.x, y: b.y, k: (u - DEATH) / .4, col: BLUE }); }
      if (u >= DEATH && u < CYCLE) st.banner = { text: "Streak of 4 ended", k: u - DEATH, quiet: true };
      // misses from the blues
      for (let i = 0; i < 2; i++) {
        const per = i ? 2.3 : 1.9, off = i ? .7 : 0;
        const m = ((u + off) % per);
        if (m < .45 && st.bAlive[i] && st.yAlive) {
          const a = blu(i, t - m), y = yel(t - m);
          const dir = Math.atan2(y.y - a.y, y.x - a.x) + (i ? .22 : -.2);
          const d = m * 16;
          st.bullets.push({ x: a.x + Math.cos(dir) * d, y: a.y + Math.sin(dir) * d, col: BLUE, fade: 1 - m / .45 });
        }
      }
      return st;
    }
    const VIEW_W = 21;
    let ctx, W, H, S, OX, OY, wallsLayer;
    function layout() {
      const f = fit(canvas); ctx = f.ctx; W = f.w; H = f.h;
      S = W / VIEW_W;
      const cx = 23.5, cy = 19.6;
      OX = W / 2 - cx * S; OY = H / 2 - cy * S;
      wallsLayer = document.createElement("canvas");
      const d = DPR();
      wallsLayer.width = Math.round(W * d); wallsLayer.height = Math.round(H * d);
      const wc = wallsLayer.getContext("2d"); wc.setTransform(d, 0, 0, d, 0, 0);
      drawGrid(wc, S, OX, OY, W, H, 2);
      drawWalls(wc, S, OX, OY, 8, 10, 40, 30);
    }
    const scr = (p) => [OX + p.x * S, OY + p.y * S];
    function render(t) {
      const st = state(t);
      ctx.fillStyle = C.ground; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(wallsLayer, 0, 0, W, H);
      const L = Math.max(14, S * .62);
      const y = yel(t), yn = yel(t + .05);
      const tgt = blu(victim(Math.min(3, KILLS.findIndex((k) => st.u < k) < 0 ? 3 : KILLS.findIndex((k) => st.u < k))), t);
      const ya = Math.atan2(tgt.y - y.y, tgt.x - y.x);
      for (const b of st.bullets) {
        const [x, yy] = scr(b);
        ctx.globalAlpha = b.fade == null ? 1 : b.fade;
        ctx.fillStyle = b.col; ctx.beginPath(); ctx.arc(x, yy, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 2; i++) {
        if (!st.bAlive[i]) continue;
        const b = blu(i, t), bn = blu(i, t + .05);
        const toY = Math.atan2(y.y - b.y, y.x - b.x), mv = Math.atan2(bn.y - b.y, bn.x - b.x);
        const [x, yy] = scr(b);
        drawShip(ctx, x, yy, mv + angDiff(mv, toY) * .7, BLUE, L, st.fade[i]);
      }
      // far-off traffic: other ships in the arena, dimmed
      for (let i = 0; i < 4; i++) {
        const tt = t * (.18 + i * .03) + i * 1.7;
        const p = { x: 29 + (i % 2 ? 5 : 2) * Math.cos(tt) + (i > 1 ? 2 : 0), y: 19.5 + 2.2 * Math.sin(tt * 1.3 + i) };
        const p2 = { x: 29 + (i % 2 ? 5 : 2) * Math.cos(tt + .01) + (i > 1 ? 2 : 0), y: 19.5 + 2.2 * Math.sin((tt + .01) * 1.3 + i) };
        const [x, yy] = scr(p);
        drawShip(ctx, x, yy, Math.atan2(p2.y - p.y, p2.x - p.x), i % 2 ? BLUE : YELLOW, L * .8, .45);
      }
      if (st.yAlive) {
        const [x, yy] = scr(y);
        drawShip(ctx, x, yy, ya, YELLOW, L);
        ctx.font = "500 12px " + MONO; ctx.fillStyle = C.muted; ctx.textAlign = "center";
        ctx.fillText("you", x, yy + L + 8);
        void yn;
      }
      for (const r of st.rings) {
        const [x, yy] = scr(r);
        ctx.strokeStyle = r.col; ctx.globalAlpha = 1 - r.k; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, yy, 2 + 22 * r.k, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // HUD banner (what the pack draws)
      if (st.banner) {
        const b = st.banner;
        const a = Math.min(1, b.k / .12) * Math.min(1, (2.6 - b.k) / .3);
        const big = W > 520;
        ctx.font = "600 " + (big ? 22 : 17) + "px " + FONT;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const tw = ctx.measureText(b.text).width;
        const bw = tw + (big ? 40 : 28), bh = big ? 44 : 34, bx = W / 2 - bw / 2, by = big ? 28 : 18;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = "rgba(6,7,11,.72)";
        roundRect(ctx, bx, by, bw, bh, 8); ctx.fill();
        ctx.strokeStyle = b.quiet ? C.line2 : "rgba(255,212,71,.35)"; ctx.lineWidth = 1; roundRect(ctx, bx + .5, by + .5, bw - 1, bh - 1, 8); ctx.stroke();
        ctx.fillStyle = b.quiet ? C.muted : C.ink;
        ctx.fillText(b.text, W / 2, by + bh / 2 + 1);
        ctx.globalAlpha = 1; ctx.textBaseline = "alphabetic";
      }
      // corner readout like the pack's !streak
      ctx.font = "400 12px " + MONO; ctx.textAlign = "right"; ctx.fillStyle = C.faint;
      ctx.fillText("streak " + st.streak, W - 16, 26);
    }
    layout();
    const T0 = REDUCED ? 15.0 : 14.85;
    const start = performance.now() / 1000;
    render(T0);
    if (document.fonts) document.fonts.ready.then(() => { layout(); render(T0 + (REDUCED ? 0 : performance.now() / 1000 - start)); });
    if (!REDUCED) addTask(canvas, (dt, now) => render(T0 + now - start));
    if ("ResizeObserver" in window) {
      let first = true;
      new ResizeObserver(() => { if (first) { first = false; return; } layout(); render(T0 + performance.now() / 1000 - start); }).observe(canvas);
    }
    const tone = $("#tone");
    if (tone) tone.addEventListener("click", () => playRising(tone));
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  let audio = null;
  function playRising(btn, freqs = [523.25, 659.25, 783.99]) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime + .02;
      freqs.forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = "sine"; o.frequency.value = f;
        const s = t0 + i * .16;
        g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(.18, s + .015); g.gain.exponentialRampToValueAtTime(.0008, s + .32);
        o.connect(g).connect(audio.destination); o.start(s); o.stop(s + .34);
      });
      if (btn) { btn.setAttribute("aria-pressed", "true"); setTimeout(() => btn.setAttribute("aria-pressed", "false"), 700); }
    } catch (_) { /* no audio */ }
  }

  /* ----------------------------------------------- pack thumbnails */

  const THUMBS = {
    streak(ctx, w, h, t) {
      field(ctx, w, h);
      drawShip(ctx, w * .3 + Math.sin(t * 1.4) * 3, h * .66, -.4, YELLOW, 9);
      drawShip(ctx, w * .78, h * .78 + Math.cos(t) * 2, Math.PI + .3, BLUE, 8, .8);
      const n = 2 + Math.floor(t / 1.4) % 3;
      chip(ctx, w / 2, h * .28, n + " in a row", w);
    },
    clock(ctx, w, h, t) {
      field(ctx, w, h);
      const s = 252 + Math.floor(t);
      panel(ctx, w * .12, h * .2, w * .76, h * .6);
      txt(ctx, String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"), w * .2, h * .46, w, C.ink, "left");
      txt(ctx, (6 + Math.floor(t / 3) % 3) + " in view", w * .2, h * .68, w, C.muted, "left", .8);
    },
    flag(ctx, w, h, t) {
      field(ctx, w, h);
      ctx.fillStyle = YELLOW; ctx.fillRect(w * .2, h * .38, h * .22, h * .22);
      ctx.strokeStyle = "rgba(255,212,71,.35)"; ctx.strokeRect(w * .2 - 3.5, h * .38 - 3.5, h * .22 + 7, h * .22 + 7);
      const s = 42 + Math.floor(t);
      txt(ctx, Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"), w * .78, h * .56, w, C.ink, "right");
    },
    feed(ctx, w, h, t) {
      field(ctx, w, h);
      const off = Math.floor(t / 1.2);
      for (let i = 0; i < 3; i++) {
        const y = h * (.28 + i * .22);
        const k = (i + off) % 3;
        ctx.globalAlpha = 1 - i * .25;
        ctx.fillStyle = k % 2 ? BLUE : YELLOW; ctx.fillRect(w * .12, y - 2, w * .22, 3);
        ctx.fillStyle = C.faint; ctx.fillRect(w * .38, y - 2, w * .1, 3);
        ctx.fillStyle = k % 2 ? YELLOW : BLUE; ctx.fillRect(w * .52, y - 2, w * .2, 3);
        ctx.fillStyle = C.muted; ctx.fillRect(w * .76, y - 2, w * .1, 3);
      }
      ctx.globalAlpha = 1;
    },
    ship(ctx, w, h, t) { field(ctx, w, h); hull(ctx, w / 2, h / 2, h * .36, t * .9 - .5, C.ink); },
    ship2(ctx, w, h, t) { field(ctx, w, h); hull(ctx, w / 2, h / 2, h * .36, t * .9 + .9, YELLOW, true); },
    cmds(ctx, w, h, t) { list(ctx, w, h, t, 4, 1.1); },
    menu(ctx, w, h, t) { list(ctx, w, h, t, 3, .9, true); },
    ladder(ctx, w, h, t) {
      field(ctx, w, h);
      const hi = Math.floor(t / 1.1) % 4;
      for (let i = 0; i < 4; i++) {
        const y = h * (.2 + i * .19);
        if (i === hi) { ctx.fillStyle = "rgba(70,224,238,.16)"; ctx.fillRect(w * .1, y - 4, w * .8, 9); }
        ctx.fillStyle = C.faint; ctx.fillRect(w * .14, y - 1, 4, 3);
        ctx.fillStyle = i === hi ? C.ink : C.muted; ctx.fillRect(w * .24, y - 1, w * (.4 - i * .05), 3);
        ctx.fillStyle = C.muted; ctx.fillRect(w * .76, y - 1, w * .08, 3);
      }
    },
    wave(ctx, w, h, t) { bars(ctx, w, h, t, 11); },
    wave2(ctx, w, h, t) { bars(ctx, w, h, t, 29); },
    trails(ctx, w, h, t) {
      field(ctx, w, h);
      for (let k = 0; k < 3; k++) {
        const ph = k * 2.1;
        for (let i = 6; i >= 0; i--) {
          const tt = t - i * .12 + ph;
          const x = w / 2 + Math.cos(tt * .9) * w * .3, y = h / 2 + Math.sin(tt * 1.3) * h * .3;
          ctx.globalAlpha = i ? .5 - i * .07 : 1;
          ctx.fillStyle = k === 2 ? BLUE : YELLOW;
          const r = i ? 1.2 : 2.2; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      ctx.globalAlpha = 1;
    },
    panel(ctx, w, h, t) {
      field(ctx, w, h);
      panel(ctx, w * .18, h * .14, w * .64, h * .72);
      ctx.fillStyle = C.ink; ctx.fillRect(w * .26, h * .3, w * .3, 3);
      for (let i = 0; i < 3; i++) { ctx.fillStyle = C.muted; ctx.fillRect(w * .26, h * (.46 + i * .13), w * (.44 - i * .08), 2); }
      ctx.fillStyle = "rgba(70,224,238,.8)"; ctx.fillRect(w * .26, h * .46 + 2 + (Math.floor(t) % 3) * h * .13, w * .06, 1);
    },
    ball(ctx, w, h, t) {
      field(ctx, w, h);
      const bx = w * .76 + Math.cos(t * .8) * 6, by = h * .32 + Math.sin(t * 1.1) * 5;
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(bx, by, 3, 0, Math.PI * 2); ctx.fill();
      const cx = w * .32, cy = h * .62, a = Math.atan2(by - cy, bx - cx);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.strokeStyle = C.signal; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.moveTo(3, -4); ctx.lineTo(8, 0); ctx.lineTo(3, 4); ctx.stroke();
      ctx.restore();
    },
  };
  function field(ctx, w, h) {
    ctx.fillStyle = C.ground; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(238,241,246,.045)"; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 8; x < w; x += 12) { ctx.moveTo(Math.round(x) + .5, 0); ctx.lineTo(Math.round(x) + .5, h); }
    for (let y = 6; y < h; y += 12) { ctx.moveTo(0, Math.round(y) + .5); ctx.lineTo(w, Math.round(y) + .5); }
    ctx.stroke();
  }
  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = "rgba(12,15,22,.95)"; roundRect(ctx, x, y, w, h, 3); ctx.fill();
    ctx.strokeStyle = C.line2; ctx.lineWidth = 1; roundRect(ctx, x + .5, y + .5, w - 1, h - 1, 3); ctx.stroke();
  }
  function txt(ctx, s, x, y, w, col, al, sc = 1) {
    ctx.font = "500 " + Math.round(Math.max(9, w * .12) * sc) + "px " + MONO;
    ctx.fillStyle = col; ctx.textAlign = al; ctx.textBaseline = "middle"; ctx.fillText(s, x, y); ctx.textBaseline = "alphabetic";
  }
  function chip(ctx, x, y, s, w) {
    ctx.font = "600 " + Math.round(Math.max(9, w * .1)) + "px " + FONT;
    const tw = ctx.measureText(s).width + 10, th = Math.max(13, w * .16);
    ctx.fillStyle = "rgba(6,7,11,.8)"; roundRect(ctx, x - tw / 2, y - th / 2, tw, th, 3); ctx.fill();
    ctx.strokeStyle = "rgba(255,212,71,.35)"; roundRect(ctx, x - tw / 2 + .5, y - th / 2 + .5, tw - 1, th - 1, 3); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(s, x, y + .5); ctx.textBaseline = "alphabetic";
  }
  function list(ctx, w, h, t, n, per, digits) {
    field(ctx, w, h);
    panel(ctx, w * .14, h * .1, w * .72, h * .8);
    const hi = Math.floor(t / per) % n;
    for (let i = 0; i < n; i++) {
      const y = h * .1 + h * .8 * (i + .7) / (n + .4);
      if (i === hi) { ctx.fillStyle = "rgba(70,224,238,.16)"; ctx.fillRect(w * .18, y - 4, w * .64, 8); }
      if (digits) { ctx.fillStyle = C.signal; ctx.fillRect(w * .22, y - 1, 3, 3); }
      ctx.fillStyle = i === hi ? C.ink : C.muted;
      ctx.fillRect(w * (digits ? .3 : .22), y - 1, w * (.4 - (i % 3) * .07), 2);
    }
  }
  function bars(ctx, w, h, t, seed) {
    field(ctx, w, h);
    const r = rng(seed), n = 22, bw = (w * .76) / n;
    const play = (t * .45) % 1.2;
    for (let i = 0; i < n; i++) {
      const env = Math.sin(Math.PI * (i + .5) / n) * (.4 + r() * .6);
      const pulse = .75 + .25 * Math.sin(t * 6 + i * .8);
      const bh = Math.max(2, h * .62 * env * pulse);
      ctx.fillStyle = i / n < play ? C.signal : C.muted;
      ctx.globalAlpha = i / n < play ? .95 : .55;
      ctx.fillRect(w * .12 + i * bw, h / 2 - bh / 2, Math.max(1.5, bw - 1.5), bh);
    }
    ctx.globalAlpha = 1;
  }
  const HULL = [[1, 0], [.45, .12], [.15, .18], [-.1, .62], [-.45, .7], [-.35, .25], [-.7, .2], [-.6, 0], [-.7, -.2], [-.35, -.25], [-.45, -.7], [-.1, -.62], [.15, -.18], [.45, -.12]];
  function hull(ctx, x, y, r, a, col, filled) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.beginPath();
    HULL.forEach(([px, py], i) => (i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r)));
    ctx.closePath();
    if (filled) { ctx.fillStyle = "rgba(255,212,71,.2)"; ctx.fill(); }
    ctx.strokeStyle = col; ctx.lineWidth = 1.25; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(.55 * r, 0); ctx.lineTo(-.4 * r, 0); ctx.strokeStyle = "rgba(238,241,246,.3)"; ctx.stroke();
    ctx.restore();
  }

  function mountThumb(canvas) {
    const fn = THUMBS[canvas.dataset.thumb];
    if (!fn) return;
    const host = canvas.closest("a, .thumb-host, .pitem") || canvas;
    let t = 1.6, f;
    const draw = () => { f = fit(canvas); f.ctx.clearRect(0, 0, f.w, f.h); fn(f.ctx, f.w, f.h, t); };
    draw();
    if (document.fonts) document.fonts.ready.then(draw);
    if (REDUCED) return;
    const task = addTask(null, (dt) => { t += dt; fn(f.ctx, f.w, f.h, t); }, { running: false });
    const on = () => { task.running = true; wake(); };
    const off = () => { task.running = false; };
    host.addEventListener("pointerenter", on); host.addEventListener("pointerleave", off);
    host.addEventListener("focus", on); host.addEventListener("blur", off);
  }

  const HEAD_HTML = '<div class="phead" aria-hidden="true"><span></span><span>Pack</span><span>Checks</span><span>Version</span><span>API</span><span class="r">Zones</span><span class="r">Size</span><span class="r">Updated</span><span></span></div>';
  function rowHTML(p) {
    const h = hashOf(p), xid = "x-" + p.id.replace(/\W/g, "-");
    return '<div class="pitem" data-id="' + p.id + '"><div class="prow">' +
      '<canvas class="thumb" data-thumb="' + p.thumb + '" aria-hidden="true"></canvas>' +
      '<div class="prow-main"><h3><a class="prow-link" href="pack.html">' + esc(p.name) + '</a><span class="pid">' + p.id + "</span></h3>" +
      '<p class="line">' + esc(p.line) + "</p>" +
      '<p class="meta"><span class="kinds">' + p.kinds.join(" · ") + "</span> · " + esc(p.author) + " · " + p.licence + "</p></div>" +
      '<div class="prow-state">' + badge(p.state) + "</div>" +
      '<span class="c c-ver"><span class="k">Version </span>' + p.ver + "</span>" +
      '<span class="c c-api"><span class="k">API </span>' + p.api + "</span>" +
      '<span class="c c-z r' + (p.zones ? "" : " none") + '"><span class="k">Zones </span>' + p.zones + "</span>" +
      '<span class="c c-sz r">' + fmtSize(p.size) + "</span>" +
      '<span class="c c-up r"><time datetime="' + p.updated + '" title="' + fmtLong(p.updated) + '">' + fmtDate(p.updated) + "</time></span>" +
      '<button type="button" class="prow-more" aria-expanded="false" aria-controls="' + xid + '"><span class="sr-only">Details for ' + esc(p.name) + "</span></button></div>" +
      '<div class="prow-x" id="' + xid + '" hidden>' +
        '<canvas class="xprev" data-thumb="' + p.thumb + '" aria-hidden="true"></canvas>' +
        '<dl class="xdl"><dt>Pack id</dt><dd><code>' + p.id + "</code></dd>" +
        "<dt>Hash</dt><dd><code title=\"" + h + "\">" + h.slice(0, 8) + "…" + h.slice(-8) + "</code></dd>" +
        "<dt>Licence</dt><dd>" + p.licence + "</dd>" +
        "<dt>Changes</dt><dd>" + p.kinds.join(", ") + "</dd></dl>" +
        '<div class="xacts">' + (p.state === "err"
          ? '<p class="xstate err">Failed the Limits check for API 1: sounds over the size limit. Not offered to zones until a version passes.</p><a class="btn btn-secondary btn-sm" href="pack.html#checks">See the check report</a>'
          : (p.state === "warn" ? '<p class="xstate warn">Passes all six checks for API 1. Not yet checked against API 2.</p>' : "") +
            '<a class="btn btn-secondary btn-sm" href="pack.html">Open</a><a class="btn btn-secondary btn-sm" href="pack.html" download>Download · ' + fmtSize(p.size) + "</a>") +
        "</div></div></div>";
  }
  function wireRows(host) {
    $$("canvas.thumb", host).forEach(mountThumb);
    $$(".prow-more", host).forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const x = document.getElementById(b.getAttribute("aria-controls"));
      const open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(open));
      x.hidden = !open;
      b.closest(".pitem").classList.toggle("open", open);
      const c = x.querySelector("canvas.xprev");
      if (open && c && !c.dataset.on) { c.dataset.on = "1"; c.classList.add("thumb"); mountThumb(c); b.closest(".pitem").dispatchEvent(new Event("pointerenter")); }
    }));
    // the whole row opens the pack, except the details button
    $$(".prow", host).forEach((r) => r.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) return;
      r.querySelector(".prow-link").click();
    }));
  }

  /* ------------------------------------------------------- home rows */

  const homeRows = $("#home-rows");
  if (homeRows) {
    const pick = PACKS.slice().sort((a, b) => b.updated.localeCompare(a.updated) || a.rank - b.rank).slice(0, 5).map((p) => p.id);
    homeRows.innerHTML = HEAD_HTML + pick.map((id) => rowHTML(PACKS.find((p) => p.id === id))).join("");
    wireRows(homeRows);
  }

  /* --------------------------------------------------- hub: search */

  const hubList = $("#hub-list");
  if (hubList) initHub();

  function initHub() {
    const q = $("#q"), rc = $("#result-count"), sort = $("#sort"), empty = $("#empty");
    const kindBoxes = $$("input[name=kind]"), apiRadios = $$("input[name=api]"), verified = $("#verified");
    const kindCount = (k) => PACKS.filter((p) => p.kinds.includes(k)).length;
    kindBoxes.forEach((b) => { const n = b.closest("label").querySelector(".n"); if (n) n.textContent = kindCount(b.value); });
    apiRadios.forEach((r) => { const n = r.closest("label").querySelector(".n"); if (n) n.textContent = r.value === "any" ? PACKS.length : PACKS.filter((p) => String(p.api) === r.value && (r.value !== "2")).length; });
    const vn = $("#verified-n"); if (vn) vn.textContent = PACKS.filter((p) => p.state !== "err").length;

    function score(p, s) {
      if (!s) return 1;
      const n = p.name.toLowerCase();
      if (n.startsWith(s)) return 4;
      if (n.includes(s)) return 3;
      if (p.id.includes(s) || p.kinds.join(" ").toLowerCase().includes(s)) return 2;
      if (p.author.toLowerCase().includes(s) || p.line.toLowerCase().includes(s)) return 1;
      return 0;
    }
    let shown = [];
    function update() {
      const s = q.value.trim().toLowerCase();
      const kinds = kindBoxes.filter((b) => b.checked).map((b) => b.value);
      const api = (apiRadios.find((r) => r.checked) || {}).value || "any";
      let res = PACKS.map((p) => [p, score(p, s)]).filter(([p, sc]) => sc > 0 &&
        (!kinds.length || kinds.some((k) => p.kinds.includes(k))) &&
        (api === "any" || (api === "1" && p.api === 1) || (api === "2" && p.api === 2)) &&
        (!verified.checked || p.state !== "err"));
      const by = sort.value;
      res.sort((a, b) => by === "updated" ? b[0].updated.localeCompare(a[0].updated) || a[0].rank - b[0].rank
        : by === "zones" ? b[0].zones - a[0].zones || a[0].rank - b[0].rank
          : b[1] - a[1] || STATE_RANK[a[0].state] - STATE_RANK[b[0].state] || a[0].rank - b[0].rank);
      shown = res.map((r) => r[0]);
      const filtered = s || kinds.length || api !== "any" || verified.checked;
      const label = filtered ? shown.length + " of " + PACKS.length : PACKS.length + " packs";
      rc.textContent = label;
      hubList.innerHTML = HEAD_HTML + shown.map(rowHTML).join("");
      hubList.hidden = !shown.length;
      empty.hidden = !!shown.length;
      if (!shown.length) {
        $("#clear").textContent = s ? "Clear the search" : "Clear filters";
        $("#empty-q").textContent = s ? "No packs match “" + q.value.trim() + "”." : api === "2" ? "No pack declares API 2 yet." : "No packs match these filters.";
      }
      wireRows(hubList);
      const fc = kinds.length + (api !== "any" ? 1 : 0) + (verified.checked ? 1 : 0);
      const fb = $("#filters-btn"); if (fb) fb.textContent = fc ? "Filters · " + fc : "Filters";
      const cf = $("#clear-f"); if (cf) cf.hidden = !fc;
    }
    q.addEventListener("input", update);
    [...kindBoxes, ...apiRadios, verified, sort].forEach((el) => el.addEventListener("change", update));
    q.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { q.value = ""; update(); }
      if (e.key === "Enter" && shown[0]) location.href = "pack.html";
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== q && !(/textarea|select/i.test(document.activeElement.tagName) || (document.activeElement.tagName === "INPUT" && !/checkbox|radio/.test(document.activeElement.type)))) { e.preventDefault(); q.focus(); }
    });
    $("#clear-f").addEventListener("click", () => { kindBoxes.forEach((b) => (b.checked = false)); apiRadios.forEach((r) => (r.checked = r.value === "any")); verified.checked = false; update(); });
    $("#clear").addEventListener("click", () => {
      q.value = ""; kindBoxes.forEach((b) => (b.checked = false)); apiRadios.forEach((r) => (r.checked = r.value === "any")); verified.checked = false; update(); q.focus();
    });
    const params = new URLSearchParams(location.search);
    if (params.get("q")) q.value = params.get("q");
    // phone filter sheet
    const fbtn = $("#filters-btn"), filters = $("#filters"), scrim = $("#scrim");
    const openSheet = (o) => { filters.classList.toggle("open", o); scrim.hidden = !o; fbtn.setAttribute("aria-expanded", String(o)); if (o) filters.querySelector("input").focus(); };
    fbtn.addEventListener("click", () => openSheet(true));
    scrim.addEventListener("click", () => openSheet(false));
    $("#sheet-done").addEventListener("click", () => { openSheet(false); fbtn.focus(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && filters.classList.contains("open")) openSheet(false); });
    update();
  }

  /* ------------------------------------------------- publish flow */

  const pub = $("#publish");
  if (pub) initPublish();

  function initPublish() {
    const ICON = {
      ok: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-opacity=".45"/><path d="M5.2 8.2l1.9 1.9 3.8-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      warn: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l6.6 11.6H1.4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.4v3.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.4" r=".9" fill="currentColor"/></svg>',
      err: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      run: '<svg class="ic spin" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="1.6"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      wait: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#3a4563" stroke-width="1.4" stroke-dasharray="2 2.4"/></svg>',
    };
    const NAMES = ["Manifest", "Files", "Content hash", "Scripts", "Test run", "Limits"];
    const RUNNING = ["Reading manifest.toml", "Hashing every file", "Computing the canonical hash", "Running LuaLS with the API 1 stubs", "Loading in the headless runner", "Measuring sizes and file types"];
    const SUBJECTS = {
      pass: {
        id: "nova.flag-timer", ver: "1.3.0", by: "nova", size: "4.3 KiB", file: "nova.flag-timer-1.3.0.zip", hash: "7c1e04b2d9a5f3e8c6b10a4f2e7d3c9b8a61f05e4d2c7b9e3f1a6d8c5d2c90ab",
        rows: [
          ["ok", "12 fields valid, API 1", "<table class=ftable><tr><td>pack_id</td><td>nova.flag-timer</td></tr><tr><td>version</td><td>1.3.0</td></tr><tr><td>api_version</td><td>1</td></tr><tr><td>license</td><td>MIT</td></tr></table>"],
          ["ok", "5 files, every SHA-256 matches", files([["manifest.toml", "0.6 KiB", "2f81…a0c3"], ["scripts/main.lua", "3.1 KiB", "b47e…19d2"], ["scripts/flags.lua", "2.4 KiB", "0c9a…7e51"], ["scripts/draw.lua", "1.7 KiB", "e3d0…4b8f"], ["scripts/config.lua", "0.4 KiB", "91fa…c026"]])],
          ["ok", "<code>7c1e04b2…5d2c90ab</code>", "<p>SHA-256 of the files in canonical order. A zone pins this exact value.</p>"],
          ["ok", "0 errors, 0 warnings", "<p>LuaLS 3.13 against the API 1 stubs, 4 scripts.</p>"],
          ["ok", "Loaded in 23 ms, 0 errors, within budget", "<p>Ran <code>on_load</code>, 600 frames of <code>on_tick</code> and a simulated flag pickup. Slowest hook 0.4 ms of 2 ms.</p>"],
          ["ok", "4.3 KiB of 4 MiB, 5 of 256 files, types allowed", "<p>Unpacked 8.2 KiB of 16 MiB. Largest script 3.1 KiB of 256 KiB.</p>"],
        ],
      },
      fail: {
        id: "ember.retro-sounds", ver: "0.3.0", by: "ember", size: "3.8 MiB", file: "ember.retro-sounds-0.3.0.zip", hash: "d04b7a19e2c36f58b1a9e47c0d3f82b6a5e19c7d40f8b2e6c13a9d57e8f2a611",
        rows: [
          ["ok", "11 fields valid, API 1", ""],
          ["ok", "14 files, every SHA-256 matches", ""],
          ["ok", "<code>d04b7a19…e8f2a611</code>", ""],
          ["warn", "<code>oss.hud_txt</code> is not part of API 1 (did you mean <code>oss.hud_text</code>?)", "<p class=fix><b>Fix:</b> rename the call in <code>scripts/main.lua</code>, line 18. A warning alone would not stop publishing.</p>"],
          ["ok", "Loaded in 38 ms, 0 errors, within budget", ""],
          ["err", "<code>sounds/loop.wav</code> is 1.4 MiB, over the 512 KiB sound limit", "<p class=fix><b>Fix:</b> shorten the loop or save it as 8-bit mono, then drop the new zip.</p>"],
        ],
      },
    };
    function files(rows) { return "<table class=ftable>" + rows.map((r) => "<tr><td>" + r[0] + "</td><td class=r>" + r[1] + "</td><td>" + r[2] + "</td></tr>").join("") + "</table>"; }

    const drop = $("#drop"), fileIn = $("#file"), rows = $("#cl-rows"), head = $("#cl-head"), sum = $("#cl-sum");
    const btn = $("#publish-btn"), why = $("#why"), done = $("#published"), as = $("#as-name"), notes = $("#notes");
    const steps = $$(".step"), msteps = $$(".mobile-steps > div");
    let timer = 0, runId = 0;

    function setSteps(states) {
      const word = { done: "Done", now: "Now", bad: "Fix", todo: "" };
      steps.forEach((s, i) => { s.className = "step " + states[i]; s.querySelector(".st").textContent = word[states[i]]; });
      msteps.forEach((s, i) => { s.className = states[i]; });
    }
    function rowHTMLc(i, st, msg, detail) {
      const open = st === "warn" || st === "err" ? " open" : "";
      const word = st === "warn" ? '<span class="state">Warning</span>' : st === "err" ? '<span class="state">Failed</span>' : "";
      const body = st === "run" ? RUNNING[i] + "…" : st === "wait" ? "Waiting" : msg;
      const prog = st === "run" && !REDUCED ? '<span class="progress"></span>' : "";
      const sum = '<summary' + (st === "wait" || st === "run" ? ' tabindex="-1"' : "") + ">" + ICON[st] + '<span class="name">' + NAMES[i] + '</span><span class="msg">' + word + body + "</span>" + prog + "</summary>";
      const det = detail ? '<div class="check-detail">' + detail + "</div>" : '<div class="check-detail"><p>Nothing to add: this check passed.</p></div>';
      return '<details class="check check-' + st + '"' + open + ">" + sum + (st === "wait" || st === "run" ? "" : det) + "</details>";
    }
    function idle() {
      clearTimeout(timer); runId++;
      drop.classList.remove("compact");
      $("#drop-title").textContent = "Drop a pack zip here";
      $("#drop-sub").innerHTML = "Or choose a file. Coming from Create? Your built zip is already here.";
      $("#drop-acts").hidden = false; $("#drop-again").hidden = true;
      head.innerHTML = '<div class="ident"><span class="pid">No zip yet</span><span>The six checks below run as soon as you drop one.</span></div>';
      rows.innerHTML = NAMES.map((_, i) => rowHTMLc(i, "wait")).join("");
      sum.className = "cl-sum idle"; sum.textContent = "Nothing is published until you press Publish.";
      btn.disabled = true; btn.textContent = "Publish"; why.textContent = "Publish unlocks when every check passes.";
      done.hidden = true; $("#pub-form").hidden = false;
      setSteps(["now", "todo", "todo"]);
    }
    function identHTML(s) {
      return '<div class="ident"><span class="pid">' + s.id + " " + s.ver + "</span><span>API 1</span><span>" + s.size + "</span><span><code>" + s.hash.slice(0, 8) + "…" + s.hash.slice(-8) + '</code> <button type="button" class="copy" data-copy="' + s.hash + '">Copy</button></span></div><span class="prog" id="prog"></span>';
    }
    function run(kind, opts = {}) {
      clearTimeout(timer);
      const id = ++runId;
      const s = SUBJECTS[kind];
      as.textContent = s.by;
      notes.value = "";
      drop.classList.add("compact");
      $("#drop-title").textContent = opts.fileName || s.file;
      $("#drop-sub").textContent = s.size + " · received just now";
      $("#drop-acts").hidden = true; $("#drop-again").hidden = false;
      head.innerHTML = identHTML(s);
      done.hidden = true; $("#pub-form").hidden = false;
      btn.disabled = true; btn.textContent = "Publish " + s.ver; why.textContent = "Publish unlocks when every check passes.";
      setSteps(["done", "now", "todo"]);
      const states = NAMES.map(() => "wait");
      const paint = () => {
        rows.innerHTML = states.map((st, i) => rowHTMLc(i, st, s.rows[i][1], s.rows[i][2])).join("");
        const n = states.filter((x) => x !== "wait" && x !== "run").length;
        const p = $("#prog"); if (p) { const c = (k) => states.filter((x) => x === k).length; p.textContent = n < 6 ? n + " of 6 checked" : [c("ok") + " passed", c("warn") ? c("warn") + " warning" : "", c("err") ? c("err") + " failed" : ""].filter(Boolean).join(" · "); }
      };
      sum.className = "cl-sum idle"; sum.textContent = "Checks running. This takes a few seconds.";
      const finish = () => {
        const fails = states.filter((x) => x === "err").length, warns = states.filter((x) => x === "warn").length;
        if (fails) {
          sum.className = "cl-sum err";
          sum.innerHTML = ICON.err.replace('class="ic"', "") + "<span>" + fails + " check failed" + (warns ? ", " + warns + " warning" : "") + ". Fix it and drop the new zip.</span>";
          why.textContent = "Publish stays off until every check passes.";
          setSteps(["done", "bad", "todo"]);
          $("#drop-again").textContent = "Choose another file";
        } else {
          sum.className = "cl-sum ok";
          sum.innerHTML = ICON.ok.replace('class="ic"', "") + "<span>All six checks passed. This version will show the mark on its page.</span>";
          btn.disabled = false; why.textContent = "";
          setSteps(["done", "done", "now"]);
        }
      };
      if (opts.instant) {
        s.rows.forEach((r, i) => (states[i] = r[0]));
        paint(); finish(); return;
      }
      let i = 0;
      const next = () => {
        if (id !== runId) return;
        if (i > 0) states[i - 1] = s.rows[i - 1][0];
        if (i >= NAMES.length) { paint(); finish(); return; }
        states[i] = "run"; paint();
        if (opts.holdAt === i) return;
        i++;
        timer = setTimeout(next, REDUCED ? 0 : 350 + ((i * 197) % 550));
      };
      if (opts.holdAt != null) {
        for (; i < opts.holdAt; i++) states[i] = s.rows[i][0];
        states[i] = "run"; paint(); return;
      }
      next();
    }

    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault(); drop.classList.remove("over");
      const f = e.dataTransfer.files[0];
      run("pass", { fileName: f ? f.name : undefined });
    });
    fileIn.addEventListener("change", () => { if (fileIn.files[0]) run("pass", { fileName: fileIn.files[0].name }); fileIn.value = ""; });
    $("#sample").addEventListener("click", () => run("pass"));
    $("#failing").addEventListener("click", () => run("fail"));
    $("#drop-again").addEventListener("click", () => { idle(); fileIn.click(); });
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      $("#pub-form").hidden = true;
      done.hidden = false;
      $("#pub-what").textContent = "nova.flag-timer 1.3.0";
      setSteps(["done", "done", "done"]);
      done.querySelector("a").focus();
    });
    void notes;

    const st = new URLSearchParams(location.search).get("state");
    if (st === "running") run("pass", { holdAt: 3 });
    else if (st === "pass") run("pass", { instant: true });
    else if (st === "fail") run("fail", { instant: true });
    else idle();
  }

  /* --------------------------------------------------------- creator */

  const spin = $("#sheet-spin");
  if (spin) initCreator();

  function initCreator() {
    // ship spin (placeholder hull until a picture is loaded)
    let a = 0, f;
    const drawSpin = () => {
      const { ctx, w, h } = f;
      ctx.fillStyle = C.ground; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(238,241,246,.05)"; ctx.lineWidth = 1; ctx.beginPath();
      const step = w / 8;
      for (let i = 1; i < 8; i++) { const p = Math.round(i * step) + .5; ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.moveTo(0, p); ctx.lineTo(w, p); }
      ctx.stroke();
      const frameN = Math.round(((a % (Math.PI * 2)) / (Math.PI * 2)) * 40) % 40;
      hull(ctx, w / 2, h / 2, w * .3, frameN * Math.PI * 2 / 40 - Math.PI / 2, C.muted);
      ctx.font = "400 11px " + MONO; ctx.fillStyle = C.faint; ctx.textAlign = "right";
      ctx.fillText("frame " + String(frameN).padStart(2, "0"), w - 8, h - 8);
    };
    f = fit(spin); drawSpin();
    if (!REDUCED) addTask(spin, (dt) => { a += dt * .9; drawSpin(); });
    // the sheet: 10 x 4 frames of the placeholder hull
    const sv = $("#sheet-view");
    if (sv) {
      const draw = () => {
        const { ctx, w, h } = fit(sv);
        ctx.fillStyle = C.ground; ctx.fillRect(0, 0, w, h);
        const cw = w / 10, ch = h / 4;
        ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath();
        for (let i = 1; i < 10; i++) { ctx.moveTo(Math.round(i * cw) + .5, 0); ctx.lineTo(Math.round(i * cw) + .5, h); }
        for (let j = 1; j < 4; j++) { ctx.moveTo(0, Math.round(j * ch) + .5); ctx.lineTo(w, Math.round(j * ch) + .5); }
        ctx.stroke();
        ctx.fillStyle = "#131826"; ctx.fillRect(1, 1, Math.round(cw) - 1, Math.round(ch) - 1);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.strokeRect(1.5, 1.5, Math.round(cw) - 2, Math.round(ch) - 2);
        for (let k = 0; k < 40; k++) {
          const cx = (k % 10 + .5) * cw, cy = (Math.floor(k / 10) + .5) * ch;
          hull(ctx, cx, cy, Math.min(cw, ch) * .32, k * Math.PI * 2 / 40 - Math.PI / 2, k === 0 ? C.ink : "rgba(154,163,181,.55)");
        }
      };
      draw();
      if ("ResizeObserver" in window) new ResizeObserver(draw).observe(sv);
    }
    // waveforms
    $$("canvas.wf").forEach((c) => {
      const { ctx, w, h } = fit(c);
      const r = rng(+c.dataset.seed || 3);
      const n = Math.floor(w / 2.5);
      const played = +c.dataset.played || 0;
      for (let i = 0; i < n; i++) {
        const env = Math.exp(-i / n * (c.dataset.decay ? +c.dataset.decay : 2.2)) * (.5 + .5 * Math.sin(i * .35));
        const v = Math.max(1, h * .9 * Math.abs(env) * (.55 + r() * .45));
        ctx.fillStyle = i / n < played ? C.signal : C.muted;
        ctx.globalAlpha = i / n < played ? 1 : .55;
        ctx.fillRect(i * 2.5, h / 2 - v / 2, 1.5, v);
      }
      ctx.globalAlpha = 1;
    });
    $$("[data-tone]").forEach((b) => b.addEventListener("click", () => {
      const base = +b.dataset.tone;
      playRising(null, [base, base * 1.25, base * 1.5]);
    }));
    // scrollspy for the section rail
    const links = $$(".toc a");
    const secs = links.map((l) => $(l.getAttribute("href")));
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => {
        es.forEach((e) => {
          if (e.isIntersecting) {
            const i = secs.indexOf(e.target);
            links.forEach((l, j) => l.classList.toggle("active", i === j));
            if (i >= 0) links[i].setAttribute("aria-current", "true");
            links.forEach((l, j) => { if (j !== i) l.removeAttribute("aria-current"); });
          }
        });
      }, { rootMargin: "-20% 0px -70% 0px" });
      secs.forEach((s) => s && io.observe(s));
    }
    // live status: description is the one problem
    const desc = $("#f-description"), fld = desc.closest(".fld"), msg = $("#m-description");
    const probs = $("#problems"), probHead = $("#prob-head"), buildBtn = $("#build"), tickD = $("#tick-details");
    const check = () => {
      const ok = desc.value.trim().length > 0;
      fld.classList.toggle("bad", !ok);
      msg.textContent = ok ? "" : "Description is required: one or two sentences zone owners will read.";
      probs.hidden = ok;
      probHead.innerHTML = ok ? '<i class="okdot"></i>Ready to build' : "<i></i>1 problem";
      probHead.classList.toggle("okst", ok);
      buildBtn.disabled = !ok;
      tickD.className = ok ? "tick" : "tick warn";
      tickD.textContent = ok ? "" : "1 problem";
      const b2 = $("#build-2"); if (b2) { b2.disabled = !ok; b2.nextElementSibling.textContent = ok ? "" : "Fix 1 problem first: Description is required."; }
    };
    desc.addEventListener("input", check);
    check();
    $("#fix-desc").addEventListener("click", (e) => { e.preventDefault(); desc.focus(); desc.scrollIntoView({ block: "center", behavior: REDUCED ? "auto" : "smooth" }); });
    buildBtn.addEventListener("click", () => {
      if (buildBtn.disabled) return;
      $("#result").hidden = false; $("#after").hidden = false;
      buildBtn.textContent = "Build again";
      $("#msg").textContent = "Built myzone.kill-counter-0.1.0.zip, 9.4 KiB.";
    });
  }
})();

/* Create: the Build section repeats the status card's action, so the long page doesn't end empty. */
(function () {
  const b2 = document.getElementById("build-2"), b = document.getElementById("build");
  if (b2 && b) b2.addEventListener("click", () => b.click());
})();
