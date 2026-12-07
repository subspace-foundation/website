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
    // menus close on scroll and never float on their own
    window.addEventListener("scroll", () => { if (nav.classList.contains("open")) set(false); }, { passive: true });
  }

  /* --------------------------------------------------------- account */

  // The header's account key: "Sign in", or the pilot name once this browser has signed in
  // (a hint static/account.js keeps in localStorage; the session cookie is out of a script's reach).
  const acctKey = $(".acct-key");
  if (acctKey) {
    let name = "";
    try { name = localStorage.getItem("foundation.pilot") || ""; } catch { name = ""; }
    if (name) {
      acctKey.textContent = name;
      acctKey.href = "/settings/";
      acctKey.setAttribute("aria-label", `Your account: ${name}`);
    }
  }
  // The account pages' own code, only on those pages (a same-origin module: the CSP allows it).
  // If it cannot load, the page says what the no-script version says.
  if ($("[data-acct]")) {
    import("/static/account.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // My zones (/zones/): its own module, which builds on account.js.
  if ($("[data-zones]")) {
    import("/static/zones.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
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

  /* ------------------------------------------------------ home: hero */
  // The hero is a muted recording of real play. The script starts it (so it never loads or moves
  // with reduced motion, or without scripts: the poster stays) and pauses it while it is off screen.
  const heroMedia = $(".hero-media");
  if (heroMedia) {
    let queued = false;
    const dim = () => {
      queued = false;
      const h = $(".hero").offsetHeight || 1;
      heroMedia.style.setProperty("--hero-dim", Math.min(.8, Math.max(0, scrollY / h) * 1.1).toFixed(3));
    };
    window.addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(dim); } }, { passive: true });
    dim();
  }
  const heroVid = $(".hero-video");
  if (heroVid && !REDUCED) {
    let onScreen = true;
    const sync = () => {
      if (onScreen && !document.hidden) { heroVid.preload = "auto"; const p = heroVid.play(); if (p) p.catch(() => {}); }
      else heroVid.pause();
    };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0 }).observe($(".hero"));
    }
    document.addEventListener("visibilitychange", sync);
    sync();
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
      ctx.fillStyle = i / n < play ? C.ink : C.faint;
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
    if (canvas.dataset.demo) return;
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


  /* ------------------------------------------------------ pack demos */
  // Each demo draws what the pack's own script (or look file) draws, with the client's 8x12 font
  // (static/game/tallfont.png) and panel, timed as the script times it, in HUD units (640x360).
  // The scenes read the packs in oss-client examples/ at the revision sources.toml pins.
  const GW = 640, GH = 360;
  const ROW = { white: 0, green: 1, blue: 2, darkred: 3, yellow: 4, fuchsia: 5, red: 6, pink: 7 };
  const PANEL = { fill: "#0a190a", b1: "#848484", b2: "#6b6363", b3: "#525252" };
  const INK = { white: "#d6d6d6", yellow: "#f7d600", green: "#52d652", blue: "#a5a5ff", red: "#ff5252" };
  let gameFont = null;
  const fontReady = () => gameFont || (gameFont = new Promise((ok) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "/static/game/tallfont.png";
  }));
  const loadImage = (src) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });

  function gameUI(ctx, font) {
    const fill = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    const glyphs = (s, x, y, row) => {
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i); if (c < 32 || c > 127) continue;
        const idx = row * 96 + (c - 32);
        if (font) ctx.drawImage(font, (idx % 48) * 8, Math.floor(idx / 48) * 12, 8, 12, x + i * 8, y, 8, 12);
      }
    };
    const ui = {
      width: GW, height: GH,
      panel(x, y, w, h, o) { // the client's panel: fill, two plies all round, a third short of the corners
        fill(PANEL.fill, x, y, w, h);
        for (const [d, c] of [[1, PANEL.b1], [2, PANEL.b2]]) {
          fill(c, x - d, y - d, 1, h + d * 2); fill(c, x + w + d - 1, y - d, 1, h + d * 2);
          fill(c, x - d, y - d, w + d * 2, 1); fill(c, x - d, y + h + d - 1, w + d * 2, 1);
        }
        fill(PANEL.b3, x - 3, y - 1, 1, h + 2); fill(PANEL.b3, x + w + 2, y - 1, 1, h + 2);
        fill(PANEL.b3, x - 1, y - 3, w + 2, 1); fill(PANEL.b3, x - 1, y + h + 2, w + 2, 1);
        if (o && o.title) glyphs(o.title, x + 4, y + 2, ROW.white);
      },
      text(x, y, s, o = {}) { glyphs(s, x, y, ROW[o.color || "white"]); },
      button(x, y, w, h, label) { ui.panel(x, y, w, h); glyphs(label, x + 4, y + Math.max(0, (h - 12) / 2), ROW.yellow); },
    };
    return ui;
  }

  // The game's starfield: single dim pixels, drifting as the ship flies.
  const STARS = Array.from({ length: 140 }, (_, i) => {
    const f = (v) => v - Math.floor(v);
    return [f(Math.sin(i * 12.9898) * 43758.5453) * GW, f(Math.sin(i * 78.233) * 12345.678) * GH, i % 3];
  });
  function space(ctx, t, drift = [6, 2]) {
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, GW, GH);
    for (const [x, y, k] of STARS) {
      const sp = (k + 1) * 0.5;
      ctx.fillStyle = k === 2 ? "#9a9a9a" : k === 1 ? "#6a6a6a" : "#454545";
      ctx.fillRect(Math.floor((((x - t * drift[0] * sp) % GW) + GW) % GW), Math.floor((((y - t * drift[1] * sp) % GH) + GH) % GH), 1, 1);
    }
  }

  // crop: [x, y, w, h] of the 640x360 HUD, 16:9; `narrow` for stages under 520 px, so text stays readable.
  const SCENES = {
    // example.kill-streak: on_draw_hud draws ui.panel (text width + 24, 28 high, centred, 96 down) and
    // ui.text; the banner shows for 3 s (2 s for "Your streak of N is over"), then cuts out. No fade.
    killstreak: {
      length: 10.4, still: 1.4, crop: [112, 37, 416, 234], narrow: [200, 60, 240, 135],
      events: [{ t: 0.4, text: "2nd kill", tone: "streak2" }, { t: 4, text: "3rd kill", tone: "streak3" },
        { t: 7.6, text: "You die: streak over" }],
      draw(ui, ctx, t) {
        space(ctx, t);
        const on = [[0.4, 3, "Double kill!"], [4, 3, "Triple kill!"], [7.6, 2, "Your streak of 3 is over"]]
          .find(([s, d]) => t >= s && t < s + d);
        if (!on) return;
        const s = on[2], w = s.length * 8 + 24;
        ui.panel(Math.floor((GW - w) / 2), 96, w, 28);
        ui.text(Math.floor((GW - s.length * 8) / 2), 106, s);
      },
    },
    // example.voice-menu: a key (F3, or F8, F9, F10 if F3 is taken) opens ui.panel(20, 80, 240, 120,
    // {title = 'Voice'}) with three ui.button rows; a digit or a click asks the zone to play that clip.
    voicemenu: {
      length: 7.4, still: 1.6, crop: [0, 50, 400, 225], narrow: [8, 66, 264, 148.5],
      events: [{ t: 0.6, key: "F8", text: "F8: open" }, { t: 2.2, key: "1", clip: "clip1", text: "1: clip 1 plays" },
        { t: 3.9, key: "3", clip: "clip3", text: "3: clip 3 plays" }, { t: 5.8, key: "F8", text: "F8: close" }],
      draw(ui, ctx, t) {
        space(ctx, t, [3, 1]);
        if (t < 0.6 || t >= 5.8) return;
        ui.panel(20, 80, 240, 120, { title: "Voice" });
        for (let i = 1; i <= 3; i++) ui.button(28, 88 + i * 28, 200, 24, i + "  clip " + i);
      },
    },
    // example.arena-clock: a 150x52 panel, centred, 36 down, titled with the arena's name; one line
    // counts the time here, one the other players in view.
    clock: {
      length: 12, still: 2, crop: [160, 0, 320, 180], narrow: [224, 20, 192, 108],
      draw(ui, ctx, t) {
        space(ctx, t);
        const s = 247 + Math.floor(t), view = [6, 7, 7, 5, 6][Math.floor(t / 2.5) % 5];
        const x = Math.floor((GW - 150) / 2);
        ui.panel(x, 36, 150, 52, { title: "duel" });
        ui.text(x + 8, 52, "Here " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"));
        ui.text(x + 8, 68, view + " in view");
      },
    },
    // example.big-ship: no script; its own sheet, 10 x 4 frames of 56 px, turning.
    bigship: {
      length: 4, still: 0.6, crop: [160, 90, 320, 180], narrow: [200, 112.5, 240, 135], image: "sheet",
      draw(ui, ctx, t, img) {
        space(ctx, t, [10, -4]);
        if (!img) return;
        const f = Math.floor((t / 4) * 40) % 40;
        ctx.drawImage(img, (f % 10) * 56, Math.floor(f / 10) * 56, 56, 56, GW / 2 - 56, GH / 2 - 56, 112, 112);
      },
    },
    // example.lighting: no script; its look file. Sources light the walls round them: bullets 26 px at
    // 45%, ships 30 px at 12%, exhaust 20 px at 22%, bombs 68 px at 85%, a bomb's explosion 112 px at 100%.
    lighting: {
      length: 6, still: 1.7, crop: [80, 33, 480, 270], narrow: [180, 78, 320, 180],
      draw(ui, ctx, t, _img, opts) { drawLighting(ctx, t, opts.lit !== false); },
    },
  };

  // A corridor of wall tiles, 16 px, like a SubSpace map.
  const WALL = (() => {
    const m = [];
    for (let y = 0; y < 23; y++) for (let x = 0; x < 40; x++) {
      const edge = y < 9 || y > 13, block = (x >= 30 && x <= 31 && y >= 9 && y <= 13) || (x >= 12 && x <= 14 && y >= 12);
      const notch = (x >= 20 && x <= 22 && y >= 7 && y <= 8);
      if ((edge && !notch) || block) m.push([x * 16, y * 16]);
    }
    return m;
  })();
  function lightSources(t) {
    const L = [];
    const sx = 40 + t * 60, sy = 154;                       // the ship flies right along the corridor
    L.push([sx, sy, 30, 0.12, [190, 210, 255]]);           // ships
    L.push([sx - 14, sy, 20, 0.22, [255, 170, 90]]);        // exhaust
    for (let i = 0; i < 6; i++) {                           // bullets, two a second
      const b = t - i * 0.5; if (b < 0 || b > 1.6) continue;
      const bx = 40 + i * 0.5 * 60 + 12 + b * 260; if (bx > 470) continue;
      L.push([bx, sy, 26, 0.45, [255, 225, 140], "bullet"]);
    }
    for (const fired of [0.6, 3.6]) {                       // two bombs a loop, each exploding on the block
      const bomb = t - fired, from = 40 + fired * 60 + 12;
      if (bomb >= 0 && bomb < 0.55) L.push([from + bomb * ((474 - from) / 0.55), sy, 68, 0.85, [255, 160, 70], "bomb"]);
      const ex = t - fired - 0.55;
      if (ex >= 0 && ex < 1.6) L.push([474, sy, 112 * Math.min(1, 0.4 + ex * 3), 1 * Math.max(0, 1 - ex / 1.6), [255, 150, 60], "boom", ex]);
    }
    return L;
  }
  function drawLighting(ctx, t, lit) {
    space(ctx, t, [1, 0]);
    const L = lightSources(t);
    for (const [x, y] of WALL) {
      let r = 0, g = 0, b = 0;
      if (lit) {
        for (const [lx, ly, rad, str, c] of L) {
          const d = Math.hypot(x + 8 - lx, y + 8 - ly); if (d >= rad) continue;
          const k = (1 - d / rad) ** 1.5 * str * 0.6 * 2.6; r += c[0] * k; g += c[1] * k; b += c[2] * k;
        }
      }
      const base = lit ? 0.32 : 1;
      const R = Math.min(255, 58 * base + r * 1.1), G = Math.min(255, 66 * base + g * 1.1), B = Math.min(255, 92 * base + b * 1.1);
      ctx.fillStyle = `rgb(${R | 0},${G | 0},${B | 0})`; ctx.fillRect(x, y, 16, 16);
      ctx.fillStyle = `rgba(255,255,255,${lit ? 0.05 + Math.min(0.25, (r + g) / 3000) : 0.12})`; ctx.fillRect(x, y, 16, 1); ctx.fillRect(x, y, 1, 16);
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x, y + 15, 16, 1); ctx.fillRect(x + 15, y, 1, 16);
    }
    // the sources themselves are drawn as always
    const sx = 40 + t * 60, sy = 154;
    ctx.fillStyle = "#c8d2e6"; ctx.fillRect(sx - 5, sy - 4, 10, 8); ctx.fillStyle = "#7d8aa6"; ctx.fillRect(sx - 8, sy - 6, 4, 12);
    ctx.fillStyle = "#ffb060"; ctx.fillRect(sx - 12 - ((t * 20) % 3), sy - 1, 3, 2);
    for (const [x, y, , , , kind, age] of L) {
      if (kind === "bullet") { ctx.fillStyle = "#ffe39a"; ctx.fillRect(x - 1, y - 1, 3, 3); }
      if (kind === "bomb") { ctx.fillStyle = "#ffb050"; ctx.fillRect(x - 2, y - 2, 5, 5); }
      if (kind === "boom" && age < 0.7) {
        const rr = 6 + age * 40; ctx.fillStyle = `rgba(255,${180 - age * 120 | 0},70,${1 - age / 0.7})`;
        ctx.beginPath(); ctx.arc(x - 6, y, rr, 0, 7); ctx.fill();
      }
    }
  }

  const sound = { on: false, urls: {} };
  function playSound(name, vol = 0.5) {
    if (!sound.on || !sound.urls[name]) return;
    const a = new Audio(sound.urls[name]); a.volume = vol; const p = a.play(); if (p) p.catch(() => {});
  }
  $$(".sound-key").forEach((b) => b.addEventListener("click", () => {
    sound.on = !sound.on;
    $$(".sound-key").forEach((k) => { k.setAttribute("aria-pressed", String(sound.on)); $("span", k).textContent = sound.on ? "Sound on" : "Sound off"; });
  }));

  // Mount a demo on a canvas; returns { play, stop, scene }. Plays nothing under reduced motion.
  function mountDemo(canvas, o = {}) {
    const sc = SCENES[canvas.dataset.demo]; if (!sc) return null;
    if (canvas.dataset.sounds) { try { Object.assign(sound.urls, JSON.parse(canvas.dataset.sounds)); } catch (e) { /* no sounds */ } }
    const ctx = canvas.getContext("2d");
    const off = document.createElement("canvas"); off.width = GW; off.height = GH;
    const octx = off.getContext("2d"); octx.imageSmoothingEnabled = false;
    let ui = null, img = null, playing = false, start = 0, lastT = -1, raf = 0, crop = null;
    const opts = o.opts || {};
    const pickCrop = () => {
      const c = (canvas.clientWidth || 600) < 520 ? sc.narrow : sc.crop;
      if (c !== crop) { crop = c; canvas.width = Math.round(c[2]); canvas.height = Math.round(c[3]); ctx.imageSmoothingEnabled = false; }
    };
    const fire = (a, b) => (sc.events || []).forEach((e) => {
      if (e.t > a && e.t <= b) { if (e.tone) playSound(e.tone); if (e.clip) playSound(e.clip, 0.7); o.onEvent && o.onEvent(e); }
    });
    const draw = (t) => {
      if (!ui) return;
      pickCrop();
      octx.clearRect(0, 0, GW, GH); sc.draw(ui, octx, t, img, opts);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(off, crop[0], crop[1], crop[2], crop[3], 0, 0, canvas.width, canvas.height);
    };
    const tick = (now) => {
      const t = ((now - start) / 1000) % sc.length;
      if (lastT >= 0) { if (t >= lastT) fire(lastT, t); else { fire(lastT, sc.length); fire(-1, t); } } else fire(-1, t);
      lastT = t; draw(t); o.onTick && o.onTick(t / sc.length); raf = requestAnimationFrame(tick);
    };
    const ready = Promise.all([fontReady(), sc.image && canvas.dataset.sheet ? loadImage(canvas.dataset.sheet) : null])
      .then(([font, im]) => { ui = gameUI(octx, font); img = im; draw(sc.still); });
    const play = () => {
      if (playing || REDUCED) return;
      playing = true;
      ready.then(() => { if (!playing) return; start = performance.now(); lastT = -1; o.onPlay && o.onPlay(); raf = requestAnimationFrame(tick); });
    };
    const stop = () => {
      if (!playing) return;
      playing = false; cancelAnimationFrame(raf); o.onStop && o.onStop();
      ready.then(() => draw(sc.still));
    };
    if ("ResizeObserver" in window) new ResizeObserver(() => { if (!playing) ready.then(() => draw(sc.still)); }).observe(canvas);
    return { play, stop, scene: sc, redraw: () => ready.then(() => draw(playing ? sc.still : sc.still)) };
  }

  // Play while on screen (pack pages, phones); stop when scrolled away.
  function whenVisible(el, d) {
    if (!("IntersectionObserver" in window)) { d.play(); return; }
    new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? d.play() : d.stop())), { threshold: 0.35 }).observe(el);
  }

  // The script's moments as ticks under a stage, and a bar for where it is.
  function timeline(el, sc) {
    if (!el) return;
    el.textContent = "";
    if (!sc || !sc.events) { el.hidden = true; return; }
    el.hidden = false;
    const bar = document.createElement("b"); el.append(bar);
    sc.events.forEach((e) => {
      const i = document.createElement("i"); i.style.left = (e.t / sc.length) * 100 + "%"; el.append(i);
      if (e.text) { const s = document.createElement("span"); s.style.left = (e.t / sc.length) * 100 + "%"; s.textContent = e.text; if (e.t / sc.length > 0.6) s.className = "end"; el.append(s); }
    });
  }
  const progress = (el) => (p) => { if (el) el.style.setProperty("--p", p.toFixed(4)); };

  // Chimes is sound only: three keys, each with its WAV's waveform; a click plays it and a playhead
  // sweeps the wave. play() steps through the three in turn, silent unless sound is on.
  function mountChimes(root) {
    if (root.dataset.sounds) { try { Object.assign(sound.urls, JSON.parse(root.dataset.sounds)); } catch (e) { /* no sounds */ } }
    const cards = $$("[data-wav]", root).map((b) => {
      const c = { b, src: b.dataset.wav, cv: $("canvas", b), peaks: null, dur: 1, raf: 0, done: null };
      c.paint = (p = -1) => {
        b.classList.toggle("is-playing", p >= 0);
        if (!c.peaks) return;
        const x = c.cv.getContext("2d"), W = c.cv.width, H = c.cv.height;
        x.clearRect(0, 0, W, H);
        c.peaks.forEach((m, i) => { x.fillStyle = p >= 0 && i / c.peaks.length <= p ? C.ink : C.muted; const h = Math.max(2, m * H * 0.9); x.fillRect(i * 3, (H - h) / 2, 2, h); });
      };
      c.halt = () => { cancelAnimationFrame(c.raf); c.paint(); if (c.done) { const d = c.done; c.done = null; d(); } };
      c.sweep = (dur) => new Promise((done) => {
        c.halt(); c.done = done;
        const t0 = performance.now();
        const step = (now) => { const p = (now - t0) / 1000 / dur; if (p >= 1) { c.halt(); return; } c.paint(p); c.raf = requestAnimationFrame(step); };
        c.raf = requestAnimationFrame(step);
      });
      b.addEventListener("click", () => {
        stop();                                              // a click takes over the stage
        const a = new Audio(c.src); a.volume = 0.6; const p = a.play(); if (p) p.catch(() => {});
        if (!REDUCED) c.sweep(c.dur);
      });
      if (c.cv && window.OfflineAudioContext) {
        fetch(c.src).then((r) => r.arrayBuffer()).then((buf) => new OfflineAudioContext(1, 8000, 22050).decodeAudioData(buf)).then((ab) => {
          const d = ab.getChannelData(0), W = (c.cv.width = (c.cv.clientWidth || 150) * 2);
          c.cv.height = (c.cv.clientHeight || 40) * 2; c.dur = Math.max(0.4, ab.duration);
          const n = Math.ceil(W / 3), step = d.length / n; c.peaks = [];
          for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < step; j++) m = Math.max(m, Math.abs(d[Math.floor(i * step + j)] || 0)); c.peaks.push(m); }
          c.paint();
        }).catch(() => {});
      }
      return c;
    });
    let playing = false, run = 0;
    const play = async () => {
      if (playing || REDUCED || !cards.length) return;
      playing = true; const me = ++run;
      for (let i = 0; playing && run === me; i = (i + 1) % cards.length) {
        const c = cards[i];
        if (c.b.dataset.tone) playSound(c.b.dataset.tone, 0.6);
        await c.sweep(Math.max(1, c.dur));
        if (!playing || run !== me) break;
        await new Promise((r) => setTimeout(r, 300));
      }
    };
    function stop() { playing = false; run++; cards.forEach((c) => c.halt()); }
    return { play, stop, scene: null };
  }

  // Pack page: the demo plays while it is on screen; Voice Menu's keys light up as the script presses them.
  const pkDemo = $(".pk-demo");
  if (pkDemo) {
    const chimes = $(".chimes", pkDemo);
    if (chimes) whenVisible(chimes, mountChimes(chimes));
    const cv = $(".pk-stage canvas[data-demo]", pkDemo), tl = $(".pk-stage .tl", pkDemo), keys = $$(".keysteps li", pkDemo);
    if (cv) {
      const opts = {};
      let k = -1;
      const d = mountDemo(cv, {
        opts, onTick: progress(tl),
        onEvent: (e) => {
          if (!keys.length || !e.key) return;
          k = (k + 1) % keys.length;
          keys.forEach((li, j) => { li.classList.toggle("is-past", j < k); li.classList.toggle("is-now", j === k); });
          const cap = $(".kbd", keys[k]); cap.classList.add("is-down"); setTimeout(() => cap.classList.remove("is-down"), 220);
        },
        onPlay: () => { k = -1; keys.forEach((li) => li.classList.remove("is-past", "is-now")); },
      });
      timeline(tl, d.scene);
      whenVisible(cv, d);
      const light = $(".light-key", pkDemo);
      if (light) light.addEventListener("click", () => {
        opts.lit = opts.lit === false;
        light.setAttribute("aria-pressed", String(opts.lit));
        $("span", light).textContent = opts.lit ? "Lighting: on" : "Lighting: off";
        if (REDUCED) d.redraw();
      });
    }
  }

  // Home: the pack menu. Pointing at a row plays that pack on the stage beside it; on phones each
  // row carries its own stage, playing while it is on screen.
  const selStage = $("#sel-stage");
  if (selStage) {
    const rows = $$(".sel-row[data-demo]");
    const wide = matchMedia("(min-width: 1001px)");
    const name = $("#sel-name"), label = $("#sel-label"), tl = $("#sel-tl");
    const stageFor = (row, host) => {
      if (row.dataset.demo === "chimes") {
        const urls = JSON.parse(row.dataset.sounds || "{}");
        const box = document.createElement("div"); box.className = "chimes";
        box.innerHTML = '<div class="wavs">' + [["arena", "Arena", "You enter"], ["ship", "Ship", "Your ship changes"], ["contact", "Contact", "A player in view"]]
          .filter(([k]) => urls[k]).map(([k, n, s]) => `<button type="button" class="wav" data-wav="${urls[k]}" data-tone="${k}" tabindex="-1"><span>${n}</span><canvas aria-hidden="true"></canvas><small>${s}</small></button>`).join("") + "</div>";
        host.append(box); Object.assign(sound.urls, urls);
        return { el: box, d: mountChimes(box) };
      }
      const cv = document.createElement("canvas");
      for (const k of ["demo", "sheet", "sounds"]) if (row.dataset[k]) cv.dataset[k] = row.dataset[k];
      host.append(cv);
      return { el: cv, d: mountDemo(cv, { onTick: host === selStage ? progress(tl) : null }) };
    };
    if (wide.matches) {
      const made = {}; let cur = null, seen = false;
      selStage.textContent = "";
      const show = (row) => {
        const id = row.dataset.demo;
        if (cur === id) return;
        if (cur && made[cur].d) made[cur].d.stop();
        if (!made[id]) made[id] = stageFor(row, selStage);
        cur = id;
        Object.entries(made).forEach(([k, v]) => v.el.classList.toggle("is-on", k === id));
        rows.forEach((r) => r.classList.toggle("is-on", r === row));
        name.textContent = $("b", row).textContent; label.textContent = row.dataset.label;
        timeline(tl, made[id].d && made[id].d.scene); progress(tl)(0);
        if (seen && made[id].d) made[id].d.play();
      };
      rows.forEach((r) => { r.addEventListener("pointerenter", () => show(r)); r.addEventListener("focus", () => show(r)); });
      show(rows[0]);
      if ("IntersectionObserver" in window) {
        new IntersectionObserver((es) => es.forEach((e) => {
          seen = e.isIntersecting; const d = made[cur] && made[cur].d;
          if (d) (seen ? d.play() : d.stop());
        }), { threshold: 0.3 }).observe(selStage);
      }
    } else {
      rows.forEach((r) => {
        const box = r.parentElement.querySelector(".sel-thumb");
        box.hidden = false;
        const st = document.createElement("div"); st.className = "stage"; box.append(st);
        const cap = document.createElement("p"); cap.className = "cap"; cap.textContent = r.dataset.label; box.append(cap);
        const { el, d } = stageFor(r, st);
        if (d) whenVisible(el, d);
      });
    }
  }

  /* ------------------------------------------------------ pack lists */

  $$(".plist canvas.thumb").forEach(mountThumb);
  // packs with a demo: its still frame, playing while the pointer is on the row
  $$(".plist canvas.thumb[data-demo]").forEach((c) => {
    const d = mountDemo(c), host = c.closest(".pitem") || c;
    if (!d) return;
    host.addEventListener("pointerenter", d.play); host.addEventListener("pointerleave", d.stop);
    host.addEventListener("focusin", d.play); host.addEventListener("focusout", d.stop);
  });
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
