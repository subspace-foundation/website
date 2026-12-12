import { test } from "node:test";
import assert from "node:assert/strict";
import { FLIES, BOOM, SPEED_KEY, DEFAULT_SPEED, FLY_KEYS, HEADINGS, shots, clampSpeed, frameAt, puffFrame, boomFrame, heading, newShip, shipStep, puffs, shotX, roll } from "../../static/create/lab/fly.js";

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const run = (ship, keys, seconds, W = 4000, H = 4000) => {
  let s = ship;
  for (let t = 0; t < seconds - 1e-9; t += 0.05) s = shipStep(s, new Set(keys), 0.05, W, H).ship;
  return s;
};

test("what flies, with each kind's speed setting and the game's default", () => {
  assert.deepEqual(FLIES, ["bullets", "bombs", "rocket", "powerb", "exhaust", "ship"]);
  for (const k of FLIES) assert.ok(SPEED_KEY[k] && DEFAULT_SPEED[k] > 0, k);
  assert.deepEqual(BOOM.explode0, [16, 16, 0.4]);
  assert.equal(clampSpeed("", 2000), 2000);
  assert.equal(clampSpeed(50, 2000), 100);
  assert.equal(clampSpeed(99999, 2000), 20000);
  assert.equal(FLY_KEYS.w, "fwd");
  assert.throws(() => shots("mines"), /doesn't fly/);
});

test("the shots each sheet offers match the game's rows", () => {
  const b = shots("bullets");
  assert.equal(b.length, 8);
  assert.deepEqual([b[0].first, b[3].first, b[4].first, b[7].first], [0, 12, 20, 32], "bouncing bullets start at row 5 (frame 20)");
  assert.ok(b.every((s) => s.n === 4 && s.dur === 0.15 && s.w === 5 && s.boom === "explode0"));
  const bombs = shots("bombs");
  assert.equal(bombs.length, 13);
  assert.equal(bombs.at(-1).first, 120, "thor is row 13");
  assert.ok(bombs.slice(4, 8).every((s) => s.boom === "empburst"));
  assert.deepEqual(shots("exhaust")[0], { label: "Exhaust", trail: true, w: 16, frames: 19, every: 1000 / 12 });
  assert.equal(shots("rocket")[0].frames, 26);
});

test("frame timing: bullets 4 frames in 0.15 s, bombs 10 a second, puffs once in 0.3 s", () => {
  assert.deepEqual([0, 0.0375, 0.075, 0.1125, 0.15].map((t) => frameAt(t + 1e-9, 0, 4, 0.15)), [0, 1, 2, 3, 0]);
  assert.equal(frameAt(0.55, 40, 10, 1), 45);
  assert.equal(frameAt(1.05, 40, 10, 1), 40, "loops");
  assert.deepEqual([0, 16, 150, 299, 600].map((ms) => puffFrame(ms, 19)), [0, 1, 9, 18, 18]);
  assert.equal(boomFrame(0, "explode2", 44), 0);
  assert.equal(boomFrame(1.24, "explode2", 44), 43);
  assert.equal(boomFrame(1.25, "explode2", 44), -1, "over");
  close(shotX(2, 200), 412);
});

test("headings: 40 of them, 0 up, clockwise", () => {
  assert.equal(HEADINGS, 40);
  const up = heading(0), right = heading(0.25), last = heading(0.999);
  assert.equal(up.h, 0); close(up.dx, 0); close(up.dy, -1);
  assert.equal(right.h, 10); close(right.dx, 1); close(right.dy, 0, 1e-12);
  assert.equal(last.h, 39);
  assert.equal(heading(0.0249).h, 0, "the nearest heading below");
});

test("a ship turns InitialRotation/400 of a circle a second", () => {
  const s = newShip(800, 600, { rotation: 200 });
  close(run(s, ["right"], 1).rot, 0.5, 1e-6);
  close(run(s, ["left"], 0.5).rot, 0.75, 1e-6);
  assert.equal(run(s, [], 3).rot, 0);
});

test("thrust adds thrust×10 px/s each second, up to InitialSpeed/10 px/s", () => {
  const s = newShip(800, 600, { speed: 2010, thrust: 15 });
  const a = run(s, ["fwd"], 1);
  close(a.vy, -150, 1e-6); close(a.vx, 0, 1e-9);
  const top = run(s, ["fwd"], 3);
  close(Math.hypot(top.vx, top.vy), 201, 1e-6);
  const back = run(s, ["back"], 1);
  close(back.vy, 150, 1e-6);
  // no thrust: it keeps going (space has no drag)
  const coast = run(a, [], 1);
  close(coast.vy, -150, 1e-6);
});

test("a ship moves at its speed and wraps round the space", () => {
  const s = { ...newShip(100, 100), vx: 40, vy: 0 };
  const { ship, thrusting } = shipStep(s, new Set(), 0.05, 100, 100);
  close(ship.x, 52); assert.equal(thrusting, 0);
  const edge = shipStep({ ...s, x: 99 }, new Set(), 0.05, 100, 100).ship;
  close(edge.x, 1);
  const big = shipStep(s, new Set(), 5, 100, 100).ship;
  close(big.x, 52, 1e-9);
});

test("puffs: one every so often while thrusting, each gone after 0.3 s", () => {
  let p = puffs([], 0, 1000 / 12, true, 1, 2);
  assert.deepEqual(p, [{ x: 1, y: 2, at: 0 }]);
  p = puffs(p, 50, 1000 / 12, true, 3, 4);
  assert.equal(p.length, 1, "too soon for another");
  p = puffs(p, 90, 1000 / 12, true, 3, 4);
  assert.equal(p.length, 2);
  p = puffs(p, 320, 1000 / 12, false, 0, 0);
  assert.deepEqual(p.map((q) => q.at), [90], "the first is gone; none added without thrust");
});

test("the powerball rolls at its speed and bounces off both ends", () => {
  assert.deepEqual(roll(100, 1, 200, 0.05, 400, 16), [110, 1]);
  assert.deepEqual(roll(370, 1, 200, 0.05, 400, 16), [372, -1]);
  assert.deepEqual(roll(14, -1, 200, 0.05, 400, 16), [12, 1]);
});
