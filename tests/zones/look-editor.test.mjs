// Unit tests for the Look editor (static/look-editor.js, website#208): reading and writing look
// values as pack-format's "Look values" says (the S1 vectors), who may set what ([owner] and
// OwnerLookText), show_if, the settings sent, the zone's refusals, and the editor itself: every
// control reachable and named, Save… reviewing, Apply writing, a refusal on its control.
// Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { El, tick } from "./dom.mjs";
import {
  lookOf, readLookValue, lookText, defaultOf, lookWords, ownerLookLimits, lookRows, cardsOf, lookProblem,
  shown, numberRange, sliderRange, gridNote, ownTexts, startValues, lookArgs, resetArgs, outsideNote, reviewLines, lookRefusals, sketchOf, groupsOf, showLookEditor,
  dryRunAnswer, zoneChangeLines, pacer,
} from "../../static/look-editor.js";

const vectors = (name) => JSON.parse(readFileSync(new URL(`../vectors/look/${name}.json`, import.meta.url))).cases;
const settle = async (n = 20) => { for (let i = 0; i < n; i++) await tick(); };

/** An invented capture-the-flag HUD's look, shaped as #207's reader gives it (every field present). */
const S = (o) => ({ group: null, help: null, player: false, per_team: null, show_if: null, ...o });
const LOOK = {
  variants: [
    { set: "style", id: "classic", name: "Classic", description: "Panel at the top", dir: "styles/classic", preview: "/static/shots/variants/example.ctf-hud/style/classic.png", thumb: null },
    { set: "style", id: "neon", name: "Neon", description: "Glowing lines", dir: "styles/neon", preview: null },
    { set: "style", id: "broadcast", name: "Broadcast", description: "TV bar at the bottom", dir: "styles/broadcast", preview: null },
    { set: "banner", id: "classic", name: "Classic", description: null, dir: "banners/classic", preview: null },
    { set: "banner", id: "neon", name: "Neon", description: null, dir: "banners/neon", preview: null },
  ],
  settings: [
    S({ key: "style", type: "variant", name: "Style", group: "Style", from: "style", default: "classic" }),
    S({ key: "team_colors", type: "color", name: "Team colours", group: "Colours", per_team: 2, palette: null, default: ["#F5D04A", "#4AA8F5"], player: true }),
    S({ key: "accent", type: "color", name: "Accent", group: "Colours", help: "Panel edges, the clock", palette: null, default: "#46E0EE" }),
    S({ key: "banner", type: "variant", name: "Banner style", group: "Banners", from: "banner", default: "classic" }),
    S({ key: "capture_text", type: "text", name: "Capture text", group: "Banners", max: 32, tokens: ["team", "player"], default: "{team} CAPTURES!" }),
    S({ key: "banner_secs", type: "int", name: "Banner time", group: "Banners", min: 1, max: 6, step: 1, unit: "s", default: 3 }),
    S({ key: "clock", type: "bool", name: "The clock", group: "Elements", default: true }),
    S({ key: "round", type: "bool", name: "Round number", group: "Elements", default: false }),
    S({ key: "round_words", type: "choice", name: "Round words", group: "Elements", choices: [{ id: "short", name: "R2" }, { id: "long", name: "Round 2" }], default: "short", show_if: { key: "round", equals: true } }),
    S({ key: "panel", type: "anchor", name: "Main panel", group: "Elements", default: { anchor: "tc", dx: 0, dy: 0 } }),
    S({ key: "panel_size", type: "scale", name: "Panel size", group: "Elements", min: 0.5, max: 2, default: 1 }),
    S({ key: "music", type: "volume", name: "Music", group: "Sound", default: 100 }),
  ],
};
const OWNER = { settings: {
  "look.style": { choices: ["classic", "neon"] }, "LOOK.Team_Colors": {}, "look.accent": {}, "look.banner": {},
  "look.capture_text": {}, "look.banner_secs": { min: 2, max: 5 }, "look.clock": {}, "look.round": {}, "look.round_words": {},
  "look.panel": {}, "look.panel_size": { max: 1.5 }, RoundSecs: { max: 900 },
} };
const by = (rows) => Object.fromEntries(rows.map((r) => [r.s.key, r]));

/* ------------------------------------------------------------ values */

test("look values are read as pack-format's read_look_value reads them (the S1 vectors)", () => {
  const cases = vectors("look-values");
  assert.ok(cases.length >= 39);
  for (const c of cases) {
    const { setting, variants, text } = c.input;
    assert.deepEqual(readLookValue(setting, variants, text), c.expect.ok.value, `${c.id}: ${c.description}`);
  }
});

test("each default of every valid look in the S1 vectors writes as text that reads back as itself", () => {
  let n = 0;
  for (const c of vectors("look")) {
    const { settings, variants } = c.expect.ok;
    for (const s of settings) {
      const v = defaultOf(s);
      const text = lookText(s, v);
      assert.deepEqual(readLookValue(s, variants, text), s.type === "anchor" && !s.per_team ? { dx: 0, dy: 0, ...v } : v, `${c.id} ${s.key}: ${text}`);
      n++;
    }
  }
  assert.ok(n > 20, "the vectors have many settings");
});

test("a writer's text form: colours upper-case, an anchor alone at no offset, no trailing zeros, teams joined by ;", () => {
  const s = by(LOOK.settings.map((x) => ({ s: x })));
  assert.equal(lookText(s.team_colors.s, ["#f5d04a", "#4aa8f5"]), "#F5D04A;#4AA8F5");
  assert.equal(lookText(s.panel.s, { anchor: "br", dx: 0, dy: 0 }), "br");
  assert.equal(lookText(s.panel.s, { anchor: "br", dx: -16, dy: 8 }), "br,-16,8");
  assert.equal(lookText(s.panel_size.s, 1.5), "1.5");
  assert.equal(lookText(s.panel_size.s, 1), "1");
  assert.equal(lookText({ type: "number" }, 2.250), "2.25");
  assert.equal(lookText(s.clock.s, false), "0");
  assert.equal(readLookValue(s.team_colors.s, [], "#f5d04a; #4aa8f5"), null, "a space is not the text form");
});

test("values in words", () => {
  const s = Object.fromEntries(LOOK.settings.map((x) => [x.key, x]));
  assert.equal(lookWords(s.style, LOOK.variants, "neon"), "Neon");
  assert.equal(lookWords(s.round_words, LOOK.variants, "long"), "Round 2");
  assert.equal(lookWords(s.panel, LOOK.variants, { anchor: "br", dx: 0, dy: 0 }), "Bottom right");
  assert.equal(lookWords(s.panel, LOOK.variants, { anchor: "tl", dx: 4, dy: -2 }), "Top left, moved 4 across and -2 down");
  assert.equal(lookWords(s.panel_size, LOOK.variants, 1.25), "125%");
  assert.equal(lookWords(s.banner_secs, LOOK.variants, 3), "3 s");
  assert.equal(lookWords(s.team_colors, LOOK.variants, ["#F5D04A", "#4AA8F5"]), "#F5D04A, #4AA8F5");
  assert.equal(lookWords(s.capture_text, LOOK.variants, "{team} WINS"), "“{team} WINS”");
});

/* ------------------------------------------------------------ the look and who may set it */

test("the zone's look of the installed pack comes first, else the catalogue's for that version", () => {
  const entry = { id: "example.ctf-hud", version: "2.0.0", look: LOOK, versions: { "1.0.0": { look: { settings: [LOOK.settings[6]], variants: [] } }, "0.9.0": {} } };
  assert.equal(lookOf(entry, "2.0.0").settings.length, 12);
  assert.equal(lookOf(entry, "1.0.0").settings.length, 1, "an older version's own look");
  assert.equal(lookOf(entry, "0.9.0"), null, "a version without one");
  assert.equal(lookOf(entry, "2.0.0", { settings: [LOOK.settings[7]], variants: [] }).settings[0].key, "round", "the zone's");
  assert.equal(lookOf(null, "1.0.0", null), null);
  assert.equal(lookOf({ version: "1", look: { settings: [], variants: [] } }, "1"), null, "no settings is no look");
});

test("an owner sets what [owner] names as look.<key>, within its limits; the rest is the zone's", () => {
  assert.deepEqual([...ownerLookLimits(OWNER).keys()].sort(),
    ["accent", "banner", "banner_secs", "capture_text", "clock", "panel", "panel_size", "round", "round_words", "style", "team_colors"],
    "look keys matched without regard to case; module settings left out");
  const rows = by(lookRows(LOOK, { owner: OWNER }));
  assert.equal(rows.music.locked, true, "not named: set by the zone");
  assert.match(rows.music.reason, /publisher leaves this to the zone/);
  assert.equal(rows.team_colors.locked, false);
  assert.deepEqual(rows.banner_secs.narrow, { min: 2, max: 5 });
  assert.deepEqual(rows.panel_size.narrow, { max: 1.5 });
  assert.deepEqual(rows.style.narrow, { choices: ["classic", "neon"] });
  assert.deepEqual(cardsOf(rows.style.s, LOOK.variants, rows.style.narrow).map((c) => c.id), ["classic", "neon"]);
  assert.equal(cardsOf(rows.style.s, LOOK.variants).length, 3);
  assert.equal(cardsOf(rows.style.s, LOOK.variants)[0].preview, "/static/shots/variants/example.ctf-hud/style/classic.png");
  assert.equal(rows.capture_text.locked, false, "OwnerLookText on by default");
  const off = by(lookRows(LOOK, { owner: OWNER, ownerLookText: "off" }));
  assert.equal(off.capture_text.locked, true);
  assert.match(off.capture_text.reason, /doesn't let owners change text/);
  assert.equal(off.accent.locked, false, "only text");
  const staff = lookRows(LOOK, { staff: true, ownerLookText: "off" });
  assert.ok(staff.every((r) => !r.locked && !Object.keys(r.narrow).length), "staff set everything, unnarrowed");
  assert.ok(lookRows(LOOK, { owner: null }).every((r) => r.locked), "an owner of a bundle with no [owner] sets nothing");
});

test("each control's value is checked as the zone would, within the owner's limits", () => {
  const rows = by(lookRows(LOOK, { owner: OWNER }));
  const p = (k, v) => lookProblem(rows[k].s, LOOK.variants, v, rows[k].narrow);
  assert.equal(p("accent", "#46e0ee"), "");
  assert.match(p("accent", "46E0EE"), /# and six hex digits/);
  assert.equal(p("team_colors", ["#F5D04A", "#4AA8F5"]), "");
  assert.match(p("team_colors", ["#F5D04A", "blue"]), /^Team 2: A colour/);
  assert.match(p("team_colors", ["#F5D04A"]), /each of the 2 teams/);
  assert.match(lookProblem({ type: "color", palette: ["#FF0000"] }, [], "#00FF00"), /pack's colours/);
  assert.equal(p("capture_text", "{player} takes it"), "");
  assert.match(p("capture_text", "{score} to go"), /braces only in \{team\} and \{player\}/);
  assert.match(p("capture_text", "line\nbreak"), /One line/);
  assert.match(p("capture_text", "é".repeat(17)), /At most 32 bytes; this is 34\./, "bytes, not characters");
  assert.equal(p("banner_secs", 4), "");
  assert.match(p("banner_secs", 6), /The zone lets owners set from 2 to 5 s\./, "within the pack's range, outside the owner's");
  assert.match(p("banner_secs", 9), /from 2 to 5 s/);
  assert.match(p("banner_secs", NaN), /A whole number from 2 to 5 s/);
  assert.match(lookProblem({ type: "int", min: 0, max: 100, step: 10 }, [], 15), /In steps of 10 from 0/);
  assert.equal(p("panel_size", 1.25), "");
  assert.match(p("panel_size", 1.75), /owners set from 0.5 to 1.5/);
  assert.match(p("panel_size", 1.333), /A number/, "at most two places");
  assert.equal(p("style", "neon"), "");
  assert.match(p("style", "broadcast"), /doesn't let owners pick this one/);
  assert.match(p("style", "nope"), /One of the cards/);
  assert.equal(p("panel", { anchor: "br", dx: 10, dy: -10 }), "");
  assert.match(p("panel", { anchor: "br", dx: 300, dy: 0 }), /at most 200/);
  assert.match(p("panel", { anchor: "br", dx: NaN, dy: 0 }), /at most 200/);
  assert.equal(p("clock", false), "");
  assert.equal(lookProblem({ type: "volume" }, [], 101), "A whole number from 0 to 100.");
});

test("show_if hides a setting while the other's value differs", () => {
  const s = LOOK.settings.find((x) => x.key === "round_words");
  assert.equal(shown(s, { round: false }), false);
  assert.equal(shown(s, { round: true }), true);
  assert.equal(shown(LOOK.settings[0], {}), true);
});

test("the arena's own values, where each control starts, and the settings sent", () => {
  const own = ownTexts(LOOK, { "LOOK.Style": "neon", "look.banner_secs": "4", RoundSecs: "300", "look.clock": null });
  assert.deepEqual(own, { style: "neon", banner_secs: "4" }, "look keys only, matched without regard to case");
  const start = startValues(LOOK, own, { accent: "#112233" });
  assert.equal(start.style, "neon");
  assert.equal(start.accent, "#112233", "the fallback (the zone's, for staff)");
  assert.deepEqual(start.team_colors, ["#F5D04A", "#4AA8F5"], "else the default");
  const rows = lookRows(LOOK, { owner: OWNER });
  // changed, unchanged, back to its own, reset, reset of a value it hasn't got, and a locked one
  const args = lookArgs(rows, own, start, {
    team_colors: ["#f5d04a", "#33CC66"], accent: "#112233", style: "neon", banner_secs: null, clock: null, music: 50, panel: { anchor: "br", dx: 0, dy: 0 },
  });
  assert.deepEqual(args, { "look.team_colors": "#F5D04A;#33CC66", "look.banner_secs": null, "look.panel": "br" });
  assert.deepEqual(lookArgs(rows, own, start, {}), {});
  // an owner isn't told the zone's value: an edit of a setting the arena hasn't set is sent, even to
  // the pack's default (it pins it); one of a setting it has is still compared with its own
  assert.deepEqual(lookArgs(rows, own, start, { accent: "#112233", banner_secs: 4 }, { baseKnown: false }), { "look.accent": "#112233" });
  // a setting hidden by show_if is not sent, whatever its edit
  assert.deepEqual(lookArgs(rows, own, start, { round_words: "long" }, { baseKnown: false, values: { round: false } }), {});
  assert.deepEqual(lookArgs(rows, own, start, { round_words: "long" }, { baseKnown: false, values: { round: true } }), { "look.round_words": "long" });
  assert.deepEqual(resetArgs(rows, { ...own, music: "40" }), { "look.style": null, "look.banner_secs": null }, "not the zone's own setting");
  assert.deepEqual(reviewLines(LOOK, own, start, { "look.accent": "#46E0EE" }, "the zone's look", { baseKnown: false }).map((l) => [l.from, l.to]),
    [["the zone's look", "#46E0EE"]], "an owner is not shown a value they aren't told");
  const lines = reviewLines(LOOK, own, start, args);
  assert.deepEqual(lines.map((l) => [l.label, l.from, l.to]), [
    ["Team colours", "#F5D04A, #4AA8F5 (the zone's look)", "#F5D04A, #33CC66"],
    ["Banner time", "4 s", "the zone's look"],
    ["Main panel", "Top centre (the zone's look)", "Bottom right"],
  ]);
});

test("a value the arena has outside the owner's limits now gets a note", () => {
  const rows = by(lookRows(LOOK, { owner: OWNER }));
  assert.match(outsideNote(rows.banner_secs.s, LOOK.variants, { banner_secs: "6" }, rows.banner_secs.narrow), /The arena has 6 s, which the zone no longer lets owners set/);
  assert.match(outsideNote(rows.style.s, LOOK.variants, { style: "broadcast" }, rows.style.narrow), /The arena has Broadcast/);
  assert.equal(outsideNote(rows.banner_secs.s, LOOK.variants, { banner_secs: "4" }, rows.banner_secs.narrow), "");
  assert.equal(outsideNote(rows.banner_secs.s, LOOK.variants, {}, rows.banner_secs.narrow), "");
});

test("the zone's refusals land on their settings; not_owner locks them", () => {
  const r = { ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "bad_settings", detail: { settings: [
    { arena: null, key: "look.Capture_Text", problem: "not_owner" },
    { arena: "nightctf", key: "look.accent", problem: "invalid" },
    { arena: null, key: "look.gone", problem: "unknown" },
    { arena: null, key: "RoundSecs", problem: "invalid" },
  ] } } } };
  const x = lookRefusals(r, { ...LOOK, settings: [...LOOK.settings, S({ key: "gone", type: "bool", name: "Gone", default: false })] });
  assert.deepEqual([...x.locked], ["capture_text"]);
  assert.equal(x.byKey.get("capture_text"), "The zone doesn't let owners change text.");
  assert.equal(x.byKey.get("accent"), "The zone did not take this value in nightctf.");
  assert.match(x.byKey.get("gone"), /no such setting/);
  assert.equal(x.other, 1);
  assert.equal(lookRefusals({ ok: false, data: { error: { zone_code: "wrong_state" } } }, LOOK), null);
});

test("the sketch's values follow the settings shown", () => {
  const v = startValues(LOOK);
  let k = sketchOf(LOOK, v, ["Yellow", "Blue"]);
  assert.deepEqual(k.teams, ["#F5D04A", "#4AA8F5"]);
  assert.equal(k.accent, "#46E0EE");
  assert.equal(k.anchor, "tc");
  assert.equal(k.banner, "YELLOW CAPTURES!");
  assert.deepEqual(k.on, ["The clock"]);
  assert.deepEqual(k.picks.map((p) => p.label), ["Style", "Banner style"], "Round words hidden while Round number is off");
  k = sketchOf(LOOK, { ...v, round: true, capture_text: "{player} scores", accent: "bad" });
  assert.deepEqual(k.picks.map((p) => p.label), ["Style", "Banner style", "Round words"]);
  assert.equal(k.banner, "Vex scores");
  assert.equal(k.accent, "#46E0EE", "a bad colour is never drawn");
});

test("groups in the order they first appear, ungrouped last", () => {
  const rows = lookRows(LOOK, { staff: true });
  assert.deepEqual(groupsOf(rows).map((g) => g.name), ["Style", "Colours", "Banners", "Elements", "Sound"]);
  const mixed = [{ s: S({ key: "a", type: "bool", name: "A" }) }, { s: S({ key: "b", type: "bool", name: "B", group: "HUD" }) }];
  assert.deepEqual(groupsOf(mixed).map((g) => g.name), ["HUD", "Other"]);
  assert.deepEqual(groupsOf([mixed[0]]).map((g) => g.name), ["Look"]);
});

/* ------------------------------------------------------------ the editor */

function kitFor(more = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text, cls = "btn btn-sm") => { const b = el("button", cls, text); b.type = "button"; return b; };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const sent = [];
  const box = el("div");
  const kit = {
    el, button, say, label: "Capture the flag", look: LOOK, rows: lookRows(LOOK, { owner: OWNER }),
    own: { "look.style": "neon" }, unset: "the zone's look", teamNames: ["Yellow", "Blue"],
    save: async (settings) => { sent.push(settings); return { ok: true, data: { ok: { feature: { settings: {} } } } }; },
    refused: () => "The zone said no.",
    ...more,
  };
  const sec = showLookEditor(box, kit);
  return { box, sec, sent, kit, doc };
}
const rowOf = (sec, key) => sec.all().find((e) => e.dataset.key === key);
const nameOf = (sec, node) => {
  const by = node.getAttribute("aria-labelledby");
  if (by) return by.split(" ").map((id) => sec.all().find((e) => e.id === id)?.textContent).join(" ");
  if (node.getAttribute("aria-label")) return node.getAttribute("aria-label");
  if (node.tagName === "BUTTON" && node.textContent) return node.textContent;
  const l = sec.all().find((e) => e.tagName === "LABEL" && (e.getAttribute("for") === node.id || e.children.includes(node)));
  return l ? l.textContent : "";
};

test("every control is a real input or button with a name, grouped under its group's heading", () => {
  const { sec } = kitFor();
  const panels = sec.all().filter((e) => e.getAttribute("role") === "group");
  assert.deepEqual(panels.map((p) => p.children[0].textContent), ["Style", "Colours", "Banners", "Elements", "Sound"]);
  const controls = sec.all().filter((e) => ["INPUT", "BUTTON"].includes(e.tagName));
  for (const c of controls) assert.ok(nameOf(sec, c), `${c.tagName} ${c.type} ${c.id || c.className} has a name`);
  assert.ok(controls.length > 25);
  // the fieldsets and their legends: cards, teams, the anchor
  for (const k of ["style", "team_colors", "banner", "panel"]) {
    const row = rowOf(sec, k);
    assert.equal(row.tagName, "FIELDSET", k);
    assert.equal(row.children[0].tagName, "LEGEND", k);
  }
  const sw = rowOf(sec, "clock").querySelector("button");
  assert.equal(sw.getAttribute("role"), "switch");
  assert.equal(sw.getAttribute("aria-checked"), "true");
  assert.equal(nameOf(sec, sw), "The clock");
  const anchor = rowOf(sec, "panel").all().filter((e) => e.type === "radio");
  assert.deepEqual(anchor.map((a) => a.getAttribute("aria-label")).slice(0, 3), ["Top left", "Top centre", "Top right"]);
  assert.equal(anchor.find((a) => a.checked).value, "tc");
  const music = rowOf(sec, "music");
  assert.match(music.className, /lk-locked/);
  assert.match(music.textContent, /Set by the zone/);
  assert.equal(music.querySelector("input"), null, "a locked setting has no control");
  assert.equal(rowOf(sec, "round_words").hidden, true, "show_if: hidden while Round number is off");
  assert.equal(rowOf(sec, "style").all().find((e) => e.type === "radio" && e.checked).value, "neon", "the arena's own");
  assert.deepEqual(rowOf(sec, "style").all().filter((e) => e.type === "radio").map((e) => e.value), ["classic", "neon"], "the cards [owner] allows");
});

test("an owner changes colours, a banner and text, reviews them, and applies", async () => {
  const { sec, sent } = kitFor();
  const teams = rowOf(sec, "team_colors").all().filter((e) => e.className.includes("lk-hex"));
  await teams[1].type_("#33cc66");
  const neon = rowOf(sec, "banner").all().find((e) => e.type === "radio" && e.value === "neon");
  for (const r of rowOf(sec, "banner").all().filter((e) => e.type === "radio")) r.checked = r === neon;
  await neon.fire("change");
  const text = rowOf(sec, "capture_text").querySelector("input");
  await text.type_("");
  await sec.all().find((e) => e.getAttribute("aria-label") === "Add {player} to Capture text").click();
  assert.equal(text.value, "{player}");
  assert.match(rowOf(sec, "capture_text").textContent, /8\/32/);
  await sec.all().find((e) => e.getAttribute("aria-label") === "Add {team} to Capture text").click();
  assert.equal(text.value, "{player} {team}");
  assert.match(sec.textContent, /3 changes not applied/);
  assert.equal(sec.querySelector(".lk-banner").textContent, "Vex YELLOW");
  await sec.button("Save…").click();
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.equal(review.hidden, false);
  assert.match(review.textContent, /Team colours: the zone's look → #F5D04A, #33CC66/);
  assert.match(review.textContent, /Banner style: the zone's look → Neon/);
  assert.match(review.textContent, /Checked here against the pack's rules/);
  assert.equal(sent.length, 0, "nothing is written by Save…");
  await review.button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.team_colors": "#F5D04A;#33CC66", "look.banner": "neon", "look.capture_text": "{player} {team}" }]);
  assert.match(sec.querySelector(".lk-msg").textContent, /Applied\. Players in the arena see the new look now\./);
  assert.doesNotMatch(sec.textContent, /not applied/);
});

test("a value the owner may not use is marked and blocks Save; show_if follows the switch", async () => {
  const { sec, sent } = kitFor();
  const secs = rowOf(sec, "banner_secs").querySelector("input");
  assert.equal(secs.type, "range");
  assert.equal(secs.getAttribute("min"), "2", "the owner's range");
  assert.equal(secs.getAttribute("max"), "5");
  const hex = rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex"));
  await hex.type_("teal");
  assert.equal(hex.getAttribute("aria-invalid"), "true");
  assert.match(rowOf(sec, "accent").textContent, /six hex digits/);
  await sec.button("Save…").click();
  assert.match(sec.querySelector(".lk-msg").textContent, /Fix the setting marked first\./);
  assert.equal(sent.length, 0);
  await hex.type_("#46e0ee");
  assert.equal(hex.getAttribute("aria-invalid"), "false");
  assert.match(rowOf(sec, "accent").textContent, /Panel edges, the clock/, "its help again");
  await rowOf(sec, "round").querySelector("button").click();
  assert.equal(rowOf(sec, "round_words").hidden, false);
  assert.ok(sec.querySelector(".lk-hud").textContent.includes("Round number"));
});

test("Reset to the zone's look sends null for each value the arena has; Back keeps them", async () => {
  const { sec, sent } = kitFor({ own: { "look.style": "neon", "look.music": "40", "look.clock": "0" } });
  await sec.button("Reset to the zone's look").click();
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.match(review.textContent, /Back to the zone's look/);
  assert.match(review.textContent, /Style: Neon → the zone's look/);
  assert.doesNotMatch(review.textContent, /Music/, "the zone's own setting is not the owner's to reset");
  await review.button("Back").click();
  assert.equal(review.hidden, true);
  await sec.button("Reset to the zone's look").click();
  await settle();
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null, "look.clock": null }]);
  assert.match(sec.querySelector(".lk-msg").textContent, /uses the zone's look again/);
  assert.equal(sec.button("Reset to the zone's look").disabled, true, "nothing of its own left");
  assert.match(rowOf(sec, "music").textContent, /40%/, "the locked value the arena has");
});

// website#446: the per-row "Use the zone's look"
test("a row's Use the zone's look sends null for that one key and re-reads; the other rows are untouched", async () => {
  const { sec, sent } = kitFor({ own: { "look.style": "neon", "look.banner_secs": "4", "look.music": "40" } });
  assert.ok(rowOf(sec, "style").button("Use the zone's look"), "a row the arena has a value of its own");
  assert.equal(rowOf(sec, "style").querySelector(".lk-tag"), null, "not shown as inherited");
  assert.equal(rowOf(sec, "accent").button("Use the zone's look"), null, "a row with no value of its own");
  assert.match(rowOf(sec, "accent").textContent, /From the zone's look/, "the owner is not told the zone's, so it says the zone's look");
  assert.equal(rowOf(sec, "music").button("Use the zone's look"), null, "locked: not the owner's to take away");
  await rowOf(sec, "style").button("Use the zone's look").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }], "that one key, the null the whole-look reset sends, alone");
  const style = rowOf(sec, "style");
  assert.equal(style.button("Use the zone's look"), null, "the arena has no value of its own for it now");
  assert.match(style.textContent, /From the zone's look/);
  assert.equal(style.all().find((e) => e.type === "radio" && e.checked).value, "classic", "the control shows what it falls back to");
  assert.match(sec.querySelector(".lk-msg").textContent, /Applied: Style uses the zone's look again\./);
  assert.doesNotMatch(sec.textContent, /not applied/, "nothing left pending");
  const secs = rowOf(sec, "banner_secs");
  assert.ok(secs.button("Use the zone's look"), "the row that still has its own keeps its button");
  assert.equal(secs.querySelector("input").value, "4", "its value untouched");
  assert.match(rowOf(sec, "music").textContent, /40%/, "the locked row is untouched too");
});

test("a row's Use the zone's look keeps the other rows' edits not applied", async () => {
  const { sec, sent } = kitFor();
  const hex = rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex"));
  await hex.type_("#FF8800");
  assert.match(sec.textContent, /1 change not applied/);
  await rowOf(sec, "style").button("Use the zone's look").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }], "only Style's key is written");
  const style = rowOf(sec, "style");
  assert.equal(style.button("Use the zone's look"), null, "Style shows as inherited");
  assert.match(style.textContent, /From the zone's look/);
  assert.equal(style.all().find((e) => e.type === "radio" && e.checked).value, "classic", "Style falls back to the pack's default");
  const accent = rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex"));
  assert.equal(accent.value, "#FF8800", "the Accent edit survives the re-read, in its control");
  assert.match(sec.textContent, /1 change not applied/, "and is still pending");
  await sec.button("Save…").click();
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.match(review.textContent, /Accent: the zone's look → #FF8800/);
  await review.button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }, { "look.accent": "#FF8800" }]);
});

test("staff: the taken-away row shows the zone's value or the pack's default, and where it comes from", async () => {
  const { sec, sent } = kitFor({
    rows: lookRows(LOOK, { staff: true }), unset: "the zone's value",
    fallback: { "look.accent": "#112233" }, baseKnown: true,
    own: { "look.accent": "#000000", "look.style": "neon" },
  });
  assert.match(rowOf(sec, "banner_secs").textContent, /From the pack's default/, "the zone has no value of its own for it");
  await rowOf(sec, "style").button("Use the zone's look").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }]);
  const style = rowOf(sec, "style");
  assert.match(style.textContent, /From the pack's default/);
  assert.equal(style.all().find((e) => e.type === "radio" && e.checked).value, "classic");
  assert.equal(rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex")).value, "#000000", "the other rows are untouched");
  assert.ok(rowOf(sec, "accent").button("Use the zone's look"), "it still has its own value");
  await rowOf(sec, "accent").button("Use the zone's look").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }, { "look.accent": null }]);
  const accent = rowOf(sec, "accent");
  assert.match(accent.textContent, /From the zone's value/);
  assert.equal(accent.all().find((e) => e.className.includes("lk-hex")).value, "#112233", "the zone's value it falls back to");
  assert.match(sec.querySelector(".lk-msg").textContent, /Applied: Accent uses the zone's value again\./);
});

test("a refusal of a row's removal is shown on the row, as elsewhere", async () => {
  const { sec, sent, doc } = kitFor({
    own: { "look.banner_secs": "4" },
    save: async (settings) => { sent.push(settings); return { ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "bad_settings", detail: { settings: [{ arena: null, key: "look.banner_secs", problem: "invalid" }] } } } }; },
  });
  const b = rowOf(sec, "banner_secs").button("Use the zone's look");
  assert.ok(b, "the arena has its own value");
  await b.click();
  await settle();
  assert.deepEqual(sent, [{ "look.banner_secs": null }]);
  assert.match(sec.querySelector(".lk-msg").textContent, /The zone did not take one setting; it is marked above\./);
  const row = rowOf(sec, "banner_secs");
  assert.match(row.textContent, /The zone did not take this value\./);
  assert.equal(row.button("Use the zone's look").disabled, false, "the row keeps its button, to use again");
  assert.ok(doc.focused && row.all().includes(doc.focused), "focus on the refused setting's control");
});

test("a refusal is shown on its control, and not_owner locks it", async () => {
  const { sec, doc } = kitFor({
    save: async () => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code: "bad_settings", detail: { settings: [
      { arena: null, key: "look.capture_text", problem: "not_owner" }, { arena: null, key: "look.accent", problem: "invalid" }] } } } }),
  });
  await rowOf(sec, "capture_text").querySelector("input").type_("GO {team}");
  await rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex")).type_("#000000");
  await sec.button("Save…").click();
  await settle();
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.match(sec.querySelector(".lk-msg").textContent, /The zone did not take 2 settings; they are marked above\./);
  assert.match(rowOf(sec, "accent").textContent, /The zone did not take this value\./);
  const ct = rowOf(sec, "capture_text");
  assert.match(ct.className, /lk-locked/);
  assert.match(ct.textContent, /Set by the zone/);
  assert.match(ct.textContent, /doesn't let owners change text/);
  assert.equal(ct.querySelector("input"), null);
  assert.ok(rowOf(sec, "accent").all().includes(doc.focused), "focus on the first refused setting that still has a control");
  // the locked setting's edit is gone: it is neither counted nor sent again
  assert.match(sec.textContent, /1 change not applied/);
  await sec.button("Save…").click();
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.doesNotMatch(review.textContent, /Capture text/);
  assert.match(review.textContent, /Accent: the zone's look → #000000/);
});

test("an owner can pin the pack's default; Reset then Back keeps what was pending", async () => {
  const { sec, sent, doc } = kitFor();
  const hex = rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex"));
  await hex.type_("#46E0EE");
  assert.match(sec.textContent, /1 change not applied/, "the zone may use another: the default is a change");
  const classic = rowOf(sec, "style").all().find((e) => e.type === "radio" && e.value === "classic");
  for (const r of rowOf(sec, "style").all().filter((e) => e.type === "radio")) r.checked = r === classic;
  await classic.fire("change");
  await sec.button("Reset to the zone's look").click();
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.match(review.textContent, /Style: Neon → the zone's look/);
  assert.doesNotMatch(review.textContent, /Accent/, "Reset takes away only the arena's own values");
  assert.match(review.textContent, /Changes you haven't applied are dropped too\./);
  await review.button("Back").click();
  assert.match(sec.textContent, /2 changes not applied/, "Back keeps them");
  await sec.button("Save…").click();
  await settle();
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": "classic", "look.accent": "#46E0EE" }]);
  assert.equal(doc.focused && doc.focused.id, sec.querySelector("h5").id, "focus back on the editor's heading");
});

test("a setting hidden by show_if is not checked or sent; a value outside the owner's limits is noted", async () => {
  const { sec, sent } = kitFor({ own: { "look.banner_secs": "6" } });
  assert.match(rowOf(sec, "banner_secs").textContent, /The arena has 6 s, which the zone no longer lets owners set/);
  const box = rowOf(sec, "banner_secs").querySelector("input");
  assert.equal(box.type, "text", "a box, not a slider that can't show 6");
  assert.equal(box.value, "6");
  await box.type_("5");
  assert.doesNotMatch(rowOf(sec, "banner_secs").textContent, /no longer lets owners set/, "the note goes once another is picked");
  await box.type_("6");
  assert.match(rowOf(sec, "banner_secs").textContent, /The zone lets owners set from 2 to 5 s\./);
  await box.type_("6");
  sent.length = 0;
  await rowOf(sec, "round").querySelector("button").click();
  const long = rowOf(sec, "round_words").all().find((e) => e.type === "radio" && e.value === "long");
  for (const r of rowOf(sec, "round_words").all().filter((e) => e.type === "radio")) r.checked = r === long;
  await long.fire("change");
  await rowOf(sec, "round").querySelector("button").click();
  assert.equal(rowOf(sec, "round_words").hidden, true);
  await sec.button("Save…").click();
  await settle();
  assert.equal(sec.querySelector(".lk-msg").textContent, "Fix the setting marked first.", "the out-of-range 6 blocks Save");
  assert.deepEqual(sent, []);
  await box.type_("5");
  await sec.button("Save…").click();
  await settle();
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.banner_secs": "5", "look.round": "0" }], "the switch, pinned off for the arena; not the hidden words");
});

test("a refusal about no look setting leaves the focus on the editor's heading", async () => {
  const { sec, doc } = kitFor({ save: async () => ({ ok: false, data: { error: { zone_code: "wrong_state" } } }) });
  await rowOf(sec, "round").querySelector("button").click();
  await sec.button("Save…").click();
  await settle();
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.equal(sec.querySelector(".lk-msg").textContent, "The zone said no.");
  assert.equal(doc.focused, sec.querySelector("h5"));
});

test("staff: the zone's dry run first, its refusal on the control, then Apply", async () => {
  const checks = [];
  let refuse = true;
  const { sec, sent } = kitFor({
    rows: lookRows(LOOK, { staff: true }), unset: "the zone's value", fallback: { "look.accent": "#112233" }, baseKnown: true,
    check: async (settings) => {
      checks.push(settings);
      return refuse
        ? { ok: false, data: { error: { zone_code: "bad_settings", detail: { settings: [{ arena: "nightctf", key: "look.music", problem: "invalid" }] } } } }
        : { ok: true, data: { ok: { changes: [] } } };
    },
  });
  assert.equal(rowOf(sec, "music").querySelector("input").type, "range", "nothing locked for staff");
  assert.equal(rowOf(sec, "accent").all().find((e) => e.className.includes("lk-hex")).value, "#112233", "an arena starts from the zone's value");
  await rowOf(sec, "music").querySelector("input").type_("40");
  await sec.button("Save…").click();
  await settle();
  assert.deepEqual(checks, [{ "look.music": "40" }]);
  assert.match(rowOf(sec, "music").textContent, /did not take this value in nightctf/);
  assert.equal(sec.querySelector(".lk-review").hidden, true);
  refuse = false;
  await rowOf(sec, "music").querySelector("input").type_("50");
  await sec.button("Save…").click();
  await settle();
  assert.match(sec.querySelector(".lk-review").textContent, /The zone checked these and would take them/);
  await sec.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(sent, [{ "look.music": "50" }]);
});

test("an owner's dry run as the editor's check: refused as bad_settings, an old zone's bad_request as its own checks (website#508)", () => {
  assert.equal(dryRunAnswer(null), null);
  const ok = dryRunAnswer({ ok: true, data: { ok: { dry_run: true, changes: [{ key: "look.banner", old: null, new: "neon" }], refused: [] } } });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.changes, [{ key: "look.banner", old: null, new: "neon" }]);
  const problem = { arena: "duel-pit", key: "look.music", problem: "invalid" };
  const no = dryRunAnswer({ ok: true, data: { ok: { dry_run: true, changes: [], refused: [problem, "junk"] } } });
  assert.equal(no.ok, false);
  assert.deepEqual(no.data.error.detail.settings, [problem]);
  assert.equal(no.data.error.zone_code, "bad_settings");
  assert.equal(no.error.code, "zone_error");
  assert.deepEqual([...lookRefusals(no, LOOK).byKey.keys()], ["music"], "it lands on its control as the write's refusal would");
  assert.deepEqual(dryRunAnswer({ ok: false, data: { error: { code: "zone_error", zone_code: "bad_request" } } }), { own: true });
  const busy = { ok: false, data: { error: { code: "zone_error", zone_code: "busy" } } };
  assert.equal(dryRunAnswer(busy), busy, "any other refusal is the zone's");
});

test("a dry run's changes in words, only look settings", () => {
  const lines = zoneChangeLines(LOOK, [
    { key: "look.banner", old: null, new: "neon" },
    { key: "Look.Accent", old: "#112233", new: null },
    { key: "RoundSecs", old: "300", new: "200" },
  ]);
  assert.deepEqual(lines.map((l) => [l.key, l.from, l.to]), [["banner", "the zone's look", "Neon"], ["accent", "#112233", "the zone's look"]]);
});

test("dry runs are spaced out: each waits until the gap since the last has passed", async () => {
  let t = 1000;
  const waits = [];
  const pace = pacer(2000, () => t, async (ms) => { waits.push(ms); t += ms; });
  await pace();
  t += 500;
  await pace();
  t += 2500;
  await pace();
  assert.deepEqual(waits, [1500]);
});

test("overlapping calls take their slots in turn rather than all waking at once", async () => {
  const t = 1000;
  const waits = [];
  const pace = pacer(2000, () => t, async (ms) => { waits.push(ms); });
  await Promise.all([pace(), pace(), pace()]);
  assert.deepEqual(waits, [2000, 4000], "the second waits one gap, the third two");
});

test("website#526: a check overtaken while it waits takes no slot, so the next isn't kept waiting", async () => {
  let t = 1000, live = true;
  const waits = [];
  // an edit while it sleeps overtakes the check waiting
  const pace = pacer(2000, () => t, async (ms) => { waits.push(ms); t += ms; live = false; });
  assert.equal(await pace(), true, "sent at once");
  assert.equal(await pace(() => live), false, "overtaken while it waited: not sent");
  assert.deepEqual(waits, [2000]);
  assert.equal(await pace(), true);
  assert.deepEqual(waits, [2000], "the next check goes at once: the gap since the last one sent has passed");
  // overtaken before its turn (queued behind another): no wait at all, no slot
  t += 5000;
  waits.length = 0;
  const first = pace();
  const gone = pace(() => false);
  const next = pace();
  assert.equal(await gone, false);
  assert.deepEqual(waits, [], "it never waited: it was out of date before its turn");
  assert.deepEqual(await Promise.all([first, next]), [true, true]);
  assert.deepEqual(waits, [2000], "one gap, for the check after the first; none for the one never sent");
});

test("website#526: a sleep that oversleeps: the gap runs from when the check is sent", async () => {
  let t = 1000;
  const waits = [];
  const pace = pacer(2000, () => t, async (ms) => { waits.push(ms); t += ms + 700; });
  await pace();
  await pace(); // asked to sleep 2000, woke 700 late: sent at 3700
  await pace();
  assert.deepEqual(waits, [2000, 2000], "the third waits a full gap after the second was sent");
});

/** A check the test answers when it chooses: { kit's check, calls [{settings, current}], answer(r) }. */
function heldCheck() {
  const calls = [];
  const check = (settings, current) => new Promise((done) => { calls.push({ settings, current, done }); });
  return { check, calls, answer: (r, i = calls.length - 1) => calls[i].done(r) };
}
const clean = { ok: true, changes: [] };
const refusedMusic = { ok: false, data: { error: { zone_code: "bad_settings", detail: { settings: [{ arena: "nightctf", key: "look.capture_text", problem: "invalid" }] } } }, error: { code: "zone_error" } };

test("an edit while the zone checks drops its answer: the review stays shut and says to Save… again (website#508)", async () => {
  const held = heldCheck();
  const { sec } = kitFor({ check: held.check });
  const text = rowOf(sec, "capture_text").querySelector("input");
  await text.type_("{team} SCORES");
  void sec.button("Save…").click();
  await settle();
  assert.equal(held.calls.length, 1);
  assert.equal(held.calls[0].current(), true);
  await text.type_("{team} WINS");
  assert.equal(held.calls[0].current(), false, "the check is out of date once the look changes");
  held.answer(clean);
  await settle();
  const review = sec.querySelector(".lk-review");
  assert.equal(review.hidden, true, "no review of the old values");
  assert.equal(review.button("Apply"), null);
  assert.match(sec.querySelector(".lk-msg").textContent, /The look changed while the zone was checking it\. Save… again/);
  assert.equal(sec.button("Save…").disabled, false);
  // a refusal that arrives late marks nothing either
  void sec.button("Save…").click();
  await settle();
  await text.type_("{team} TAKES IT");
  held.answer(refusedMusic);
  await settle();
  assert.doesNotMatch(rowOf(sec, "capture_text").textContent, /did not take/, "the just-edited control isn't marked");
  assert.equal(sec.querySelector(".lk-review").hidden, true);
});

test("website#526: a row's \"Use the zone's look\" is off while a check is pending, so the late answer can't overwrite its message", async () => {
  const held = heldCheck();
  const { sec, sent } = kitFor({ check: held.check });
  await rowOf(sec, "capture_text").querySelector("input").type_("{team} SCORES");
  void sec.button("Save…").click();
  await settle();
  const use = rowOf(sec, "style").button("Use the zone's look");
  assert.equal(use.disabled, true, "waits for the check");
  await use.click();
  await settle();
  assert.deepEqual(sent, [], "a disabled row button writes nothing");
  held.answer(clean);
  await settle();
  assert.equal(rowOf(sec, "style").button("Use the zone's look").disabled, false, "back on once the zone answers");
  await rowOf(sec, "style").button("Use the zone's look").click();
  await settle();
  assert.deepEqual(sent, [{ "look.style": null }]);
  assert.match(sec.querySelector(".lk-msg").textContent, /^Applied: /);
});

test("website#526: rows drawn again while a check is pending have \"Use the zone's look\" off until it answers", async () => {
  const held = heldCheck();
  let write;
  const save = (settings) => new Promise((done) => { write = () => done({ ok: true, data: { ok: { feature: { settings: { "look.accent": "#112233" } } } } }); });
  const { sec } = kitFor({ check: held.check, save, own: { "look.style": "neon", "look.accent": "#112233" } });
  void rowOf(sec, "style").button("Use the zone's look").click(); // its write is still on its way…
  await rowOf(sec, "capture_text").querySelector("input").type_("{team} SCORES");
  void sec.button("Save…").click(); // …when a check starts
  await settle();
  write(); // the write answers: the rows are drawn again, the check still pending
  await settle();
  const use = rowOf(sec, "accent").button("Use the zone's look");
  assert.ok(use, "drawn again from the write's answer");
  assert.equal(use.disabled, true, "drawn off while the check is pending");
  assert.match(sec.querySelector(".lk-msg").textContent, /^Applied: /, "the write's answer");
  held.answer(clean);
  await settle();
  assert.equal(rowOf(sec, "accent").button("Use the zone's look").disabled, false);
  assert.match(sec.querySelector(".lk-msg").textContent, /^Applied: /, "the check's late answer doesn't replace it");
});

test("website#526: a row write with no answer while a check began leaves its button off until the check answers", async () => {
  const held = heldCheck();
  let write;
  const save = () => new Promise((done) => { write = () => done(null); });
  const { sec } = kitFor({ check: held.check, save });
  void rowOf(sec, "style").button("Use the zone's look").click();
  await rowOf(sec, "capture_text").querySelector("input").type_("{team} SCORES");
  void sec.button("Save…").click();
  await settle();
  write(); // no answer from the zone: the row isn't drawn again
  await settle();
  assert.equal(rowOf(sec, "style").button("Use the zone's look").disabled, true, "still off: the check is pending");
  held.answer(clean);
  await settle();
  assert.equal(rowOf(sec, "style").button("Use the zone's look").disabled, false);
});

test("Reset is off while Save's check is pending, so their answers can't mix; Reset's own review follows (website#508)", async () => {
  const held = heldCheck();
  const { sec, sent } = kitFor({ check: held.check });
  await rowOf(sec, "capture_text").querySelector("input").type_("{team} SCORES");
  void sec.button("Save…").click();
  await settle();
  const reset = sec.button("Reset to the zone's look");
  assert.equal(reset.disabled, true, "Reset waits for the check");
  assert.equal(sec.button("Save…").disabled, true);
  void reset.click();
  await settle();
  assert.equal(held.calls.length, 1, "a disabled Reset asks nothing");
  held.answer(clean);
  await settle();
  assert.equal(reset.disabled, false);
  let review = sec.querySelector(".lk-review");
  assert.match(review.textContent, /What would change/);
  void reset.click();
  await settle();
  assert.equal(held.calls.length, 2);
  assert.ok("look.style" in held.calls[1].settings, "Reset's own args");
  assert.equal(held.calls[0].current(), false, "Save's review is overtaken");
  held.answer(clean);
  await settle();
  review = sec.querySelector(".lk-review");
  assert.match(review.textContent, /Back to the zone's look/);
  assert.doesNotMatch(review.textContent, /What would change/);
  assert.equal(review.all().filter((e) => e.tagName === "UL").length, 1, "one list");
  await review.button("Apply").click();
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]["look.style"], null, "Apply writes Reset's args");
});

test("text from the pack is only ever set as text", () => {
  const evil = { variants: [{ set: "s", id: "x", name: "<img src=x onerror=alert(1)>", dir: "d", preview: null }],
    settings: [S({ key: "s", type: "variant", name: "<b>Style</b>", from: "s", default: "x", help: "<script>" }), S({ key: "t", type: "text", name: "T", max: 32, tokens: [], default: "<i>hi</i>" })] };
  const { sec } = kitFor({ look: evil, rows: lookRows(evil, { staff: true }), own: {} });
  assert.ok(sec.all().some((e) => e._text === "<b>Style</b>"));
  assert.ok(sec.all().every((e) => !["B", "I", "SCRIPT", "IMG"].includes(e.tagName)), "no element made from the pack's text");
  assert.equal(sec.querySelector(".lk-banner").textContent, "<i>hi</i>");
});

test("the editor asks nothing itself, sets no markup, and its copy is plain", () => {
  const js = readFileSync(new URL("../../static/look-editor.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /[`"]\/api\//, "its callers hand it check and save");
  assert.doesNotMatch(js, /\bask\(/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|setAttribute\("style"/);
  for (const s of [...js.matchAll(/"([A-Z][^"]{12,})"/g), ...js.matchAll(/`([A-Z][^`]{12,})`/g)].map((m) => m[1])) assert.ok(!s.includes("!"), s);
  const css = readFileSync(new URL("../../static/owner-settings.css", import.meta.url), "utf8");
  assert.match(css, /@import url\("\/static\/look-editor\.css"\);/, "every page with the owner editors loads it");
  assert.ok(css.indexOf("@import") < css.indexOf("{"), "before any rule, as @import must be");
});

// website#431: an int's steps count from its own min, wherever [owner] puts the ends
const STEPPED = { min: 0, max: 20, step: 2 };
const stepped = (more = {}) => ({ key: "gap", type: "int", name: "Gap", group: "Layout", ...STEPPED, default: 4, ...more });

test("an int slider runs on the setting's own step grid within the owner's range", () => {
  const s = stepped();
  assert.deepEqual(sliderRange(s, { min: 3, max: 9 }), { lo: 4, hi: 8, step: 2 }, "not 3, 5, 7: off the grid");
  assert.deepEqual(sliderRange(s, { min: 4, max: 10 }), { lo: 4, hi: 10, step: 2 });
  assert.deepEqual(sliderRange(s), { lo: 0, hi: 20, step: 2 });
  assert.deepEqual(sliderRange(stepped({ min: 1, max: 21 }), { min: 2, max: 8 }), { lo: 3, hi: 7, step: 2 }, "from the setting's own min, 1");
  assert.equal(sliderRange(s, { min: 3, max: 3 }), null, "no value on the grid: a box");
  // a negative min of its own, and [owner] ends that aren't whole numbers
  assert.deepEqual(sliderRange(stepped({ min: -5, max: 10, step: 3 }), { min: -4, max: 4 }), { lo: -2, hi: 4, step: 3 });
  assert.deepEqual(sliderRange(stepped({ min: 0, max: 20, step: 1 }), { min: 2.5, max: 8.5 }), { lo: 3, hi: 8, step: 1 });
  // an [owner] end beyond what an int can be: the slider stays within the type
  assert.deepEqual(sliderRange({ key: "k", type: "int", max: 10 }, { min: -2147483653, max: -2147483640 }), { lo: -2147483648, hi: -2147483640, step: 1 });
  // with no min of its own an int counts from the smallest it can be
  // (−2147483648 + 3n: …, −2, 1, 4, …)
  assert.deepEqual(sliderRange({ key: "k", type: "int", step: 3, max: 10 }, { min: 0 }), { lo: 1, hi: 10, step: 3 });
  assert.equal(readLookValue({ key: "k", type: "int", step: 3, max: 10 }, {}, "1"), 1, "the reader agrees");
  // every value each slider can reach is one the editor (and so the zone) takes
  for (const [st, nw] of [
    [s, { min: 3, max: 9 }], [stepped({ min: 1, max: 21 }), { min: 2, max: 8 }], [{ key: "k", type: "int", step: 3, max: 10 }, { min: 0 }],
    [stepped({ min: -5, max: 10, step: 3 }), { min: -4, max: 4 }], [stepped({ step: 1 }), { min: 2.5, max: 8.5 }],
    [{ key: "k", type: "int", max: 10 }, { min: -2147483653, max: -2147483640 }],
  ]) {
    const r = sliderRange(st, nw);
    for (let v = r.lo; v <= r.hi; v += r.step) {
      assert.equal(lookProblem(st, {}, v, nw), "", `${JSON.stringify(nw)}: ${v}`);
      assert.equal(readLookValue(st, {}, String(v)), v);
    }
  }
  // number and scale steps are only a hint for the control: their ends stay where [owner] puts them
  assert.deepEqual(sliderRange({ key: "n", type: "number", min: 0, max: 10, step: 2 }, { min: 3 }), { lo: 3, hi: 10, step: 2 });
});

test("[owner] doesn't narrow a volume: it is always 0 to 100", () => {
  const v = { key: "music", type: "volume", name: "Music", default: 100 };
  // from an [owner] table through to the control
  const look = { settings: [v], variants: {} };
  const owner = { settings: { "look.music": { min: 10, max: 50 } } };
  assert.deepEqual(lookRows(look, { owner })[0].narrow, {});
  const { sec } = kitFor({ look, rows: lookRows(look, { owner }), own: {} });
  const rg = rowOf(sec, "music").querySelector("input");
  assert.deepEqual([rg.type, rg.min, rg.max], ["range", "0", "100"]);
  assert.deepEqual(numberRange(v, { min: 10, max: 50 }), { lo: 0, hi: 100 });
  assert.deepEqual(sliderRange(v, { min: 10, max: 50 }), { lo: 0, hi: 100, step: 1 });
  assert.equal(lookProblem(v, {}, 90, { min: 10, max: 50 }), "");
  assert.match(lookProblem(v, {}, 101, { min: 10, max: 50 }), /from 0 to 100/);
});

test("the editor draws an off-grid owner range as a slider on the grid, or a box when it holds none", async () => {
  const look = { settings: [stepped(), stepped({ key: "tight", name: "Tight" })], variants: {} };
  const owner = { settings: { "look.gap": { min: 3, max: 9 }, "look.tight": { min: 3, max: 3 } } };
  const { sec } = kitFor({ look, rows: lookRows(look, { owner }), own: { "look.gap": "6" } });
  const rg = rowOf(sec, "gap").querySelector("input");
  assert.equal(rg.type, "range");
  assert.deepEqual([rg.min, rg.max, rg.step, rg.value], ["4", "8", "2", "6"]);
  const box = rowOf(sec, "tight").querySelector("input");
  assert.equal(box.type, "text", "3 is off the grid and the only value the owner may set: nothing to slide");
  const why = /The zone lets owners set from 3 to 3, and this setting goes in steps of 2 from 0: there is no value you can set\./;
  assert.match(rowOf(sec, "tight").textContent, why, "said before anything is typed");
  await box.type_("4");
  assert.match(rowOf(sec, "tight").textContent, /The zone lets owners set from 3 to 3, in steps of 2 from 0\./, "a problem names the range and the steps");
  await box.type_("3");
  assert.match(rowOf(sec, "tight").textContent, /In steps of 2 from 0\./);
  assert.equal(gridNote(stepped(), { min: 3, max: 9 }), "", "a range with values on the grid needs no note");
  assert.equal(gridNote(stepped(), {}), "");
});

test("a scale or number value off the slider's steps gets a box, so the control shows it as it is", () => {
  const look = { settings: [{ key: "size", type: "scale", name: "Size", default: 1 }, { key: "w", type: "number", name: "W", min: 0, max: 10, step: 0.5, default: 1 }], variants: {} };
  const { sec } = kitFor({ look, rows: lookRows(look, { staff: true }), own: { "look.size": "0.73", "look.w": "1.25" } });
  assert.equal(rowOf(sec, "size").querySelector("input").type, "text");
  assert.equal(rowOf(sec, "w").querySelector("input").type, "text");
  const on = kitFor({ look, rows: lookRows(look, { staff: true }), own: { "look.size": "0.75", "look.w": "1.5" } }).sec;
  assert.equal(rowOf(on, "size").querySelector("input").type, "range");
  assert.equal(rowOf(on, "w").querySelector("input").type, "range");
});
