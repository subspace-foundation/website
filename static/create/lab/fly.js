// Ship Lab: Watch it fly. A ship, its exhaust, shots and bursts at the game's own size and speed.
//
//   FLIES, shots(kind)                what flies, and the shots each sheet offers (rows, frames, burst)
//   shipStep(ship, keys, dt, W, H)    one step of a flown ship: steer, thrust, cap the speed, move
//   frameAt(t, first, n, dur)         which frame of a row shows `t` seconds in
//   puffFrame(ageMs, n)               which frame an exhaust or trail puff shows, playing once in 0.3 s
//   startFly(canvas, options)         the stage: draws and animates on a canvas (the thin browser part)
//
// Speeds are pixels per 10 seconds, as arena settings give them. A ship flown with the arrows or WASD
// moves as the game moves it (oss-sim world.rs, fixed.rs): each second thrust t adds t×10 px/s to its
// speed, which tops out at InitialSpeed/10 px/s, and it turns InitialRotation/400 of a circle a
// second; it shows the nearest of its 40 headings (0 = up, clockwise). While thrusting it leaves
// exhaust, a puff every 1/12 s playing 19 frames in 0.3 s. Bullets play 4 frames every 0.15 s and go
// off as explode0 (16 px, 0.4 s); bombs and thor play 10 frames a second and go off as explode2
// (80 px, 1.25 s), EMP bombs as empburst (80 px, 0.5 s). With reduced motion the stage shows a still.
//
// Rewritten from the maintainer's Dare zone Armory (dare-zone armory-kit.js, Watch it fly). Pure but
// for startFly, for node tests.

/** The kinds Watch it fly shows. */
export const FLIES = ["bullets", "bombs", "rocket", "powerb", "exhaust", "ship"];
/** Each burst: frame width, frame height, how long it plays (s). */
export const BOOM = { explode0: [16, 16, 0.4], explode2: [80, 80, 1.25], empburst: [80, 80, 0.5] };
export const SHIPS = ["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"];
/** The arena setting each kind's speed comes from: [section ("" for the ship's own), key]. */
export const SPEED_KEY = {
  bullets: ["", "BulletSpeed"], bombs: ["", "BombSpeed"], rocket: ["Rocket", "RocketSpeed"],
  powerb: ["", "SoccerBallSpeed"], exhaust: ["", "MaximumSpeed"], ship: ["", "InitialSpeed"],
};
/** The game's defaults, where an arena doesn't set them. */
export const DEFAULT_SPEED = { bullets: 2000, bombs: 2000, rocket: 3000, powerb: 2000, exhaust: 3000, ship: 2010 };
export const SHIP_DEFAULTS = { InitialThrust: 15, InitialRotation: 200 };
/** Keys a flown ship listens to. */
export const FLY_KEYS = { arrowleft: "left", a: "left", arrowright: "right", d: "right", arrowup: "fwd", w: "fwd", arrowdown: "back", s: "back" };
/** A ship sheet: 40 headings, 10 to a row. */
export const HEADINGS = 40;
/** How long a puff plays, in ms. */
export const PUFF_MS = 300;
/** The longest step a frame takes (s): a slow or hidden tab doesn't jump. */
export const MAX_STEP = 0.05;

/** The shots a sheet offers: a row's first frame, frames, seconds per loop, frame size and burst. */
export function shots(kind) {
  const lv = [0, 1, 2, 3];
  if (kind === "bullets")
    return [
      ...lv.map((l) => ({ label: `Level ${l + 1}`, first: l * 4, n: 4, dur: 0.15, w: 5, boom: "explode0" })),
      ...lv.map((l) => ({ label: `Bouncing level ${l + 1}`, first: 20 + l * 4, n: 4, dur: 0.15, w: 5, boom: "explode0" })),
    ];
  // The rocket's trail plays all 26 frames per puff; a ship's exhaust only the first row's 19.
  if (kind === "rocket") return [{ label: "Rocket", trail: true, w: 24, frames: 26, every: 1000 / 30 }];
  if (kind === "ship") return [{ label: "Fly it", pilot: true }];
  if (kind === "exhaust") return [{ label: "Exhaust", trail: true, w: 16, frames: 19, every: 1000 / 12 }];
  // The ball rolls, playing its row 10 frames a second, and bounces off both ends.
  if (kind === "powerb")
    return [{ label: "Normal", roll: true, first: 0, n: 10, dur: 1, w: 16 }, { label: "Phased", roll: true, first: 10, n: 10, dur: 1, w: 16 }];
  if (kind === "bombs")
    return [
      ...lv.map((l) => ({ label: `Level ${l + 1}`, first: l * 10, n: 10, dur: 1, w: 16, boom: "explode2" })),
      ...lv.map((l) => ({ label: `EMP level ${l + 1}`, first: 40 + l * 10, n: 10, dur: 1, w: 16, boom: "empburst" })),
      ...lv.map((l) => ({ label: `Bouncing level ${l + 1}`, first: 80 + l * 10, n: 10, dur: 1, w: 16, boom: "explode2" })),
      { label: "Thor", first: 120, n: 10, dur: 1, w: 16, boom: "explode2" },
    ];
  throw new RangeError(`${kind} doesn't fly.`);
}

/** A speed setting as the stage uses it: 100 to 20000 pixels per 10 s, the default when unset. */
export const clampSpeed = (v, fallback) => Math.max(100, Math.min(20000, Number(v) || fallback));

/** Which frame of a row shows `t` seconds in: `n` frames every `dur` seconds, from `first`. */
export const frameAt = (t, first, n, dur) => first + (Math.floor((t / dur) * n) % n);

/** Which of `n` frames a puff `ageMs` old shows (it plays once in PUFF_MS). */
export const puffFrame = (ageMs, n) => Math.min(n - 1, Math.floor((ageMs / PUFF_MS) * n));

/** Which of a burst's `n` frames shows `t` seconds after it went off, or -1 once it is over. */
export const boomFrame = (t, boom, n) => (t < BOOM[boom][2] ? Math.min(n - 1, Math.floor((t / BOOM[boom][2]) * n)) : -1);

/** The heading (0..39, 0 up, clockwise) a turn `rot` (0..1 of a circle) shows, and its direction. */
export function heading(rot) {
  const h = Math.floor(rot * HEADINGS + 1e-9) % HEADINGS, a = (h / HEADINGS) * 2 * Math.PI;
  return { h, dx: Math.sin(a), dy: -Math.cos(a) };
}

/** A ship at rest in the middle of a W×H space, nose up. `speed` is its InitialSpeed (px per 10 s). */
export function newShip(W, H, { speed = DEFAULT_SPEED.ship, thrust = SHIP_DEFAULTS.InitialThrust, rotation = SHIP_DEFAULTS.InitialRotation } = {}) {
  return { x: W / 2, y: H / 2, vx: 0, vy: 0, rot: 0, pxs: clampSpeed(speed, DEFAULT_SPEED.ship) / 10, thrust, turn: rotation };
}

/**
 * The ship `dt` seconds on (capped at MAX_STEP) with `keys` held (a set of "left", "right", "fwd",
 * "back"): turned, thrust along its heading, its speed capped, moved and wrapped round the space.
 * Returns the new ship and how it thrust (1 forward, -1 back, 0 not).
 */
export function shipStep(ship, keys, dt, W, H) {
  dt = Math.max(0, Math.min(MAX_STEP, dt));
  const s = { ...ship }, turn = s.turn / 400;
  if (keys.has("left")) s.rot -= turn * dt;
  if (keys.has("right")) s.rot += turn * dt;
  s.rot = ((s.rot % 1) + 1) % 1;
  const { dx, dy } = heading(s.rot);
  const thrusting = keys.has("fwd") ? 1 : keys.has("back") ? -1 : 0;
  if (thrusting) {
    s.vx += dx * s.thrust * 10 * thrusting * dt;
    s.vy += dy * s.thrust * 10 * thrusting * dt;
  }
  const v = Math.hypot(s.vx, s.vy);
  if (v > s.pxs) { s.vx *= s.pxs / v; s.vy *= s.pxs / v; }
  s.x = (((s.x + s.vx * dt) % W) + W) % W;
  s.y = (((s.y + s.vy * dt) % H) + H) % H;
  return { ship: s, thrusting };
}

/** Puffs (each { x, y, at } in ms) with a new one at (x, y) when due (`every` ms apart), and old ones gone. */
export function puffs(list, now, every, add, x, y) {
  const out = list.filter((p) => now - p.at < PUFF_MS);
  if (add && (!list.length || now - list[list.length - 1].at > every)) out.push({ x, y, at: now });
  return out;
}

/** Where a shot is `t` seconds after it left x = 12 at `pxs` pixels a second. */
export const shotX = (t, pxs) => 12 + t * pxs;

/** A rolling ball's next x and direction, bouncing between 12 and W - 12 - w. */
export function roll(x, dir, pxs, dt, W, w) {
  x += dir * pxs * Math.max(0, Math.min(MAX_STEP, dt));
  if (x > W - 12 - w) return [W - 12 - w, -1];
  if (x < 12) return [12, 1];
  return [x, dir];
}

// ---------------------------------------------------------------- the stage (browser only)

/**
 * Starts Watch it fly on `canvas`. options: { kind, sheet (an image or canvas of the sheet), booms
 * ({ explode0, explode2, empburst, exhaust }: images, any may be missing), speed (px per 10 s),
 * thrust, rotation, shot (index into shots(kind)), zoom (1: one game pixel to one screen pixel) }.
 * Returns { fire(shot?), setSpeed(v), key(name, down), stop() }. With reduced motion it draws one still.
 */
export function startFly(canvas, options) {
  const kind = options.kind, list = shots(kind), zoom = options.zoom ?? 1;
  const keys = new Set();
  const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let shot = null, raf = 0, speed = clampSpeed(options.speed, DEFAULT_SPEED[kind] ?? 2000);
  const g = canvas.getContext("2d");
  const size = () => {
    const r = canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width / zoom)), H = Math.max(1, Math.round(r.height / zoom));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    return [W, H];
  };
  const cell = (img, f, w, h = w) => {
    const cols = Math.max(1, Math.round(img.width / w));
    return [(f % cols) * w, Math.floor(f / cols) * h, w, h];
  };
  const sky = (W, H) => {
    g.imageSmoothingEnabled = false;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { g.fillStyle = i % 6 ? "#2b3850" : "#8193b3"; g.fillRect((i * 97) % W, (i * 53) % H, 1, 1); }
  };
  function fire(i = options.shot ?? 0) {
    const s = list[Math.max(0, Math.min(list.length - 1, i))], now = performance.now();
    const [W, H] = size();
    shot = { ...s, pxs: speed / 10, t0: now, last: now, boomAt: 0, puffs: [], x: 12, dir: 1 };
    if (s.pilot) shot.ship = newShip(W, H, { speed, thrust: options.thrust, rotation: options.rotation });
    if (still) draw(now);
  }
  function draw(now) {
    const [W, H] = size(), s = shot, cy = H >> 1, sheet = options.sheet;
    sky(W, H);
    if (!s || !sheet) return;
    const dt = (now - s.last) / 1000;
    s.last = now;
    if (s.pilot) {
      const fw = sheet.width / 10, fh = sheet.height / 4;
      const { ship, thrusting } = still ? { ship: s.ship, thrusting: 0 } : shipStep(s.ship, keys, dt, W, H);
      s.ship = ship;
      const { h, dx, dy } = heading(ship.rot), ex = options.booms?.exhaust;
      if (ex) {
        s.puffs = puffs(s.puffs, now, 1000 / 12, thrusting !== 0, ship.x - dx * thrusting * fw * 0.45, ship.y - dy * thrusting * fh * 0.45);
        const n = Math.min(19, Math.max(1, Math.round(ex.width / 16)) * Math.max(1, Math.round(ex.height / 16)));
        for (const p of s.puffs) g.drawImage(ex, ...cell(ex, puffFrame(now - p.at, n), 16), Math.round(p.x) - 8, Math.round(p.y) - 8, 16, 16);
      }
      for (const ox of [0, -W, W]) for (const oy of [0, -H, H]) { // and its copies across an edge it is crossing
        const x = Math.round(ship.x + ox - fw / 2), y = Math.round(ship.y + oy - fh / 2);
        if (x > W || y > H || x + fw < 0 || y + fh < 0) continue;
        g.drawImage(sheet, (h % 10) * fw, Math.floor(h / 10) * fh, fw, fh, x, y, fw, fh);
      }
    } else if (s.trail) {
      const t = still ? 0.5 : (now - s.t0) / 1000, x = shotX(t, s.pxs), w = s.w;
      const n = Math.min(s.frames, Math.round(sheet.width / w) * Math.round(sheet.height / w));
      s.puffs = puffs(s.puffs, now, s.every, x < W - 12, x, cy);
      for (const p of s.puffs) g.drawImage(sheet, ...cell(sheet, puffFrame(still ? 150 : now - p.at, n), w), Math.round(p.x) - (w >> 1), cy - (w >> 1), w, w);
      if (x >= W - 12 && !s.puffs.length) fire(list.indexOf(list.find((q) => q.label === s.label)));
    } else if (s.roll) {
      if (!still) [s.x, s.dir] = roll(s.x, s.dir, s.pxs, dt, W, s.w);
      const f = frameAt((now - s.t0) / 1000, s.first, s.n, s.dur);
      g.drawImage(sheet, ...cell(sheet, f, s.w), Math.round(s.x), cy - (s.w >> 1), s.w, s.w);
    } else {
      const wall = W - 40;
      g.fillStyle = "#3a4558";
      for (let y = 0; y < H; y += 16) g.fillRect(wall, y + 1, 16, 14);
      const t = still ? (wall - 60) / s.pxs : (now - s.t0) / 1000, x = shotX(t, s.pxs);
      if (x + s.w < wall) g.drawImage(sheet, ...cell(sheet, frameAt(t, s.first, s.n, s.dur), s.w), Math.round(x), cy - (s.w >> 1), s.w, s.w);
      else {
        s.boomAt ||= now;
        const [bw, bh] = BOOM[s.boom], img = options.booms?.[s.boom];
        if (img) {
          const n = Math.round(img.width / bw) * Math.round(img.height / bh), f = boomFrame((now - s.boomAt) / 1000, s.boom, n);
          if (f >= 0) g.drawImage(img, ...cell(img, f, bw, bh), wall - (bw >> 1), cy - (bh >> 1), bw, bh);
        }
        if ((now - s.boomAt) / 1000 > BOOM[s.boom][2] + 0.9) fire(list.indexOf(list.find((q) => q.label === s.label)));
      }
    }
  }
  const loop = (now) => { draw(now); raf = requestAnimationFrame(loop); };
  fire();
  if (!still) raf = requestAnimationFrame(loop);
  return {
    fire,
    setSpeed(v) {
      speed = clampSpeed(v, DEFAULT_SPEED[kind] ?? 2000);
      if (shot) { shot.pxs = speed / 10; if (shot.ship) shot.ship.pxs = speed / 10; }
    },
    /** A key from FLY_KEYS's values pressed (down) or let go. */
    key(name, down) { if (down) keys.add(name); else keys.delete(name); },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };
}
