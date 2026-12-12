// Ship Lab: the palettes a picture is kept to, and which pictures may guide which.
//
// A palette is a list of [r, g, b] colours; snap() moves every drawn pixel of a picture to one of them:
//
//   default    the game's own palette: every colour the game's stock art uses (GAME, 544 of them),
//              with the colours of the sheet being replaced
//   reference  the colours of a reference picture the user chose
//   <name>     one of NAMED, a few shaded ramps each
//
// Named schemes recolour the drawing, so a pixel goes to the palette colour of about the same lightness
// first (shading survives a blue ship turned ember); the game's and the reference's colours are broad,
// so there a pixel goes to the nearest colour.
//
// Pure black is see-through in the game, so no palette colour is pure black.
//
// Rewritten from the maintainer's Dare zone generator (dare-zone ships/palettes.py). GAME is a list of
// colours, read once from the game's stock graphics; no art is copied. Pictures are
// { width, height, data } with straight RGBA bytes. Pure (no DOM), for node tests.

// Every colour the game's stock graphics use (black left out), as RRGGBB. It is thin on cyan and bright
// green, as the game's art is.
const GAME_HEX =
  "001200002b00004f00006700008f00009e0001b10101ca0102110204040b071d01082900084a310a170a0a190a0a1a0a" +
  "0a2a0a0a3f0a0a4f0a0a620a0b0b0b0b0b0c0b790b0f050010101c104239121312122212124f1215721515a615162216" +
  "162e16163f16166716170606170e2717172a175a171839101852181929191b1a1c1b4e1b1c130f1c1c141c1c351e1400" +
  "1f00001f0e0e1f162f21003921005221101021183121216321217321312121522122223e23222223231b23232e253f25" +
  "261d36262a24264f26266a26267526271616272749275e27278327278d27281a0129009429294a295a21296b2929a229" +
  "2a2a2a2a2a2c2b1a002b2b232b2b3e2c22132c2c532d362d2e1d1d2f00002f0e0e2f1b1b30010131006331007b312918" +
  "31297b31312931313f31315631316331395231398c322001322510322a2732323232743233220033323133332b33334a" +
  "353e35354a35373765385f383900843931203939393939633939733939b5393a3b394239397339398429398839399439" +
  "3a3a3a3b16163b3b333b3b513d2a0e3da73d3e04013e713e3f2d0e402e2e4040754127004139284141414210c642293a" +
  "42414142423a42424242425642425a42426742426b42427b4242bd4242de429439440a0a44282244362347392e483204" +
  "48402f48485c4848844a004a4a00634a00944a08844a21734a29944a29a54a31424a395a4a42314a4a424a4a6b4a4a7b" +
  "4a52b54aad424b36174b44414b4b4a4b4b4b4b4b774c33334c4c444d2d044e16014e4e664e824e4f02024f1a17506150" +
  "5138495139055151925200525200a552181852297b5249415252105252525252765252845252d65252ff526b29529442" +
  "533a3a53515153a753545487562c3556412557282557579d585050593f3e5950485951405959715a42085a5a185a5a5a" +
  "5a5a945a5c5a5ace4a5b5b5b5d333c5d44445e40005f410a5f41165f5f7b5f855f604e326159596161ad625951625a49" +
  "630000630073631312631f016321006321b563294263394263429c634a4a634a7b635a52635a8c635a94635d5b63639c" +
  "6363a56363ce6363ff64211a644b4b646463653300655c3b6565a1660a08664d22666687684b166a62626b4b036b6352" +
  "6b63636b6b7b6b6ba56b6bb86b73ce6bce636bde5a6d534e6d554c6d6a6a6d946d6e6544725110727290731800733910" +
  "733e177342ad736b5a7373737373ad7373b573843973943173ff63747271755c64756c4b7575bf765e55770202771d03" +
  "771e1977561e7853007a5f307a66557a7a997b00737b18217b42427b42ad7b4a737b560e7b635a7b73737b737b7b7b7b" +
  "7b7bc67b84217b8c737ba5427bb5427bb56b7c636b7c7b7a7c7ccf7d25257d3e3e7e3b01825f20828282835d0e842929" +
  "8442d6844ac6845208845a298463ad846b73847b5a8484848484ce8616158659018703028803038989e18c73738c84ad" +
  "8c8c8c8d1f008d60008f650f8f661f8f7d7d901513904007916e3291919194630894635a946b7394737b948c84949494" +
  "9494d694b542960c06970000986b049c394a9c52de9c63a59c6bc69c84189c8c6b9c94949c9c8c9c9c9c9c9ce79cf77b" +
  "9e52049f711aa02f03a05d0ca12b2aa37104a52129a52900a54231a56b08a58442a59c7ba5a584a5a5a5a5a5e7a5a5ff" +
  "a5b531a5f7a5a6813aa68c52a70000a70e08a74208a87918aa7705ab4a3ead5f09ad63c6ad6bf7ad7310ad8c63ad9c21" +
  "adad94adada5adadadadb5adadc639b57a07b57b10b58484b584efb59442b59ce7b5a573b5ad94b5adadb5b5ffb5ce7b" +
  "b5ceb5b71313b78216b80000b84108b92a03bc5d0ebc7014bc8725bd4208bd6b73bd6f13bdb5b5bdbdd6bdf763bf8509" +
  "c1903ac28816c6c6c6c6c6f7c6e7bdc99626cb8f11cd130ace0808ce2921ce2939ce5a4ace6339ce8c4ace9408ce94ff" +
  "cece31cececececef7cf5b0ed30000d53224d63942d69818d6b573d6e739d88818d89d25d93609d9af44db7516db8438" +
  "de3108de8439dead42e1ac2de5a120e60000e78484e7b521e7c629e7e7ffe7f7dee9110cee6818eebf41ef6373ef6b18" +
  "efab24efad21efb5b5efbd42efc6c6efce84efe7ceefeffff1b32af68f1ef70303f76352f7737bf78c18f7b529f7dead" +
  "f9380af9bb2cfdc632fdd15bfedd84fee8adff3908ff394aff7394ff7b7bff8452ff8c9cffa542ffb584ffb5b5ffbd29" +
  "ffc631ffce63ffceceffd65affd6a5ffde84ffdedeffe721ffe79cffe7bdffefadfff4d6fff7d6fff7deffff39ffffff";

/** The game's own palette: 544 colours. */
export const GAME = Array.from({ length: GAME_HEX.length / 6 }, (_, i) =>
  [0, 2, 4].map((k) => parseInt(GAME_HEX.slice(i * 6 + k, i * 6 + k + 2), 16)));

/** A few hand-picked keys per scheme; each becomes a ramp from dark to light (ramp()). */
export const NAMED_KEYS = {
  ember: [[200, 40, 24], [240, 120, 24], [250, 210, 80], [90, 70, 64]],
  ice: [[40, 110, 200], [120, 200, 240], [220, 240, 255], [110, 120, 150]],
  toxic: [[60, 180, 40], [180, 240, 60], [120, 60, 160], [70, 80, 70]],
  royal: [[110, 50, 170], [230, 180, 60], [60, 80, 180], [200, 200, 220]],
  desert: [[190, 150, 90], [140, 90, 50], [230, 210, 160], [100, 110, 80]],
  steel: [[120, 130, 145], [180, 190, 200], [60, 70, 85], [220, 60, 50]],
  neon: [[255, 40, 200], [40, 230, 255], [250, 250, 90], [60, 40, 90]],
};
export const NAMES = ["default", "reference", ...Object.keys(NAMED_KEYS)];
/** The darkest channel value a palette colour keeps (pure black would be see-through). */
export const MIN_LEVEL = 8;

/** Python's round(): halves go to the even neighbour, so results match the Dare generator's. */
export function roundHalfEven(v) {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r;
}

/** `key` shaded from near-black to near-white in `steps` colours (the key itself about the middle). */
export function ramp(key, steps = 6) {
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1); // 0 dark .. 1 light; the key sits at about 0.55
    let c;
    if (t < 0.55) {
      const k = 0.25 + (0.75 * t) / 0.55;
      c = key.map((v) => v * k);
    } else {
      const k = ((t - 0.55) / 0.45) * 0.7;
      c = key.map((v) => v + (255 - v) * k);
    }
    out.push(c.map((v) => Math.max(MIN_LEVEL, Math.min(255, roundHalfEven(v)))));
  }
  return out;
}

/** Each named scheme's colours: its keys' ramps, in order. */
export const NAMED = Object.fromEntries(Object.entries(NAMED_KEYS).map(([name, keys]) => [name, keys.flatMap((k) => ramp(k))]));

const key3 = (c) => (c[0] << 16) | (c[1] << 8) | c[2];
const byKey = (a, b) => key3(a) - key3(b);

/** Median cut: `colours` (with repeats) split into at most `count` groups; each group's mean. */
function medianCut(colours, count) {
  let boxes = [colours];
  while (boxes.length < count) {
    let best = -1, span = 0, ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = 255, hi = 0;
        for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
        if (hi - lo > span) { span = hi - lo; best = i; ch = c; }
      }
    });
    if (best < 0) break;
    const b = boxes[best].slice().sort((p, q) => p[ch] - q[ch] || byKey(p, q)), mid = b.length >> 1;
    boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => [0, 1, 2].map((c) => b.reduce((s, p) => s + p[c], 0) / b.length));
}

/** The `count` (at most) colours that best stand for the drawn pixels of `pic`: its own colours. */
export function coloursOf(pic, count = 24) {
  const pixels = [];
  for (let i = 0; i < pic.data.length; i += 4) {
    if (pic.data[i + 3] < 128) continue;
    const p = [pic.data[i], pic.data[i + 1], pic.data[i + 2]];
    if (Math.max(...p) > 0) pixels.push(p); // pure black is the background
  }
  if (!pixels.length) return [];
  const used = [...new Map(pixels.map((p) => [key3(p), p])).values()].sort(byKey);
  let colours;
  if (used.length <= count) colours = used;
  else {
    // The picture's own colour nearest each group's mean (not the means themselves).
    const picked = new Map();
    for (const m of medianCut(pixels, count)) {
      let best = used[0], bd = Infinity;
      for (const p of used) {
        const d = (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      picked.set(key3(best), best);
    }
    colours = [...picked.values()].sort(byKey);
  }
  return colours.map((c) => (Math.max(...c) < MIN_LEVEL ? c.map((v) => Math.max(MIN_LEVEL, v)) : c));
}

/** The game's own palette, with the colours of the sheet being replaced when given (a user's own). */
export function gameColours(template = null) {
  if (!template) return GAME.map((c) => c.slice());
  return [...new Map([...GAME, ...coloursOf(template, 64)].map((c) => [key3(c), c])).values()].sort(byKey);
}

/**
 * The colours for palette `name` (null, "" or "none": no palette, the drawing as it came), as
 * { colours, byLight }: byLight is whether snap() keeps lightness first (named schemes).
 * Throws for an unknown palette, or "reference" without a reference picture.
 */
export function resolve(name, { reference = null, template = null } = {}) {
  if (name == null || name === "" || name === "none") return { colours: null, byLight: false };
  if (name === "default") return { colours: gameColours(template), byLight: false };
  if (name === "reference") {
    if (!reference) throw new RangeError("Choose a reference to take its colours.");
    const colours = coloursOf(reference, 24);
    if (!colours.length) throw new RangeError("That reference has no colours to take.");
    return { colours, byLight: false };
  }
  if (NAMED[name]) return { colours: NAMED[name], byLight: true };
  throw new RangeError("Unknown palette.");
}

const luma = (r, g, b) => r * 0.3 + g * 0.59 + b * 0.11;

/**
 * `pic` with every drawn pixel moved to one of `colours`: hard-edged, as the game's art is (a pixel at
 * least faintly drawn is solid, the rest see-through), so no blend leaves the palette.
 */
export function snap(pic, colours, byLight = false) {
  const out = { width: pic.width, height: pic.height, data: new Uint8ClampedArray(pic.data.length) };
  if (!colours?.length) { out.data.set(pic.data); return out; }
  const w = [0.9, 1.77, 0.33]; // the luma weights, times 3
  const pl = colours.map((c) => luma(...c));
  const cache = new Map();
  for (let i = 0; i < pic.data.length; i += 4) {
    const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2];
    if (pic.data[i + 3] < 40 || Math.max(r, g, b) === 0) continue;
    const k = (r << 16) | (g << 8) | b;
    let pick = cache.get(k);
    if (!pick) {
      const l = luma(r, g, b);
      let bd = Infinity;
      colours.forEach((c, j) => {
        let d = (r - c[0]) ** 2 * w[0] + (g - c[1]) ** 2 * w[1] + (b - c[2]) ** 2 * w[2];
        // Lightness first: a recolour keeps the drawing's shading; colour only breaks ties.
        if (byLight) d = d * 0.15 + (l - pl[j]) ** 2 * 4;
        if (d < bd) { bd = d; pick = c; }
      });
      cache.set(k, pick);
    }
    out.data.set([pick[0], pick[1], pick[2], 255], i);
  }
  return out;
}

// ---- which pictures may guide which ----------------------------------------------------------------
// Sprites (ships, weapons, items, map objects) guide one another; effects take effects and sprites;
// the goal and wall tiles take tiles and sprites. Fonts, digits, HUD sheets, palettes and tilesets take
// no reference.
const SPRITES = ["ship", "bullets", "bombs", "mines", "shrapnel", "prizes", "powerb", "flag", "shield", "super",
  "warppnt", "over1", "over2", "over3", "over4", "over5"];
const EFFECTS = ["explode0", "explode1", "explode2", "empburst", "warp", "repel", "rocket", "exhaust"];
const TILES = ["goal", "wall"];

/** The kinds of picture that may be the reference for a new `kind` (empty: none). */
export function guidedBy(kind) {
  if (SPRITES.includes(kind)) return [...SPRITES];
  if (EFFECTS.includes(kind)) return [...EFFECTS, ...SPRITES];
  if (TILES.includes(kind)) return [...TILES, ...SPRITES];
  return [];
}
