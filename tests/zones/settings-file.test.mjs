// A settings file dropped on the arena's All settings editor (website#338): the Dare zone's
// SettingsFile, ported to the browser, and how its lines are sorted against the zone's owner settings.
// node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, sortOut, batches, sizeProblem, importWords, MAX_BYTES, MAX_ENTRIES, MAX_LINE, SHIPS } from "../../static/settings-file.js";
import { valueProblem } from "../../static/owner-settings.js";

const map = (text) => Object.fromEntries(parse(text).entries.map((e) => [`${e.section}:${e.key}`, e.value]));

// ---- Dare's cases (SettingsFileTests.cs)

test("reads sections and Key=Value lines, comments left out", () => {
  assert.deepEqual(map("; a comment\n/ another\n[Warbird]\nBulletSpeed = 2600\nInitialEnergy=1100\n\n[Flag]\n  CarryFlags =  2\n"),
    { "Warbird:BulletSpeed": "2600", "Warbird:InitialEnergy": "1100", "Flag:CarryFlags": "2" });
});

test("reads Section:Key lines in both forms", () => {
  const m = map("Warbird:BulletSpeed=1\nFlag:CarryFlags:3\nMisc:GreetMessage = Hi there: welcome");
  assert.equal(m["Warbird:BulletSpeed"], "1");
  assert.equal(m["Flag:CarryFlags"], "3");
  assert.equal(m["Misc:GreetMessage"], "Hi there: welcome");
});

test("[All] expands to every ship", () => {
  const m = map("[All]\nMaxBombs=3");
  assert.equal(Object.keys(m).length, 8);
  for (const s of SHIPS) assert.equal(m[`${s}:MaxBombs`], "3");
});

test("a key given twice keeps its first spelling and place, and its last value and line", () => {
  const { entries } = parse("[A]\nX=1\nY=2\n[a]\nx=3");
  assert.deepEqual(entries.map((e) => `${e.section}:${e.key}`), ["A:X", "A:Y"]);
  assert.equal(entries[0].value, "3");
  assert.equal(entries[0].line, 5);
});

test("lists what it could not read, with the reason", () => {
  const { entries, skipped } = parse("#include conf/svs/svs.conf\nOrphan=1\n[Bad Section]\nX=1\n[Ok]\nno value here\nBad Key=2\n#define X 1\n# plain comment");
  assert.deepEqual(entries, []);
  assert.deepEqual(skipped.map((s) => s.line), [1, 2, 3, 4, 6, 7, 8]);
  assert.match(skipped[0].why, /#include/);
  assert.match(skipped[1].why, /\[Section\]/);
  assert.match(skipped[2].why, /not a section name/);
  assert.match(skipped[4].why, /no value/);
  assert.match(skipped[5].why, /not a setting name/);
});

test("handles a byte-order mark and Windows line ends", () => {
  assert.equal(map("﻿[Warbird]\r\nBulletSpeed=5\r\n")["Warbird:BulletSpeed"], "5");
});

test("reads at most MAX_ENTRIES settings, and says which it left", () => {
  const text = "[S]\n" + Array.from({ length: MAX_ENTRIES + 3 }, (_, i) => `K${i}=1`).join("\n");
  const { entries, skipped } = parse(text);
  assert.equal(entries.length, MAX_ENTRIES);
  assert.equal(skipped.length, 3);
  assert.match(skipped[0].why, /more than 5000 settings/);
});

// ---- the site's own limits and malformed lines

test("a line longer than MAX_LINE is skipped, not read", () => {
  const { entries, skipped } = parse(`[S]\nA=${"x".repeat(MAX_LINE)}\nB=2`);
  assert.deepEqual(entries.map((e) => e.key), ["B"]);
  assert.equal(skipped[0].line, 2);
  assert.match(skipped[0].why, /longer than 4096 characters/);
  assert.ok(skipped[0].text.length <= 80, "the skipped line is clipped for showing");
});

test("malformed lines: empty or odd sections, names with spaces or symbols, a colon with nothing after", () => {
  const { entries, skipped } = parse("[]\nA=1\n[S\nB=2\n[Ok]\n=3\nC D=4\nSec:=5\n:K=6\nSec:Key\nE-f=7\nG=\n[Ok2] trailing\nH=8");
  assert.deepEqual(entries.map((e) => [`${e.section}:${e.key}`, e.value]), [["Ok:E-f", "7"], ["Ok:G", ""], ["Ok2:H", "8"]],
    "a hyphen is allowed, as zone-link allows; an empty value is kept (the arena's default)");
  assert.deepEqual(skipped.map((s) => [s.line, s.why]), [
    [1, "not a section name"], [2, "no [Section] above it"], [3, "not a section name"], [4, "no [Section] above it"],
    [6, "not a setting name"], [7, "not a setting name"], [8, "not a Section:Key name"], [9, "not a setting name"],
    [10, "no value (use Key=Value)"]]);
});

test("a name over 64 characters is not a setting name", () => {
  const { entries, skipped } = parse(`[S]\n${"k".repeat(65)}=1\n${"k".repeat(64)}=2`);
  assert.equal(entries.length, 1);
  assert.equal(skipped[0].why, "not a setting name");
});

test("a file over MAX_BYTES is refused before it is read", () => {
  assert.equal(sizeProblem(MAX_BYTES), "");
  assert.match(sizeProblem(MAX_BYTES + 1), /^That file is 257 KB; a settings file must be 256 KB or smaller\.$/);
});

// ---- sorting against the zone's owner settings

const OWNER = () => [
  { section: "Warbird", key: "BulletSpeed", type: { type: "int", min: 1000, max: 5000 }, value: "2000" },
  { section: "Flag", key: "FlagDropOnDeath", type: { type: "bool" }, value: null },
  { section: "Misc", key: "GreetMessage", type: { type: "text", max: 20 }, value: "Hi." },
];

test("only the zone's owner settings are changes; locked ones, packs and bad values are skipped with the reason", () => {
  const { entries } = parse("[warbird]\nbulletspeed=3000\n[Flag]\nFlagDropOnDeath=yes\n[Javelin]\nBulletSpeed=3000\n[Packs]\nRequired=x\n[Misc]\nGreetMessage=Hi.\n");
  const out = sortOut(entries, OWNER(), { problem: valueProblem });
  assert.deepEqual(out.changes, [{ section: "Warbird", key: "BulletSpeed", value: "3000", line: 2 }], "in the zone's spelling");
  assert.deepEqual(out.same.map((c) => c.key), ["GreetMessage"]);
  assert.deepEqual(out.skipped.map((s) => [s.line, s.text, s.why.split(" (")[0]]), [
    [4, "Flag:FlagDropOnDeath", valueProblem({ type: "bool" }, "yes").split(" (")[0]],
    [6, "Javelin:BulletSpeed", "this zone doesn't let owners change it"],
    [8, "Packs:Required", "packs change only on the Look tab"]]);
});

test("'the same' compares with what the editor holds now, and an empty value is the arena's default", () => {
  const { entries } = parse("[Warbird]\nBulletSpeed=2500\n[Misc]\nGreetMessage=\n");
  const out = sortOut(entries, OWNER(), { now: { "Warbird:BulletSpeed": "2500", "Misc:GreetMessage": "Hi." }, problem: valueProblem });
  assert.deepEqual(out.same.map((c) => c.key), ["BulletSpeed"]);
  assert.deepEqual(out.changes.map((c) => [c.key, c.value]), [["GreetMessage", ""]]);
});

test("changes go to the zone in batches of at most 64", () => {
  const list = Array.from({ length: 130 }, (_, i) => i);
  assert.deepEqual(batches(list).map((b) => b.length), [64, 64, 2]);
  assert.deepEqual(batches([]), []);
});

test("what the import did, in a sentence", () => {
  assert.equal(importWords("arena.conf", { changes: [1, 2, 3], same: [1], skipped: [{ line: 4 }, { line: 9 }] }), "From arena.conf: 3 settings filled in, 1 already the same, 2 lines skipped.");
  assert.equal(importWords("a.set", { changes: [1], same: [], skipped: [] }), "From a.set: 1 setting filled in.");
});

test("a line of exactly MAX_LINE characters is read; one more is skipped", () => {
  const at = "A=" + "x".repeat(MAX_LINE - 2), over = "B=" + "x".repeat(MAX_LINE - 1);
  const { entries, skipped } = parse(`[S]\n${at}\n${over}`);
  assert.deepEqual(entries.map((e) => e.key), ["A"]);
  assert.deepEqual(skipped.map((s) => s.line), [3]);
});

test("a ship's section matches however the zone writes it: [Warbird] and Ship1 are one ship, both ways", () => {
  const zone = [{ section: "Ship1", key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: null },
    { section: "Javelin", key: "MaxBombs", type: { type: "int", min: 0, max: 3 }, value: null }];
  const out = sortOut(parse("[Warbird]\nInitialSpeed=2000\n[Ship2]\nMaxBombs=2\n").entries, zone, { problem: valueProblem });
  assert.deepEqual(out.changes.map((c) => [c.section, c.key, c.value]), [["Ship1", "InitialSpeed", "2000"], ["Javelin", "MaxBombs", "2"]], "in the zone's spelling");
  assert.deepEqual(out.skipped, []);
  const all = sortOut(parse("[All]\nMaxBombs=1\n").entries, zone, { problem: valueProblem });
  assert.deepEqual(all.changes.map((c) => c.section), ["Javelin"], "[All] reaches the ships the zone lists");
  assert.equal(all.skipped.length, 7, "the other seven are locked");
  assert.match(importWords("a.conf", all), /1 line skipped/, "one line, though seven settings");
});

test("two lines for one setting ([Warbird] and [Ship1]) give one change, the later line's", () => {
  const zone = [{ section: "Warbird", key: "BulletSpeed", type: { type: "int", min: 0, max: 5000 }, value: null }];
  const out = sortOut(parse("[Warbird]\nBulletSpeed=1\n[Ship1]\nBulletSpeed=2\n").entries, zone, { problem: valueProblem });
  assert.deepEqual(out.changes, [{ section: "Warbird", key: "BulletSpeed", value: "2", line: 4 }]);
});
