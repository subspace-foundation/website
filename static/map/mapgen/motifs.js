// The motif library: composed structures that random maps place round the zone (website#238). A motif
// is data, a list of primitives in its own frame, in cells (1 cell = 3 x 3 tiles):
//   ["disc", x, y, r]                  a round pillar
//   ["seg", x0, y0, x1, y1, w]         a thick straight wall
//   ["arc", cx, cy, r, a0, a1, w]      a thick curved wall from angle a0 to a1 (radians)
//   ["ast", x, y, tile]                one asteroid (216, 218 small; 217 large, 2 x 2)
// `make(rand, straight)` builds one, varied by its own random numbers, so each placement looks a little
// different. Straight (website#246): the angular variant, its walls horizontal, vertical or 45 degrees
// once turned by a multiple of 45 degrees; rasterize draws discs as octagons and arcs round an octagon.
// Every gap inside a motif is at least 3 cells (9 tiles) at scale 0.75, walls at their thickest, so
// ships fly through it (tests/map/mapgen-motifs.test.mjs checks every motif at both ends of its scale).
// `w` weighs how often a mode that allows the kind picks it.

const TAU = Math.PI * 2;

export const MOTIFS = {
  pillars: {
    name: "Pillar arc", w: 3,
    make(r, straight = false) {
      const n = 3 + Math.floor(r() * 2), R = 6 + r() * 1.5, span = (n - 1) * 8.4 / R, out = [];
      for (let i = 0; i < n; i++) {
        const a = -span / 2 + span * i / (n - 1) - Math.PI / 2, rr = 1.6 + r() * 0.3;
        // straight: a row, the pillars as far apart as round the arc
        out.push(straight ? ["disc", (i - (n - 1) / 2) * 8.4, -R * 0.6, rr] : ["disc", Math.cos(a) * R, Math.sin(a) * R + R * 0.4, rr]);
      }
      if (r() < 0.5) out.push(["disc", 0, R * 0.4 + 1, 1.3]);
      return out;
    },
  },
  ring: {
    name: "Broken ring", w: 3,
    make(r) {
      const R = 6.6 + r() * 1.2, gaps = 2 + Math.floor(r() * 2), turn = r() * TAU, ga = 7 / R, out = [];
      for (let i = 0; i < gaps; i++) out.push(["arc", 0, 0, R, turn + i * TAU / gaps + ga / 2, turn + (i + 1) * TAU / gaps - ga / 2, 1.5]);
      if (r() < 0.55) out.push(["disc", 0, 0, 1.2]);
      return out;
    },
  },
  brackets: {
    name: "Bracket pair", w: 3,
    make(r) {
      // the facing tips stay 9 tiles apart even at scale 0.75
      const a = 4.6 + r() * 1.2, b = 3.6 + r() * 1, c = 1.2 + r() * 0.5, w = 1.5, out = [];
      for (const s of [-1, 1]) out.push(["seg", s * a, -b, s * a, b, w], ["seg", s * a, -b, s * (a - c), -b, w], ["seg", s * a, b, s * (a - c), b, w]);
      return out;
    },
  },
  arcs: {
    name: "Broken arcs", w: 2,
    make(r) {
      const out = [], turn = r() * TAU;
      for (const [R, n] of [[3.4, 2], [10.6, 3]]) {
        const piece = TAU / n;
        for (let i = 0; i < n; i++) { const a0 = turn + i * piece + (R > 5 ? piece / 2 : 0) + 3.5 / R; out.push(["arc", 0, 0, R, a0, a0 + piece - 7 / R, 1.4]); }
      }
      return out;
    },
  },
  fort: {
    name: "Small fort", w: 2,
    make(r) {
      const s = 6.6 + r() * 1, gap = 3.3, w = 1.7, out = [];
      for (const [x0, y0, x1, y1] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) {
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, ux = Math.sign(x1 - x0), uy = Math.sign(y1 - y0);
        out.push(["seg", x0, y0, mx - ux * gap, my - uy * gap, w], ["seg", mx + ux * gap, my + uy * gap, x1, y1, w]);
      }
      for (const [x, y] of [[-s, -s], [s, -s], [s, s], [-s, s]]) out.push(["disc", x, y, 2]);
      if (r() < 0.5) out.push(["disc", 0, 0, 1]);
      return out;
    },
  },
  cross: {
    name: "Cross", w: 2,
    make(r) {
      const L = 3 + r() * 1.2, out = [["seg", -L, 0, L, 0, 1.6], ["seg", 0, -L, 0, L, 1.6]];
      for (const [x, y] of [[L, 0], [-L, 0], [0, L], [0, -L]]) out.push(["disc", x, y, 1.2]);
      return out;
    },
  },
  gate: {
    name: "Gate posts", w: 2,
    make(r) {
      const g = 2.6 + r() * 0.6, l = 3 + r() * 1.5, out = [];
      for (const s of [-1, 1]) out.push(["seg", s * (g + 1), -l, s * (g + 1), l, 1.8], ["disc", s * (g + 1), -l, 1.3], ["disc", s * (g + 1), l, 1.3]);
      return out;
    },
  },
  rocks: {
    name: "Asteroid cluster", w: 2, asteroids: true,
    make(r) {
      const out = [["ast", 0, 0, 217]], n = 10 + Math.floor(r() * 14), R = 3.5 + r() * 2;
      for (let i = 0; i < n; i++) { const a = r() * TAU, d = Math.sqrt(r()) * R; out.push(["ast", Math.cos(a) * d, Math.sin(a) * d, r() < 0.2 ? 217 : r() < 0.5 ? 216 : 218]); }
      return out;
    },
  },
  astring: {
    name: "Asteroid ring", w: 1, asteroids: true,
    make(r) {
      const out = [], R = 4.5 + r() * 1.5, n = Math.round(R * 6);
      for (let i = 0; i < n; i++) {
        if (i % Math.round(n / 3) < 2) continue; // three openings
        const a = i / n * TAU + (r() - 0.5) * 0.08;
        out.push(["ast", Math.cos(a) * R, Math.sin(a) * R, r() < 0.3 ? 217 : 216]);
      }
      return out;
    },
  },
};

/** How far a motif reaches from its centre, in cells, at scale 1. */
export function motifRadius(prims) {
  let R = 0;
  for (const p of prims) {
    if (p[0] === "disc") R = Math.max(R, Math.hypot(p[1], p[2]) + p[3]);
    else if (p[0] === "seg") R = Math.max(R, Math.hypot(p[1], p[2]) + p[5] / 2, Math.hypot(p[3], p[4]) + p[5] / 2);
    else if (p[0] === "arc") R = Math.max(R, Math.hypot(p[1], p[2]) + p[3] + p[6] / 2);
    else R = Math.max(R, Math.hypot(p[1], p[2]) + 1);
  }
  return R;
}

/**
 * A motif placed at cell (cx, cy), turned by `th` radians, scaled by `k`, mirrored left to right when
 * `flip`: { cells: [[x, y], ...] of rock, ast: [{ x, y, t }, ...] in tiles (S tiles a cell) }.
 */
export function rasterize(prims, cx, cy, th, k, flip, S = 3, straight = false) {
  const cos = Math.cos(th), sin = Math.sin(th);
  const T = (x, y) => { x *= k; y *= k; let X = x * cos - y * sin; const Y = x * sin + y * cos; if (flip) X = -X; return [cx + X, cy + Y]; };
  const cells = new Map(), ast = [];
  // walls never thinner than this, or a slightly turned line breaks into diagonal steps whose notches
  // read as 3-tile slots
  const blob = (x, y, r) => {
    r = Math.max(r, 0.9);
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++)
      for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++) {
        const dx = Math.abs(xx - x), dy = Math.abs(yy - y);
        if (straight ? dx <= r && dy <= r && dx + dy <= r * Math.SQRT2 : dx * dx + dy * dy <= r * r) cells.set(`${xx},${yy}`, [xx, yy]);
      }
  };
  // straight: an arc's radius at angle a, so it runs round an octagon (sides facing 0, 45, 90... degrees
  // in the motif's frame) instead of a circle
  const rad = (R, a) => (straight ? R / Math.cos(a - Math.round(a / (Math.PI / 4)) * (Math.PI / 4)) : R);
  for (const p of prims) {
    if (p[0] === "disc") { const [x, y] = T(p[1], p[2]); blob(x, y, p[3] * k); }
    else if (p[0] === "seg") {
      const n = Math.ceil(Math.hypot(p[3] - p[1], p[4] - p[2]) * 3) + 1;
      for (let i = 0; i <= n; i++) { const [x, y] = T(p[1] + (p[3] - p[1]) * i / n, p[2] + (p[4] - p[2]) * i / n); blob(x, y, p[5] * k / 2); }
    } else if (p[0] === "arc") {
      let a1 = p[5];
      while (a1 < p[4]) a1 += TAU;
      const n = Math.ceil((a1 - p[4]) * p[3] * 3) + 1;
      for (let i = 0; i <= n; i++) { const a = p[4] + (a1 - p[4]) * i / n, R = rad(p[3], a), [x, y] = T(p[1] + Math.cos(a) * R, p[2] + Math.sin(a) * R); blob(x, y, p[6] * k / 2); }
    } else if (p[0] === "ast") { const [x, y] = T(p[1], p[2]); ast.push({ x: Math.round(x * S + 1), y: Math.round(y * S + 1), t: p[3] }); }
  }
  return { cells: [...cells.values()], ast };
}
