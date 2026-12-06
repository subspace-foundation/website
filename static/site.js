/* Foundation site. One plain script for every page; each part runs only if its elements are on
   the page, and every page works without it (the lists and links are in the HTML). */
(() => {
  "use strict";
  document.documentElement.classList.add("js");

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
    // menus close on scroll and never float on their own (DESIGN.md)
    window.addEventListener("scroll", () => { if (nav.classList.contains("open")) set(false); }, { passive: true });
  }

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
      a.href = tagLayer.dataset.href || "/packs/";
      // it moves with the sim, so it is not a tab stop; the list below links the same pack
      a.tabIndex = -1;
      a.setAttribute("aria-hidden", "true");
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
      if (labels.length >= 1) return;  // one streak label at a time
      const [sx, sy] = toScreen(s.x, s.y);
      if (blocked(sx + 18, sy - 30)) return;
      const el = makeTag("<b>Kill Streak</b><span class=sep>·</span>" + s.streak + " in a row");
      el.setAttribute("aria-label", "Kill Streak pack: " + s.streak + " kills in a row");
      labels.push({ ship: s, life, el });
    }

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


  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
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
    ctx.font = "500 " + Math.round(Math.min(30, Math.max(9, w * .12)) * sc) + "px " + MONO;
    ctx.fillStyle = col; ctx.textAlign = al; ctx.textBaseline = "middle"; ctx.fillText(s, x, y); ctx.textBaseline = "alphabetic";
  }
  function chip(ctx, x, y, s, w) {
    ctx.font = "600 " + Math.round(Math.min(26, Math.max(9, w * .1))) + "px " + FONT;
    const tw = ctx.measureText(s).width + 10, th = Math.min(40, Math.max(13, w * .16));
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

  // A pack with a ship sheet previews the sheet itself: 10 frames across, 4 down, turning.
  function mountSheet(canvas) {
    const img = new Image();
    const host = canvas.closest("a, .thumb-host, .pitem, .pack-preview") || canvas;
    let t = 0, f = null, task = null;
    const draw = () => {
      f = fit(canvas);
      const { ctx, w, h } = f;
      field(ctx, w, h);
      if (!img.complete || !img.naturalWidth) return;
      const fw = img.naturalWidth / 10, fh = img.naturalHeight / 4;
      const k = Math.floor((t * 12) % 40);
      const sx = (k % 10) * fw, sy = Math.floor(k / 10) * fh;
      const scale = Math.max(1, Math.min(3, Math.floor((h * .85) / fh)));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, sx, sy, fw, fh, Math.round((w - fw * scale) / 2), Math.round((h - fh * scale) / 2), fw * scale, fh * scale);
    };
    img.onload = () => {
      draw();
      if (REDUCED) return;
      task = addTask(null, (dt) => { t += dt; draw(); }, { running: false });
      if (host.dataset.spin) { task.running = true; wake(); }
    };
    img.src = canvas.dataset.sheet;
    draw();
    const on = () => { host.dataset.spin = "1"; if (task) { task.running = true; wake(); } };
    const off = () => { if (host.classList.contains("pack-preview")) return; delete host.dataset.spin; if (task) task.running = false; };
    host.addEventListener("pointerenter", on); host.addEventListener("pointerleave", off);
    host.addEventListener("focusin", on); host.addEventListener("focusout", off);
  }

  function mountThumb(canvas) {
    if (canvas.dataset.sheet) { mountSheet(canvas); return; }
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


  /* ------------------------------------------------- wormhole mark */
  // The mark is CSS only; here it just rests while it is off-screen.
  if ("IntersectionObserver" in window) {
    const marks = $$(".wormhole-mark");
    const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("is-paused", !e.isIntersecting)));
    marks.forEach((m) => io.observe(m));
  }

  /* ------------------------------------------------------ pack lists */

  $$(".plist canvas.thumb").forEach(mountThumb);
  // the whole row opens the pack (the name is the real link)
  $$(".plist .prow").forEach((r) => r.addEventListener("click", (e) => {
    if (e.target.closest("a, button") || getSelection().toString()) return;
    const a = r.querySelector(".prow-link");
    if (a) a.click();
  }));
  $$(".pack-preview canvas.thumb").forEach((c) => {
    mountThumb(c);
    c.closest(".pack-preview").dispatchEvent(new Event("pointerenter"));
  });

  // Packs page: filter and sort the rows already in the page.
  const packList = $("#pack-list");
  if (packList) {
    const q = $("#q"), sort = $("#sort"), count = $("#result-count"), empty = $("#empty");
    const rows = $$(".pitem", packList);
    const total = rows.length;
    const text = (r) => r.dataset.search;
    function update() {
      const s = q.value.trim().toLowerCase();
      const words = s.split(/\s+/).filter(Boolean);
      const shown = rows.filter((r) => words.every((w) => text(r).includes(w)));
      const by = sort.value;
      shown.sort((a, b) => by === "size" ? (+a.dataset.size) - (+b.dataset.size)
        : a.dataset.name.localeCompare(b.dataset.name));
      rows.forEach((r) => { r.hidden = !shown.includes(r); });
      shown.forEach((r) => packList.appendChild(r));
      count.textContent = s ? shown.length + " of " + total : total + (total === 1 ? " pack" : " packs");
      empty.hidden = shown.length > 0;
      packList.hidden = shown.length === 0;
      if (!shown.length) $("#empty-q").textContent = "No packs match “" + q.value.trim() + "”.";
    }
    q.addEventListener("input", update);
    sort.addEventListener("change", update);
    q.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { q.value = ""; update(); }
      if (e.key === "Enter") {
        const first = rows.find((r) => !r.hidden);
        if (first) first.querySelector(".prow-link").click();
      }
    });
    $("#clear").addEventListener("click", () => { q.value = ""; update(); q.focus(); });
    document.addEventListener("keydown", (e) => {
      const el = document.activeElement;
      if (e.key === "/" && el !== q && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) { e.preventDefault(); q.focus(); }
    });
    const p = new URLSearchParams(location.search).get("q");
    if (p) q.value = p;
    $$(".list-tools").forEach((el) => { el.hidden = false; });
    update();
  }
})();
