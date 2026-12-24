import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { labPack, shipVisual, packIdFor, skinsProblem } from "../../static/create/lab/page.js";
import { ship, sheet } from "../../static/create/lab/procgen.js";
import { buildPack } from "../../static/create/core.js";
import { skinProblem } from "../../static/create/ships.js";
import { png } from "./png.mjs";

// website#34: the Pack Manual's "Your first pack in 10 minutes" walks through the Ship Lab. This
// builds the pack the page describes with the Lab's own code, and checks that the page's words
// match what the Lab writes, and that the pack is one a client draws: a stock-sized sheet is
// drawn only as a skin that lists the ship (ship-visual 0.4.1, "Drawing a skin").

const page = readFileSync(new URL("../../docs/manual/first-pack.md", import.meta.url), "utf8");
const code = (s) => page.includes("`" + s + "`");

test("the first-pack page matches the pack the Ship Lab builds for it", async () => {
  // The page's choices: the name Blue fleet, the Warbird (ship 0), Sheet id 1.
  assert.match(page, /\*Blue fleet\*/);
  assert.match(page, /Sheet id\*\* at 1/);
  const packId = packIdFor("Blue fleet");
  const picture = sheet(ship(1));
  const input = labPack({ name: "Blue fleet", description: "Made in the Ship Lab.",
    ships: [{ slot: 0, id: 1, png: png(picture.width, picture.height, (x, y) => [...picture.data.subarray((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 4)]) }] });
  const r = await buildPack(input);
  assert.equal(r.ok, true, JSON.stringify(r.problems));

  assert.ok(code(packId), `the page names the pack id ${packId}`);
  assert.ok(code(`Optional = ${packId} ${input.meta.version}`), "the [Packs] line carries the Lab's version");
  const files = input.files.map((f) => f.path);
  assert.deepEqual(files, ["assets/ship-1.png"]);
  assert.ok(code(files[0]), "the page names the asset the Lab writes");
  assert.ok(code("[[ship_sheet]]") && r.manifest.includes("[[ship_sheet]]"));
  const visual = shipVisual(packId, [{ slot: 0, id: 1 }]).split("\n");
  assert.equal(visual[0], "[ShipVisual]");
  assert.ok(code(visual[1]), `the page's arena.conf line is the Lab's: ${visual[1]}`);

  // What makes the ship show: the sheet is a skin for the chosen ship, and a valid one.
  assert.match(r.manifest, /\[\[ship_sheet\]\]\nid = 1\nasset = "assets\/ship-1\.png"\nskin_ships = \[0\]\n/);
  assert.ok(code("skin_ships"), "the page explains skin_ships");
  assert.equal(skinProblem(picture), null);
});

test("the Lab won't pack a sheet a client would refuse as a skin", () => {
  assert.equal(skinsProblem([{ slot: 0, sheet: sheet(ship(1)) }, { slot: 7, sheet: sheet(ship(2)) }]), null);
  const thin = { width: 360, height: 144, data: new Uint8ClampedArray(360 * 144 * 4) };
  assert.match(skinsProblem([{ slot: 0, sheet: sheet(ship(1)) }, { slot: 7, sheet: thin }]), /^The Shark can't be a skin: Frame 0 has 0 solid pixels/);
});

test("a ship set's pack makes each sheet a skin for its own ship", async () => {
  const blank = png(360, 144, () => [0, 0, 0, 0]);
  const input = labPack({ name: "Set", description: "d", ships: [0, 3, 7].map((slot) => ({ slot, id: slot + 1, png: blank })) });
  assert.deepEqual(input.sheets.map((s) => s.skin_ships), [[0], [3], [7]]);
});
