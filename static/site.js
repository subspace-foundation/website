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
