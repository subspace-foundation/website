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
    // Escape closes the account menu first, when it is open (website#253), then this menu
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && nav.classList.contains("open") && !$("#acct-menu:not([hidden])")) { set(false); menuBtn.focus(); }
    });
    // a link closes the menu; the account key opening its own menu does not (it prevents the default)
    nav.addEventListener("click", (e) => { if (e.target.closest("a") && !e.defaultPrevented) set(false); });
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
  // Once signed in, the key opens a menu of the player's own pages (My arenas, My zones, My Armory,
  // Inbox, Friends, Account) and Sign out, so each is two clicks from any page. Signed in or not is read at each
  // click: the account module may set the key back to Sign in, and then the key is a plain link.
  const acctMenu = $("#acct-menu");
  if (acctKey && acctMenu) {
    const signedIn = () => acctKey.getAttribute("href") === "/settings/";
    const show = (open, focusKey = false) => {
      acctMenu.hidden = !open;
      acctKey.setAttribute("aria-expanded", String(open));
      if (!open && focusKey) acctKey.focus();
    };
    acctKey.setAttribute("aria-controls", "acct-menu");
    if (signedIn()) acctKey.setAttribute("aria-expanded", "false");
    acctKey.addEventListener("click", (e) => {
      if (!signedIn()) { show(false); acctKey.removeAttribute("aria-expanded"); return; }
      e.preventDefault();
      show(acctMenu.hidden);
      if (!acctMenu.hidden) acctMenu.querySelector("a")?.focus();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !acctMenu.hidden) show(false, true); });
    document.addEventListener("click", (e) => {
      if (!acctMenu.hidden && !acctMenu.contains(e.target) && !acctKey.contains(e.target)) show(false);
    });
    // Sign out, as the account page does: end this session, forget the name, go to sign in.
    const out = acctMenu.querySelector(".acct-out");
    out?.addEventListener("click", async () => {
      out.disabled = true;
      try {
        const m = await import("/static/account.js");
        const r = await m.api("/api/sessions/current", { method: "DELETE" });
        if (r.ok || (r.error && r.error.code === "not_signed_in")) {
          m.forgetPilot(undefined, document);
          location.assign(m.PATHS.signIn);
          return;
        }
        acctMenu.querySelector(".acct-menu-msg").textContent = m.messageFor(r);
      } catch {
        acctMenu.querySelector(".acct-menu-msg").textContent = "Couldn't reach the site. Try again, or sign out on the Account page.";
      }
      out.disabled = false;
    });
  }
  // Start an arena (home): to My arenas, where a zone's Start an arena form is, for a browser that
  // has signed in (the same stored hint); to sign in first, then My arenas, otherwise. A stale hint
  // costs nothing: My arenas sends a signed-out visitor to sign in and back.
  let pilot = "";
  try { pilot = localStorage.getItem("foundation.pilot") || ""; } catch { pilot = ""; }
  if (pilot) $$("[data-start-arena]").forEach((a) => { a.href = a.dataset.startArena || "/my-arenas/"; });
  // The account module (a same-origin module: the CSP allows it). On every page it asks the
  // service who is signed in and corrects the key (/api/me; a 401 means signed out). On the account
  // pages it also runs the page; if it cannot load, the page says what the no-script version says.
  if (acctKey || $("[data-acct]")) {
    import("/static/account.js").then((m) => {
      // The inbox key (static/inbox-head.js): its unread count and pop-ups, once the service says
      // who is signed in. Signed out, or without the module, the key stays hidden.
      const keyState = m.refreshKey(document);
      keyState.then((state) => {
        if (state !== "in" || !$(".inbox-key")) return;
        import("/static/inbox-head.js").then((h) => h.mount(document, { who: () => m.rememberedPilot() })).catch(() => {});
      });
      if ($("[data-acct]")) m.mount(document);
    }).catch(() => { if ($("[data-acct]")) document.documentElement.classList.add("acct-off"); });
  }
  // An admin page (/settings/running-the-site/): the 404 page until the service, for an admin,
  // sends its text. Without the module it stays the 404 page.
  if ($("[data-admin-page]")) {
    import("/static/admin.js").then((m) => m.mount(document)).catch(() => {});
  }
  // Add to my zone, on a feature's page and on a pack's that a feature carries: its own module.
  // Without it the button never appears, and the page says what the no-script version says.
  if ($("[data-add-feature]")) {
    import("/static/add-to-zone.js").then((m) => m.mount(document)).catch(() => {});
  }
  // A zone's public arena page (/arenas/): its own module.
  if ($("[data-arenas]")) {
    import("/static/arenas.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // A pilot's profile and wall (/pilot/?name=<name>): its own module.
  if ($("[data-pilot]")) {
    import("/static/profile.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // Your friends (/friends/): friends and requests, from /api/me/friends.
  if ($("[data-friends]")) {
    import("/static/friends.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // Your inbox (/inbox/): messages and notes, from /api/me/inbox and /api/me/messages.
  if ($("[data-inbox]")) {
    import("/static/inbox.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // A featured zone's page (/zones/wormhole/): its open arenas, from the arena directory.
  if ($("[data-zone-page]")) {
    import("/static/zone-page.js").then((m) => m.mount(document)).catch(() => {});
  }
  // Create's Build an arena: "Edit your arena" on a zone where a signed-in player has one.
  if (pilot && $("[data-your-arena]")) {
    import("/static/zone-page.js").then((m) => m.markPicker(document)).catch(() => {});
  }
  // The Foundry (/foundry/): shared game modes, public; its own module.
  if ($("[data-foundry]")) {
    import("/static/foundry.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // The roadmap (/roadmap/): the milestone path and the features board, public; its own module.
  if ($("[data-roadmap]")) {
    import("/static/roadmap.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // Wormhole's live chat (/zones/wormhole/): read-only, through the site's relay; its own module.
  if ($("[data-chat]")) {
    import("/static/chat.js").then((m) => m.mount(document)).catch(() => {});
  }
  // My Armory (/armory/): its own module, which builds on account.js.
  if ($("[data-armory]")) {
    import("/static/armory.js").then((m) => m.mount(document))
      .catch(() => document.documentElement.classList.add("acct-off"));
  }
  // My arenas (/my-arenas/): its own module, which builds on My zones' modules.
  if ($("[data-my-arenas]")) {
    import("/static/my-arenas.js").then((m) => m.mount(document))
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
    const glyphs = (s, x, y, row, k = 1) => {
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i); if (c < 32 || c > 127) continue;
        const idx = row * 96 + (c - 32);
        if (font) ctx.drawImage(font, (idx % 48) * 8, Math.floor(idx / 48) * 12, 8, 12, x + i * 8 * k, y, 8 * k, 12 * k);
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
      // o.scale enlarges the letters, o.align ("center", "right") places them by x, o.alpha fades them
      text(x, y, s, o = {}) {
        const k = o.scale || 1, w = s.length * 8 * k;
        const ax = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
        if (o.alpha != null) ctx.globalAlpha = Math.max(0, Math.min(1, o.alpha));
        glyphs(s, Math.round(ax), Math.round(y), ROW[o.color || "white"], k);
        ctx.globalAlpha = 1;
      },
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

  // Shapes for the Pack API 2 sketches, in HUD units. Each keeps the alpha it was drawn under.
  const MINE_HEX = "#ffd84d", THEIRS_HEX = "#5e9bff", NEUTRAL_HEX = "#c8c8c8";
  const DECK_THEMES = [   // Control Deck's themes; font and label are the game font's nearest colours
    { name: "Neon", main: "#5ef2ff", accent: "#ff5fa8", font: "blue", label: "pink" },
    { name: "Ember", main: "#ffa04d", accent: "#ffe066", font: "yellow", label: "yellow" },
    { name: "Mint", main: "#7dffb2", accent: "#5ec8ff", font: "green", label: "blue" },
    { name: "Violet", main: "#b48cff", accent: "#ff8ce0", font: "blue", label: "pink" },
    { name: "Mono", main: "#f0f0f0", accent: "#9aa6d0", font: "white", label: "blue" },
  ];
  const MINE_FW = "#5ef2ff", FW_COLOURS = ["#ffd25e", "#ff5fa8", "#5ef2ff", "#9bff6a", "#b48cff"], FW_CLIMB = 0.7, FW_AFTER = 1.6;
  const FW_ROCKETS = [{ at: 0.3, x: 200, y: 250, c: 0 }, { at: 0.7, x: 262, y: 256, c: 1 }, { at: 1.1, x: 350, y: 250, c: 2 },
    { at: 1.5, x: 412, y: 256, c: 3 }, { at: 2.4, x: 304, y: 240, c: -1, call: "ENCORE" }];
  const ST_MAIN = "#7dffb2", ST_ACCENT = "#ff5fa8", ST_TRACKS = [{ name: "Arena", beat: 2 }, { name: "Drift", beat: 1.5 }];
  const RH_YOURS = "#ffd84d", RH_THEIRS = "#5ea8ff", RH_KILLS = [[5, 0], [6.5, 1], [8, 0], [10.5, 0]];

  function box(ctx, x, y, w, h, col, a = 1) {
    const g = ctx.globalAlpha; ctx.globalAlpha = g * a; ctx.fillStyle = col; ctx.fillRect(x, y, w, h); ctx.globalAlpha = g;
  }
  function outline(ctx, x, y, w, h, col, a = 1) {
    const g = ctx.globalAlpha; ctx.globalAlpha = g * a; ctx.strokeStyle = col; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, w - 1, h - 1); ctx.globalAlpha = g;
  }
  function glow(ctx, x, y, r, col, a) {
    if (r <= 0) return;
    const g = ctx.globalAlpha, gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, col + "00");
    ctx.globalAlpha = g * Math.max(0, a); ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = g;
  }
  function glass(ctx, x, y, w, h, top) { box(ctx, x, y, w, h, "#0a1020", 0.82); if (top) box(ctx, x, y, w, 2, top, 0.85); }
  function spinRing(ctx, x, y, r, col, rot, a) {   // four arcs turning, like the packs' ring images
    const g = ctx.globalAlpha; ctx.globalAlpha = g * a; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(x, y, r, rot + i * Math.PI / 2, rot + i * Math.PI / 2 + Math.PI / 3); ctx.stroke(); }
    ctx.globalAlpha = g;
  }
  function apiWindow(ui, ctx, x, y, w, h, title, col) {   // ui.window: a title bar, fold and close keys
    glass(ctx, x, y, w, h); box(ctx, x, y, w, 16, "#131826", 0.95); box(ctx, x, y + 15, w, 1, col, 0.8);
    outline(ctx, x, y, w, h, col, 0.45);
    ui.text(x + 6, y + 2, title); ui.text(x + w - 26, y + 2, "_", { color: "blue" }); ui.text(x + w - 14, y + 2, "x", { color: "blue" });
  }
  function toggle(ui, ctx, x, y, label, on, col) {
    outline(ctx, x, y + 1, 10, 10, col, 0.8); if (on) box(ctx, x + 2, y + 3, 6, 6, col);
    ui.text(x + 16, y, label, { color: on ? "white" : "blue" });
  }
  function slider(ctx, x, y, w, f, col) {
    f = Math.max(0, Math.min(1, f));
    box(ctx, x, y, w, 2, "#273049"); box(ctx, x, y, w * f, 2, col); box(ctx, x + w * f - 2, y - 3, 5, 8, col);
  }
  function marker(ui, ctx, x, y, hex, label, col, kind) {   // a flag or ball on screen
    glow(ctx, x, y, 16, hex, 0.35);
    if (kind === "flag") {
      box(ctx, x - 4, y - 7, 1, 14, hex);
      ctx.fillStyle = hex; ctx.beginPath(); ctx.moveTo(x - 3, y - 7); ctx.lineTo(x + 6, y - 4); ctx.lineTo(x - 3, y - 1); ctx.fill();
    } else {
      ctx.fillStyle = hex; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
      const g = ctx.globalAlpha; ctx.globalAlpha = g * 0.6; ctx.strokeStyle = hex; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = g;
    }
    ui.text(x, y + 10, label, { align: "center", color: col });
  }
  function edgeArrow(ctx, x, y, ang, hex, t) {   // at the screen's edge, pointing at what is off it
    const a = 0.65 + 0.35 * Math.sin(t * 4);
    glow(ctx, x, y, 14, hex, 0.3 * a);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalAlpha *= a; ctx.fillStyle = hex;
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -6); ctx.lineTo(-2, 0); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function compassStrip(ui, ctx, cx, y, w, heading, th) {   // Control Deck's compass: 15-degree marks
    box(ctx, cx - w / 2, y, w, 14, "#0a1020", 0.7); box(ctx, cx - w / 2, y + 13, w, 1, th.main, 0.6);
    for (let d = 0; d < 360; d += 15) {
      const off = ((d - heading + 540) % 360) - 180;
      if (Math.abs(off) >= 85) continue;
      const fade = 1 - Math.abs(off) / 85, x = cx + off;
      if (d % 90 === 0) ui.text(x, y + 1, "NESW"[d / 90], { align: "center", color: d === 0 ? th.label : th.font, alpha: fade });
      else box(ctx, x, y + (d % 45 === 0 ? 4 : 7), 1, d % 45 === 0 ? 8 : 5, th.main, fade);
    }
    ctx.fillStyle = th.accent; ctx.beginPath(); ctx.moveTo(cx, y + 15); ctx.lineTo(cx - 4, y + 21); ctx.lineTo(cx + 4, y + 21); ctx.fill();
    ui.text(cx, y - 14, String(Math.round(heading) % 360).padStart(3, "0"), { align: "center", color: th.font });
  }
  function cursor(ctx, t, path) {   // the pointer a demo clicks with: [t, x, y] stops, eased between
    if (t < path[0][0] || t > path[path.length - 1][0]) return;
    let i = 0; while (i < path.length - 2 && t > path[i + 1][0]) i++;
    const [t0, x0, y0] = path[i], [t1, x1, y1] = path[i + 1];
    const k = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 1, e = k * k * (3 - 2 * k);
    const x = Math.round(x0 + (x1 - x0) * e), y = Math.round(y0 + (y1 - y0) * e);
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 12); ctx.lineTo(x + 3, y + 9); ctx.lineTo(x + 8, y + 9); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  function fwRocket(ui, ctx, a, r, k) {   // one Fireworks rocket, a seconds after launch
    if (a < 0) return;
    const col = r.c < 0 ? FW_COLOURS[0] : FW_COLOURS[r.c], top = r.y - 92;
    if (a < FW_CLIMB) {
      const e = 1 - (1 - a / FW_CLIMB) ** 2, hy = r.y - 92 * e;
      for (let i = 0; i < 8; i++) box(ctx, r.x - 1, hy + i * 3, 2, 3, col, 0.7 * (1 - i / 8));
      glow(ctx, r.x, hy, 8, col, 0.7); box(ctx, r.x - 1, hy - 1, 3, 3, "#ffffff");
      return;
    }
    const b = a - FW_CLIMB; if (b > FW_AFTER) return;
    const fade = 1 - b / FW_AFTER;
    if (b < 0.25) glow(ctx, r.x, top, 44, col, 0.8 * (1 - b / 0.25));
    const g = ctx.globalAlpha; ctx.globalAlpha = g * fade * 0.7; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(r.x, top, 8 + b * 70, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = g;
    const rr = rng(100 + k);
    for (let i = 0; i < 30; i++) {   // stars: they fall
      const an = rr() * Math.PI * 2, sp = 22 + rr() * 46, dist = sp * b * (1 - b * 0.3);
      box(ctx, r.x + Math.cos(an) * dist - 1, top + Math.sin(an) * dist + 26 * b * b - 1, 2, 2, col, fade);
    }
    if (b < 0.8) {   // sparks: they do not
      ctx.globalAlpha = g * (1 - b / 0.8); ctx.strokeStyle = "#fff6d0"; ctx.lineWidth = 1;
      for (let i = 0; i < 14; i++) {
        const an = rr() * Math.PI * 2, d = (60 + rr() * 40) * b;
        ctx.beginPath(); ctx.moveTo(r.x + Math.cos(an) * Math.max(0, d - 6), top + Math.sin(an) * Math.max(0, d - 6));
        ctx.lineTo(r.x + Math.cos(an) * d, top + Math.sin(an) * d); ctx.stroke();
      }
      ctx.globalAlpha = g;
    }
    if (r.call) {   // the callout: the colour's glow behind white letters, rising
      glow(ctx, r.x, top - 30 - b * 14, 42, col, 0.4 * fade);
      ui.text(r.x, top - 42 - b * 14, r.call, { align: "center", scale: 2, alpha: fade });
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
    // foundation.voice-menu: V (the chat line empty) opens a box at the left, above the chat log
    // (x 8, its foot 120 above the screen's): a yellow head with the keys so far and who hears this
    // level, then sub-menus ("C  Compliment >"), then lines, 12 px a row. A line's letter closes it
    // and sends the line as the player's own chat; pack holders hear its clip.
    voicemenu: (() => {
      const ROOT = [["yellow", "V"], ...[["G", "Global"], ["A", "Attack"], ["D", "Defend"], ["F", "Flag"],
        ["B", "Base"], ["N", "Need"], ["T", "Target"], ["W", "Warn"], ["M", "Move"], ["S", "Self"],
        ["C", "Command"], ["P", "Ball"], ["V", "Very quick"]].map(([k, l]) => ["white", k + "  " + l + " >"])];
      const G = [["yellow", "V G  (everyone)"], ...["C  Compliment >", "R  Respond >", "T  Taunt >", "Y  Yes",
        "N  No", "H  Hi", "B  Bye", "O  Oops", "Q  Quiet!", "W  Woohoo!"].map((r) => ["white", r])];
      const D = [["yellow", "V D  (team)"], ...["B  Defend the base!", "F  Defend our flags!",
        "C  Cover the carrier!", "M  Cover me!"].map((r) => ["white", r])];
      const box = (ui, rows) => {
        const w = Math.max(...rows.map((r) => r[1].length)) * 8 + 8, h = rows.length * 12 + 4;
        const top = Math.max(4, GH - 120 - h);
        ui.panel(8, top, w, h);
        rows.forEach(([c, r], i) => ui.text(12, top + 2 + i * 12, r, { color: c }));
      };
      return {
        // narrow: the whole box (top 68, 14 rows) and both chat lines, one pixel per game pixel on
        // home's 384-wide cards (website#281)
        length: 10.4, still: 2.2, crop: [0, 40, 400, 225], narrow: [0, 56, 384, 216],
        events: [{ t: 0.6, key: "V", text: "V" }, { t: 1.8, key: "G", text: "G" },
          { t: 3, key: "H", clip: "gh", text: "H" }, { t: 5.2, key: "V", text: "V" },
          { t: 6.4, key: "D", text: "D" }, { t: 7.6, key: "B", clip: "db", text: "B" }],
        draw(ui, ctx, t) {
          space(ctx, t, [3, 1]);
          if (t >= 0.6 && t < 1.8 || t >= 5.2 && t < 6.4) box(ui, ROOT);
          else if (t >= 1.8 && t < 3) box(ui, G);
          else if (t >= 6.4 && t < 7.6) box(ui, D);
          // the line, as the player's own chat: public in blue, team in yellow
          if (t >= 3 && t < 9.8) ui.text(12, GH - 116, "Pilot> Hi!", { color: "blue" });
          if (t >= 7.6) ui.text(12, GH - 104, "Pilot> Defend the base!", { color: "yellow" });
        },
      };
    })(),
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
    // The Pack API 2 demos (foundation.*) draw in the screen's pixels in their own colours; these
    // sketch what each script draws, at half size in HUD units, with the game font for its text.
    // foundation.arena-board: the board at the right (scores, team sizes, top pilots), a marker on each
    // flag and ball on screen and an arrow at the screen's edge for each one off it, the ships in view
    // split by team, and a banner for a goal. Its key turns on pretend players, as here.
    arenaboard: {
      length: 8, still: 2.2, crop: [256, 40, 384, 216], narrow: [256, 40, 384, 216],
      events: [{ t: 1, text: "Flag and ball: markers" }, { t: 4, text: "Goal: a banner" }],
      draw(ui, ctx, t) {
        space(ctx, t, [8, 3]);
        const sx = 352, sy = 150;
        marker(ui, ctx, sx + Math.cos(t * 0.8) * 52, sy + Math.sin(t * 0.8) * 30, MINE_HEX, "FLAG", "yellow", "flag");
        marker(ui, ctx, sx - 40 + Math.sin(t * 1.7) * 16, sy - 66, NEUTRAL_HEX, "BALL", "white", "ball");
        drawShip(ctx, sx, sy, -0.6 + Math.sin(t * 0.6) * 0.3, MINE_HEX, 20);
        edgeArrow(ctx, 266, 130 + Math.sin(t * 1.3) * 8, Math.PI, THEIRS_HEX, t);   // their flag, off to the left
        edgeArrow(ctx, 296, 246, Math.PI / 2, NEUTRAL_HEX, t + 0.5);                // a ball below
        // the ships in view, split by team
        const mine = 3, theirs = 2, bx = 346, bw = 64;
        ui.text(bx + bw / 2, 214, "IN VIEW", { align: "center", color: "blue" });
        box(ctx, bx, 232, bw, 4, "#0a1020", 0.8);
        box(ctx, bx, 232, bw * mine / (mine + theirs), 4, MINE_HEX);
        box(ctx, bx + bw * mine / (mine + theirs), 232, bw * theirs / (mine + theirs), 4, THEIRS_HEX);
        ui.text(bx - 6, 228, String(mine), { align: "right", color: "yellow" });
        ui.text(bx + bw + 6, 228, String(theirs), { color: "blue" });
        // the board
        const x = 446, y = 60, w = 180, goal = t >= 4;
        ui.text(x + w, 44, "PREVIEW: PRETEND PLAYERS", { align: "right", color: "blue" });
        glass(ctx, x, y, w, 182, MINE_HEX);
        ui.text(x + 8, y + 6, "ARENA BOARD");
        ui.text(x + w - 8, y + 6, "SCORE", { align: "right", color: "blue" });
        [["YOUR TEAM", goal ? 4 : 3, 4, MINE_HEX, "yellow"], ["FREQ 1", 2, 3, THEIRS_HEX, "blue"]].forEach(([n, sc, size, hex, col], i) => {
          const ty = y + 24 + i * 24;
          ui.text(x + 8, ty, n, { color: col });
          ui.text(x + w - 8, ty, String(sc), { align: "right", color: col, scale: i === 0 && goal && t < 4.6 ? 1.5 : 1 });
          box(ctx, x + 8, ty + 14, 120, 3, "#1c2232");
          box(ctx, x + 8, ty + 14, 120 * size / 6, 3, hex);
        });
        ui.text(x + 8, y + 76, "TOP PILOTS", { color: "blue" });
        ui.text(x + w - 8, y + 76, "K / D", { align: "right", color: "blue" });
        [["Vortex", 14, 6, 0], ["Kestrel", 11, 9, 0], ["Ember", 9, 4, 1], ["You", 8, 3, 2], ["Nova", 7, 7, 0], ["Halcyon", 5, 0, 1]]
          .forEach(([n, k, d, team], i) => {
            const ry = y + 92 + i * 14;
            if (team === 2) box(ctx, x + 4, ry - 1, w - 8, 13, MINE_HEX, 0.18);
            ui.text(x + 8, ry, (i + 1) + ". " + n, { color: team ? "yellow" : "blue" });
            ui.text(x + w - 8, ry, k + " / " + d, { align: "right" });
          });
        if (goal && t < 6.6) {
          const a = Math.min(1, (t - 4) * 4, (6.6 - t) * 3);
          ctx.globalAlpha = a; glass(ctx, 264, 70, 170, 50, MINE_HEX); ctx.globalAlpha = 1;
          ui.text(349, 76, "GOAL!", { align: "center", color: "yellow", scale: 2, alpha: a });
          ui.text(349, 102, "YOUR TEAM SCORES", { align: "center", alpha: a });
        }
      },
    },
    // foundation.control-deck: its key (the first free of F9, F10, F11) opens a window of every
    // widget kind; what it sets (reticle, compass, speed bar, callsign, theme) is drawn round your
    // ship, and Save keeps it with oss.save for next time.
    controldeck: {
      length: 9.4, still: 7, crop: [8, 8, 560, 315], narrow: [8, 8, 560, 315],
      events: [{ t: 0.5, key: "F9", text: "F9: open" }, { t: 1.5, key: "Click" }, { t: 2.6, key: "Drag", text: "Settings" },
        { t: 4, key: "Type" }, { t: 5.4, key: "Pick", text: "Theme" }, { t: 6.6, key: "Save" }, { t: 8, key: "F9", text: "F9: close" }],
      draw(ui, ctx, t) {
        space(ctx, t, [4, 1]);
        const th = t >= 5.4 ? DECK_THEMES[1] : DECK_THEMES[0];
        const speedOn = t < 1.5, size = t < 2.6 ? 1 : t < 3.4 ? 1 + (t - 2.6) / 0.8 * 0.4 : 1.4;
        const call = t < 4 ? "" : "ACE".slice(0, Math.min(3, Math.floor((t - 4) / 0.25) + 1));
        // the HUD it sets up, round the ship
        const sx = 420, sy = 196, rot = t * 0.35, r = 18 * size;
        glow(ctx, sx, sy, r * 2, th.main, 0.35 * 0.6);
        spinRing(ctx, sx, sy, r, th.main, rot * 1.7, 0.85);
        spinRing(ctx, sx, sy, r * 0.7, th.accent, -rot * 3, 0.5);
        drawShip(ctx, sx, sy, rot - Math.PI / 2, "#d6d6d6", 16);
        ui.text(sx, sy - r - 16, (call || "YOU").toUpperCase(), { align: "center", color: th.font });
        if (speedOn) {
          const f = 0.45 + 0.25 * Math.sin(t * 1.3);
          box(ctx, sx - 23, sy + r + 8, 46, 3, "#0a1020", 0.75);
          box(ctx, sx - 23, sy + r + 8, 46 * f, 3, th.main);
          ui.text(sx, sy + r + 14, String(Math.round(f * 600)), { align: "center", color: th.font });
        }
        compassStrip(ui, ctx, 400, 36, 180, ((rot * 180 / Math.PI) % 360 + 360) % 360, th);
        // the window
        if (t < 0.5 || t >= 8) return;
        const x = 24, y = 24, w = 208, by = y + 20;
        apiWindow(ui, ctx, x, y, w, 274, "Control Deck", th.main);
        ui.text(x + 8, by, "SHOW", { color: th.label });
        [["Reticle", true], ["Compass", true], ["Speed bar", speedOn]].forEach(([n, on], i) => {
          toggle(ui, ctx, x + 8, by + 14 + i * 16, n, on, th.main);
        });
        ui.text(x + 8, by + 64, "RETICLE SIZE", { color: th.label });
        slider(ctx, x + 112, by + 69, 88, (size - 0.6) / 1, th.main);
        ui.text(x + 8, by + 82, "GLOW", { color: th.label });
        slider(ctx, x + 112, by + 87, 88, 0.6, th.main);
        ui.text(x + 8, by + 100, "CALLSIGN", { color: th.label });
        box(ctx, x + 8, by + 114, w - 16, 16, "#05080f", 0.9); outline(ctx, x + 8, by + 114, w - 16, 16, th.main, 0.6);
        if (call) ui.text(x + 12, by + 116, call);
        else ui.text(x + 12, by + 116, "Type a callsign", { color: "blue", alpha: 0.6 });
        if (t >= 3.6 && t < 5 && Math.floor(t * 3) % 2) box(ctx, x + 13 + call.length * 8, by + 116, 1, 12, "#d6d6d6");
        ui.text(x + 8, by + 136, "THEME", { color: th.label });
        box(ctx, x + 8, by + 150, w - 16, 64, "#05080f", 0.9); outline(ctx, x + 8, by + 150, w - 16, 64, th.main, 0.6);
        DECK_THEMES.forEach((d, i) => {
          if (d === th) box(ctx, x + 9, by + 152 + i * 12, w - 18, 12, th.main, 0.22);
          ui.text(x + 14, by + 152 + i * 12, d.name, { color: d.font });
        });
        ["Save", "Reset"].forEach((n, i) => {
          const bx = x + 8 + i * 100;
          box(ctx, bx, by + 234, 92, 18, "#131826"); outline(ctx, bx, by + 234, 92, 18, th.main, 0.7);
          ui.text(bx + 46, by + 237, n, { align: "center" });
        });
        if (t >= 6.6 && t < 8) ui.text(x + 54, by + 220 - Math.min(1, (t - 6.6) / 0.3) * 4, "SAVED", { align: "center", color: th.label, alpha: (t - 6.6) / 0.3 });
        cursor(ctx, t, [[1, 150, 120], [1.4, x + 13, by + 51], [1.6, x + 13, by + 51], [2.4, x + 112 + 35, by + 70],
          [2.6, x + 112 + 35, by + 70], [3.4, x + 112 + 70, by + 70], [3.7, x + 90, by + 122], [5.1, x + 90, by + 122],
          [5.4, x + 40, by + 170], [6.3, x + 54, by + 243], [7.2, x + 54, by + 243]]);
      },
    },
    // foundation.fireworks: a kill sends up a rocket where the ship died, which bursts into stars that
    // fall and sparks that do not, with a shock ring and a callout; your own kills burst gold. A
    // shield bubble pulses under your team's ships, and ships leave light trails. Its key sends up a
    // show of five rockets round your ship, as here.
    fireworks: {
      length: 5.2, still: 3.3, crop: [80, 20, 480, 270], narrow: [140, 50, 352, 198],
      events: [...FW_ROCKETS.map((r, i) => ({ t: r.at, tone: "launch", text: i === 0 ? "Rockets climb" : "" })),
        ...FW_ROCKETS.map((r, i) => ({ t: r.at + FW_CLIMB, tone: "burst", text: i === 4 ? "Finale and callout" : "" }))],
      draw(ui, ctx, t) {
        space(ctx, t, [3, 1]);
        const ships = [[MINE_FW, 1, (u) => [300 + Math.sin(u * 0.5) * 34, 236 + Math.cos(u * 0.4) * 10]],
          [MINE_FW, 1, (u) => [440 + Math.cos(u * 0.6) * 20, 196 + Math.sin(u * 0.7) * 16]],
          [THEIRS_HEX, 0, (u) => [170 + Math.sin(u * 0.45 + 1) * 40, 150 + Math.cos(u * 0.5) * 30]]];
        ctx.globalCompositeOperation = "lighter";
        for (const [col, bubble, at] of ships) {
          for (let i = 16; i >= 1; i--) { const [px, py] = at(t - i * 0.07); box(ctx, px - 1, py - 1, 2, 2, col, 0.5 * (1 - i / 17)); }
          if (bubble) { const [px, py] = at(t); const rr = 20 * (1 + 0.06 * Math.sin(t * 4)); glow(ctx, px, py, rr * 1.4, MINE_FW, 0.18); spinRing(ctx, px, py, rr, MINE_FW, t * 0.8, 0.55); }
        }
        FW_ROCKETS.forEach((r, k) => fwRocket(ui, ctx, t - r.at, r, k));
        ctx.globalCompositeOperation = "source-over";
        for (const [col, , at] of ships) {
          const [px, py] = at(t), [qx, qy] = at(t - 0.1);
          drawShip(ctx, px, py, Math.atan2(py - qy, px - qx), col === MINE_FW ? "#d6d6d6" : col, 15);
        }
      },
    },
    // foundation.soundtrack: two looping tracks that fade in at the start, crossfade when you pick the
    // other one and fade out when music is turned off, in a window with bars that move on the beat.
    // Drawn silent here; the recording below has the music.
    soundtrack: {
      length: 11, still: 4.9, crop: [272, 62, 368, 207], narrow: [272, 62, 368, 207],
      events: [{ t: 0.05, text: "Fade in" }, { t: 4, key: "Pick", text: "Crossfade" }, { t: 8, key: "Click", text: "Music off" }],
      draw(ui, ctx, t) {
        space(ctx, t, [2, 0.5]);
        const ease = (v) => Math.max(0, Math.min(1, v));
        const arena = t < 4 ? ease(t / 1.5) : ease(1 - (t - 4) / 2);
        const drift = t < 4 ? 0 : t < 8 ? ease((t - 4) / 2) : ease(1 - (t - 8) / 1.5);
        const on = t < 8, track = t < 4 ? 0 : 1, level = Math.max(arena, drift);
        const x = 330, y = 68, w = 250, by = y + 20;
        apiWindow(ui, ctx, x, y, w, 196, "Soundtrack", ST_MAIN);
        ui.text(x + 8, by, on ? "NOW PLAYING" : "MUSIC OFF", { color: "blue" });
        ui.text(x + 8, by + 14, on ? ST_TRACKS[track].name.toUpperCase() : "-", { color: "green", scale: 2 });
        for (let i = 0; i < 18; i++) {
          const beat = ST_TRACKS[track].beat * (1 + (i % 3)), ph = i * 0.9;
          const bh = 3 + level * 26 * Math.abs(Math.sin(Math.PI * beat * t + ph));
          box(ctx, x + 8 + i * 13, by + 72 - bh, 9, bh, i % 4 === 3 ? ST_ACCENT : ST_MAIN, 0.85);
        }
        ST_TRACKS.forEach((tr, i) => {
          const v = i ? drift : arena, ly = by + 80 + i * 13;
          ui.text(x + 8, ly, tr.name, { color: i === track && on ? "green" : "blue" });
          box(ctx, x + 64, ly + 5, 170, 3, "#1c2232");
          box(ctx, x + 64, ly + 5, 170 * v, 3, i ? ST_ACCENT : ST_MAIN);
        });
        toggle(ui, ctx, x + 8, by + 110, "Music", on, ST_MAIN);
        box(ctx, x + 120, by + 108, 122, 28, "#05080f", 0.9); outline(ctx, x + 120, by + 108, 122, 28, ST_MAIN, 0.6);
        ST_TRACKS.forEach((tr, i) => {
          if (i === track) box(ctx, x + 121, by + 110 + i * 12, 120, 12, ST_MAIN, 0.22);
          ui.text(x + 126, by + 110 + i * 12, tr.name, { color: i === track ? "green" : "white" });
        });
        ui.text(x + 8, by + 146, "EFFECTS", { color: "blue" });
        slider(ctx, x + 80, by + 151, 154, 0.8, ST_MAIN);
        cursor(ctx, t, [[3, 300, 150], [3.8, x + 160, by + 128], [4.4, x + 160, by + 128], [7.6, x + 13, by + 115], [8.4, x + 13, by + 115]]);
      },
    },
    // foundation.round-hud: rounds the pack runs itself. A warm-up counts down 3, 2, 1 and GO; in the
    // round each kill scores for the killer's team, with a "+1" rising from its bar; the last ten
    // seconds turn the clock red with a tick each second; then a banner for the winner. Its key
    // starts a short preview round with pretend kills, as here (a real round lasts two minutes).
    roundhud: {
      length: 17, still: 9.2, crop: [112, 20, 416, 234], narrow: [160, 20, 320, 180],
      events: [{ t: 0, tone: "tick", text: "3, 2, 1, GO" }, { t: 1, tone: "tick" }, { t: 2, tone: "tick" },
        { t: 3, tone: "go" },
        ...RH_KILLS.map((k, i) => ({ t: k[0], tone: "point", text: i === 2 ? "+1 a kill, red clock" : "" })),
        ...[4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((s) => ({ t: s + 0.02, tone: "tick" })),
        { t: 14, tone: "end", text: "Winner" }],
      draw(ui, ctx, t) {
        space(ctx, t, [5, 2]);
        const cx = 320, warm = t < 3, over = t >= 14;
        const left = warm ? 3 - Math.floor(t) : over ? 0 : Math.max(0, 11 - Math.floor(t - 3));
        const score = [0, 0];
        RH_KILLS.forEach(([at, team]) => { if (t >= at) score[team]++; });
        ui.text(cx, 26, warm ? "WARM-UP" : over ? "ROUND OVER" : "ROUND 1", { align: "center", color: "blue" });
        ui.text(cx, 40, "0:" + String(left).padStart(2, "0"), { align: "center", scale: 3, color: !warm && !over && left <= 10 ? "red" : "white" });
        ui.text(cx, 80, "MOST KILLS WINS THE ROUND", { align: "center", color: "blue" });
        [["YOU", RH_YOURS, "yellow", -1], ["TEAM 1", RH_THEIRS, "blue", 1]].forEach(([n, hex, col, side], i) => {
          const bx = side < 0 ? cx - 112 : cx + 12;
          box(ctx, bx, 98, 100, 5, "#1c2232");
          box(ctx, bx, 98, Math.min(100, score[i] * 25), 5, hex);
          ui.text(bx, 106, n, { color: col });
          ui.text(bx + 100, 106, String(score[i]), { align: "right", color: col });
        });
        RH_KILLS.forEach(([at, team]) => {
          const a = t - at; if (a < 0 || a > 1) return;
          const bx = team === 0 ? cx - 112 : cx + 12;
          ui.text(bx + Math.min(100, score[team] * 25), 96 - a * 22, "+1", { align: "center", color: team ? "blue" : "yellow", alpha: 1 - a });
        });
        if (warm) {
          const f = t % 1;
          ui.text(cx, 170 - (5 - f * 2) * 6, String(3 - Math.floor(t)), { align: "center", scale: 5 - f * 2, alpha: 1 - f * 0.6 });
        } else if (t < 4) {
          const f = t - 3;
          ui.text(cx, 170 - (4 + f) * 6, "GO!", { align: "center", scale: 4 + f, color: "green", alpha: 1 - f });
        }
        if (over) {
          const a = Math.min(1, (t - 14) * 4);
          ctx.globalAlpha = a; glass(ctx, cx - 128, 142, 256, 60, RH_YOURS); ctx.globalAlpha = 1;
          ui.text(cx, 150, "YOUR TEAM WINS", { align: "center", color: "yellow", scale: 2, alpha: a });
          ui.text(cx, 178, score[0] + " - " + score[1], { align: "center", alpha: a });
          ui.text(cx, 212, "NEXT ROUND IN " + Math.max(1, Math.ceil(6 - (t - 14))), { align: "center", color: "blue", alpha: a });
        }
      },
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

  // A preview's own sounds (website#229): the ones in its data-sounds, heard only while the sound key
  // in its own stage is on (preview-sound.js wires the keys). A preview without a key, such as a list
  // thumbnail, stays silent.
  function voiceOf(el, stage = el.parentElement) {
    let urls = {};
    try { urls = JSON.parse(el.dataset.sounds || "{}"); } catch (e) { /* no sounds */ }
    const key = stage && Array.from(stage.children).find((c) => c.matches("button.pv-sound"));
    return (name, vol = 0.5) => {
      if (!key || key.getAttribute("aria-pressed") !== "true" || !urls[name]) return;
      const a = new Audio(urls[name]); a.volume = vol; const p = a.play(); if (p) p.catch(() => {});
    };
  }

  // Mount a demo on a canvas; returns { play, stop, scene }. Plays nothing under reduced motion.
  function mountDemo(canvas, o = {}) {
    const sc = SCENES[canvas.dataset.demo]; if (!sc) return null;
    const playSound = voiceOf(canvas);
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
  // sweeps the wave. play() steps through the three in turn, silent unless its own sound key is on.
  function mountChimes(root) {
    const playSound = voiceOf(root, root);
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
        document.dispatchEvent(new CustomEvent("preview-sound-solo", { detail: root }));  // and quiets the others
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
        host.append(box);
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

  // Home: the pack examples and the features, each playing its demo while it is on screen.
  $$(".hc-stage canvas[data-demo], .hs-stage canvas[data-demo]").forEach((c) => {
    const d = mountDemo(c);
    if (d) whenVisible(c, d);
  });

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
        : by === "name" ? a.dataset.name.localeCompare(b.dataset.name)
        : (+a.dataset.rank) - (+b.dataset.rank));   // featured: the order the page was built in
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
