// node --test tests/gamemode   (no packages needed). What the game mode editor may write on a
// Foundation zone, and what stays locked (website#339).
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../../static/gamemode-locks.js";
import * as T from "../../static/gamemode-templates.js";
import * as G from "../../static/gamemode-ships.js";
import * as R from "../../static/gamemode-rules.js";

const ctf = () => { const t = T.find("ctf"); return { ships: t.ships, game: t.game }; };
const int = (min, max) => ({ type: "int", min, max });

test("a zone that offers nothing locks every value, each with the reason, and writes none", () => {
  const p = L.applyPlan(ctf(), [], false);
  assert.equal(p.write.length, 0);
  assert.equal(p.same, 0);
  assert.equal(p.locked.length, Object.keys(L.intended(ctf())).length);
  for (const x of p.locked) assert.equal(x.reason, x.id.startsWith("GameMode:") ? L.neverSent("GameMode", "x") : L.NOT_OFFERED, x.id);
  assert.match(L.lockedWords(p), /^\d+ settings stay as they are: this zone doesn't let arena owners set them, or a Foundation server doesn't read them\.$/);
});

test("Soccer:Mode and GameMode settings are never sent, even when the zone offers them or has OwnerSettings all", () => {
  const t = T.find("powerball");
  const data = { ships: t.ships, game: t.game };
  assert.ok("Soccer:Mode" in L.intended(data), "Powerball means a goal layout");
  const offered = [
    { section: "Soccer", key: "Mode", type: { type: "text" }, value: null },
    { section: "GameMode", key: "WinScore", type: int(0, 100), value: null },
    { section: "Soccer", key: "BallCount", type: int(1, 8), value: null },
  ];
  for (const [settings, all] of [[offered, false], [offered, true], [[], true]]) {
    const p = L.applyPlan(data, settings, all);
    assert.ok(!p.write.some((w) => /^soccer$/i.test(w.section) && /^mode$/i.test(w.key)), "no Soccer:Mode");
    assert.ok(!p.write.some((w) => /^gamemode$/i.test(w.section)), "no GameMode:*");
    assert.match(p.locked.find((x) => x.id === "Soccer:Mode").reason, /oss-server#572/);
    assert.match(p.locked.find((x) => x.id === "GameMode:WinScore").reason, /doesn't read GameMode settings/);
  }
  assert.ok(L.applyPlan(data, offered, false).write.some((w) => w.key === "BallCount"), "the rest still go");
  assert.equal(L.canSet("Soccer:Mode", offered, true), false);
  assert.equal(L.canSet("GameMode:WinScore", offered, true), false);
});

test("only the owner settings the zone lists are written, clamped to the zone's range", () => {
  const settings = [
    { section: "Warbird", key: "MaximumSpeed", type: int(0, 1000), value: "3250" },
    { section: "Team", key: "DesiredTeams", type: int(1, 8), value: null },
  ];
  const p = L.applyPlan(ctf(), settings, false);
  assert.deepEqual(p.write.find((w) => w.key === "MaximumSpeed"), { section: "Warbird", key: "MaximumSpeed", value: "1000" });
  assert.deepEqual(p.write.find((w) => w.key === "DesiredTeams"), { section: "Team", key: "DesiredTeams", value: "2" });
  assert.equal(p.write.length, 2);
  assert.ok(!p.locked.some((x) => x.id === "Warbird:MaximumSpeed" || x.id === "Team:DesiredTeams"));
});

test("a ship listed as Ship1 is the Warbird, and the zone's own section name is kept", () => {
  const p = L.applyPlan(ctf(), [{ section: "Ship1", key: "maximumspeed", type: int(0, 99999), value: "1" }], false);
  assert.equal(p.write.length, 1);
  assert.deepEqual(p.write[0], { section: "Ship1", key: "maximumspeed", value: L.intended(ctf())["Warbird:MaximumSpeed"] });
  assert.ok(!p.locked.some((x) => x.id === "Warbird:MaximumSpeed"));
});

test("a value the arena holds already is counted, not written", () => {
  const want = L.intended(ctf())["Warbird:MaximumSpeed"];
  const p = L.applyPlan(ctf(), [{ section: "Warbird", key: "MaximumSpeed", type: int(0, 99999), value: want }], false);
  assert.equal(p.write.length, 0);
  assert.equal(p.same, 1);
});

test("OwnerSettings all writes every value the zone doesn't lock, as the mode means it", () => {
  const p = L.applyPlan(ctf(), [], true);
  const names = Object.keys(L.intended(ctf()));
  const never = names.filter((n) => L.neverSent(...n.split(":")));
  assert.ok(never.length > 0 && never.every((n) => n.startsWith("GameMode:")));
  assert.deepEqual(p.locked.map((x) => x.id).sort(), never.sort(), "only what a Foundation server doesn't read");
  assert.equal(p.write.length, names.length - never.length);
});

test("OwnerSettings all still locks what the zone always locks, with the zone's reason", () => {
  // no game mode writes a locked section; check the rule with a tweak into one
  const data = ctf();
  const plan = L.applyPlan(data, [], true);
  assert.ok(plan.write.every((w) => !/^(packs|modules|lua|grants|security)$/i.test(w.section)));
  assert.equal(L.canSet("Modules:AttachModules", [], true), false);
  assert.equal(L.canSet("Warbird:MaximumSpeed", [], true), true);
  assert.equal(L.canSet("Warbird:MaximumSpeed", [], false), false);
});

test("a bool and a choice take the zone's types", () => {
  const settings = [
    { section: "Team", key: "ForceEvenTeams", type: { type: "bool" }, value: "0" },
    { section: "Flag", key: "FlagMode", type: { type: "choice", options: ["0", "1", "2"] }, value: null },
  ];
  // the zone's shape is type.options (zone-link); a `choices` member is not the zone's and reads as text
  assert.deepEqual(L.specsFrom([{ section: "Flag", key: "FlagMode", type: { type: "choice", choices: ["0"] } }], ["Flag:FlagMode"])["Flag:FlagMode"], { type: "text" });
  const specs = L.specsFrom(settings, ["Team:ForceEvenTeams", "Flag:FlagMode", "Warbird:Gravity"]);
  assert.deepEqual(specs["Team:ForceEvenTeams"], { type: "bool" });
  assert.deepEqual(specs["Flag:FlagMode"], { type: "enum", choices: ["0", "1", "2"] });
  assert.equal(specs["Warbird:Gravity"], undefined);
  const p = L.applyPlan(ctf(), settings, false);
  for (const w of p.write) if (w.key === "ForceEvenTeams") assert.match(w.value, /^[01]$/);
});

test("the intended values are the ships', then the game's, as Dare's editor computes them", () => {
  const d = ctf();
  const want = L.intended(d);
  const ANYSPEC = new Proxy({}, { get: () => ({ type: "text" }) });
  assert.deepEqual(want, { ...G.settings(d.ships, ANYSPEC), ...R.settings(d.game, ANYSPEC) });
  assert.deepEqual(L.intended({ ships: d.ships, game: null }), G.settings(d.ships, ANYSPEC));
});
