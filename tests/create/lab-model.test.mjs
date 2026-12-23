import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SHIPLAB, MODEL_EXTS, MODEL_MAX, modelProblem, STAGES, progress, failedWords, startWords, renderOn,
  renderPicture, modelCredit, modelFile, keepRender, shiplab,
} from "../../static/create/lab/mode-model.js";
import { mode } from "../../static/create/lab/modes.js";
import { armory } from "../../static/armory-api.js";

// website#295: the "From a 3D model" mode. The service's answers are stubbed here (mode-model.js's
// header holds the contract): a queued job, its progress, a failed render, a kept sheet, and the
// status that hides the mode when the site doesn't render.

const picture = (w = 1, h = 1) => ({ width: w, height: h, pixels: Buffer.alloc(w * h * 4, 200).toString("base64") });

test("a model file the Ship Lab can render: .glb, .gltf, .obj, at most 20 MB", () => {
  assert.deepEqual([...MODEL_EXTS], [".glb", ".gltf", ".obj"]);
  assert.equal(MODEL_MAX, 20 * 1024 * 1024);
  assert.equal(modelProblem({ name: "draco.glb", size: 1024 }), null);
  assert.equal(modelProblem({ name: "DRACO.GLTF", size: 1 }), null, "the extension's case doesn't matter");
  assert.equal(modelProblem({ name: "ship.obj", size: MODEL_MAX }), null, "20 MB itself is allowed");
  assert.match(modelProblem({ name: "ship.stl", size: 10 }), /renders \.glb, \.gltf and \.obj files, not ship\.stl/);
  assert.match(modelProblem({ name: "", size: 10 }), /not that\./);
  assert.equal(modelProblem({ name: "ship.glb", size: 0 }), "That file is empty.");
  assert.match(modelProblem({ name: "ship.glb", size: MODEL_MAX + 1 }), /renders 20 MB at most/);
});

test("the page's progress walks queued → rendering → sheet → roll", () => {
  assert.deepEqual(STAGES.map((s) => s.label), ["Queued", "Rendering", "Sheet", "Roll"]);
  const states = (job) => progress(job).map((s) => s.state);
  assert.deepEqual(states({ state: "queued" }), ["now", "todo", "todo", "todo"]);
  assert.deepEqual(states({ state: "rendering" }), ["done", "now", "todo", "todo"]);
  assert.deepEqual(states({ state: "rendering", sheet: picture() }), ["done", "now", "done", "todo"], "the sheet step completes when the job brings the sheet");
  assert.deepEqual(states({ state: "rendering", sheet: picture(), roll: picture() }), ["done", "now", "done", "done"]);
  assert.deepEqual(states({ state: "done", sheet: picture(), roll: picture() }), ["done", "done", "done", "done"]);
  assert.deepEqual(states(null), ["now", "todo", "todo", "todo"], "anything else reads as queued");
  assert.equal(progress({ state: "queued" })[0].label, "Queued");
});

test("a failed job failed while rendering, and says why in the service's words", () => {
  assert.deepEqual(progress({ state: "failed", error: { message: "That mesh is too dense." } }).map((s) => s.state), ["done", "failed", "todo", "todo"]);
  assert.equal(failedWords({ error: { message: "That mesh is too dense." } }), "The render failed: That mesh is too dense.");
  assert.equal(failedWords({}), "The render failed. Try again, or a smaller model.");
  assert.equal(failedWords(null), "The render failed. Try again, or a smaller model.");
  assert.equal(startWords({ status: 401 }), "Sign in to render a model.");
  assert.equal(startWords({ status: 503, error: { message: "The render service is busy." } }), "The render service is busy.");
  assert.equal(startWords({ status: 500 }), "The render didn't start. Try again.");
});

test("the sheet and the roll arrive as base64 RGBA and become pictures", () => {
  const px = Buffer.from([255, 0, 0, 255]).toString("base64");
  const p = renderPicture({ width: 1, height: 1, pixels: px });
  assert.deepEqual([p.width, p.height], [1, 1]);
  assert.deepEqual([...p.data], [255, 0, 0, 255]);
  assert.equal(renderPicture(null), null);
  assert.equal(renderPicture({ width: 1, height: 1 }), null, "no pixels");
  assert.equal(renderPicture({ width: 0, height: 1, pixels: px }), null);
});

test("the credit and the download's name say it was rendered from the maker's model", () => {
  assert.equal(modelCredit({ file: "draco.glb", date: "2026-12-22" }),
    "Rendered from your model (draco.glb) with the Ship Lab, on 2026-12-22.");
  const full = modelCredit({ file: "draco.glb", date: "2026-12-22", tilt: 30, outline: true, palette: "ice" });
  assert.match(full, /tilted 30°/);
  assert.match(full, /with an outline/);
  assert.match(full, /kept to the ice palette/);
  assert.match(modelCredit({ date: "2026-12-22" }), /the model you loaded/);
  assert.equal(modelFile("Draco.GLB"), "draco-sheet.png");
  assert.equal(modelFile("my model.obj"), "my-model-sheet.png");
  assert.equal(modelFile(""), "ship-sheet.png");
  const long = modelFile(`${"x".repeat(80)}.glb`);
  assert.ok(long.endsWith("-sheet.png") && long.length <= 58, long);
});

test("Add to armory keeps a rendered sheet as a graphic for that game ship", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 201, json: async () => ({ id: "abcdefghijklmnop", kind: "graphic" }) };
  };
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const r = await keepRender(armory(fakeFetch), { png: bytes, name: "Rendered from draco.glb", madeBy: "Pilot One", slot: 2 });
  assert.ok(r.ok);
  const u = new URL(calls[0].url, "https://hub.test");
  assert.equal(u.pathname, "/api/me/armory/files");
  assert.deepEqual(Object.fromEntries(u.searchParams), { kind: "graphic", name: "Rendered from draco.glb", made_by: "Pilot One", sheet: "ship3" });
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, bytes);

  const refused = await keepRender(armory(async () => ({ ok: false, status: 409, json: async () => ({ error: { code: "armory_full", message: "Your Armory is full." } }) })),
    { png: bytes, name: "x", madeBy: "y", slot: 0 });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.message, "Your Armory is full.");
});

test("the client asks for the status, queues a render with its tweaks and polls the job", async () => {
  assert.equal(SHIPLAB, "/api/shiplab");
  const calls = [];
  const answers = {
    status: { ok: true, body: { render: true } },
    start: { ok: true, status: 202, body: { id: "abc123", state: "queued" } },
    job: { ok: true, body: { id: "abc123", state: "done", sheet: picture(360, 144), roll: picture(360, 144) } },
  };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const what = url.includes("/status") ? "status" : init?.method === "POST" ? "start" : "job";
    const a = answers[what];
    return { ok: a.ok, status: a.status ?? 200, headers: { get: () => null }, json: async () => a.body };
  };
  const lab = shiplab(fetchImpl);

  const s = await lab.status();
  assert.ok(s.ok && s.data.render === true);
  assert.ok(calls[0].url.endsWith("/api/shiplab/status"));
  assert.equal(calls[0].init.method, "GET");

  const bytes = new Uint8Array([1, 2, 3, 4]);
  const r = await lab.start(bytes, { name: "draco.glb", front: 7, tilt: 30, palette: "ice", outline: true });
  assert.ok(r.ok);
  assert.deepEqual(r.data, { id: "abc123", state: "queued" });
  const u = new URL(calls[1].url, "https://hub.test");
  assert.equal(u.pathname, "/api/shiplab/renders");
  assert.deepEqual(Object.fromEntries(u.searchParams), { name: "draco.glb", front: "7", tilt: "30", palette: "ice", outline: "1" });
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.body, bytes, "the raw model file is the body");
  assert.equal(calls[1].init.headers["Content-Type"], "application/octet-stream");

  const j = await lab.job("abc 123");
  assert.ok(j.ok && j.data.state === "done");
  assert.ok(calls[2].url.endsWith("/api/shiplab/renders/abc%20123"), "the id goes in the path, escaped");
  assert.deepEqual([j.data.sheet.width, j.data.sheet.height], [360, 144]);
});

test("a render that didn't start, or a network that didn't answer, comes back as the page can say", async () => {
  const refused = shiplab(async () => ({ ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: { code: "sign_in", message: "Sign in first." } }) }));
  const r = await refused.start(new Uint8Array([1]));
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
  assert.equal(startWords(r), "Sign in to render a model.");

  const down = shiplab(async () => { throw new Error("offline"); });
  const n = await down.start(new Uint8Array([1]));
  assert.deepEqual([n.ok, n.status, n.error.code], [false, 0, "network"]);

  const broken = shiplab(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new Error("not json"); } }));
  const b = await broken.status();
  assert.ok(b.ok && b.data === null, "an answer without json still reads as the status said");
});

test("the mode hides when the status says the site doesn't render", () => {
  assert.equal(renderOn({ ok: true, data: { render: true } }), true);
  assert.equal(renderOn({ ok: true, data: { render: false } }), false);
  assert.equal(renderOn({ ok: false, data: { render: true } }), false, "only an answer that says so counts");
  assert.equal(renderOn({ ok: true }), false);
  assert.equal(renderOn(null), false);
  assert.equal(mode("model").tag, "Free");
  const page = readFileSync(new URL("../../static/create/lab/page.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../../templates/lab.html", import.meta.url), "utf8");
  assert.match(page, /lab\.status\(\)/, "the page asks the status");
  assert.match(page, /renderOn\(r\)/, "and hides the mode on its answer");
  assert.match(page, /data-mode="model"/);
  assert.match(page, /\.lab-mode\[data-mode="model"\]/);
  assert.match(html, /id="model-tools"/);
});