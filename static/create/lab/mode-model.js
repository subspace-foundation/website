// Ship Lab: the "From a 3D model" mode (website#295). A signed-in player loads a .glb, .gltf or .obj;
// the site's Ship Lab worker renders it into the game's ship sheet (360×144, 40 frames of 36×36, as
// turn.js's SHIP) and a roll sheet (360×1440), and the page polls the job. Front, tilt, palette and
// outline are free tweaks: rendering again is another job. The sheet downloads as the worker made it,
// and keeps in the Armory credited as rendered from the player's model. The mode shows only when the
// site says it renders.
//
// The routes are site-service's (its docs/api.md, "Ship Lab"); a job's own fields are the worker's
// (subspace-foundation/ship-lab, README), which the site passes through:
//   GET  /api/shiplab/status          public: { render, prompt, tripo }; 404 when the site has no worker
//   POST /api/me/shiplab/jobs         { kind: "render", format, model (base64), front, tilt, palette,
//                                     outline?, roll }, at most 20 MiB as sent; answers the worker's
//                                     { id }. 401 signed out, 413 too large, 429 with Retry-After once
//                                     the account's renders for the hour are used.
//   GET  /api/me/shiplab/jobs/{id}    { id, kind, state, result?, message? }: state "queued", "running",
//                                     "done" (result { sheet, roll? }, base64 PNGs) or "failed"
//                                     (message); 404 for a job that expired or isn't the player's.
// Keeping uses the Armory's file upload with a credit (docs/api.md, "Credits": source "model").
//
// Pure (no DOM): page.js gives it the calls and the timers, and the node tests stub both.

import { api, waitWords } from "../../account.js";
import { ARMORY } from "../../armory-api.js";

export const STATUS = "/api/shiplab/status";
export const JOBS = "/api/me/shiplab/jobs";
/** The site's limit on one job as sent, the model's base64 included. */
export const JOB_MAX = 20 * 1024 * 1024;
/** The largest model the page sends: as base64 (4 bytes for every 3), with the job's other fields, it
    stays under JOB_MAX. */
export const MODEL_MAX = 15 * 1000 * 1000;
export const MODEL_FORMATS = Object.freeze(["glb", "gltf", "obj"]);
/** The worker's tweak ranges: the frame that becomes the front, and the camera's lean in degrees. */
export const FRONT_MAX = 39;
export const TILT_MAX = 45;
/** The palettes the page offers: 0 keeps the render's own colours; otherwise all frames share that many. */
export const PALETTES = Object.freeze([0, 8, 16, 32, 64]);
/** The outline colour when the player asks for one. */
export const OUTLINE = "#101018";

/** The model's format from its file name, or null. */
export function modelFormat(name) {
  const m = /\.([a-z]+)$/i.exec(String(name || ""));
  const ext = m ? m[1].toLowerCase() : "";
  return MODEL_FORMATS.includes(ext) ? ext : null;
}

/** Why the file can't be rendered, or null. */
export function modelProblem({ name = "", size = 0 } = {}) {
  if (!modelFormat(name)) return `The Ship Lab renders .glb, .gltf and .obj files, not ${name || "that"}.`;
  if (!size) return "That file is empty.";
  if (size > MODEL_MAX) return `That model is ${(size / 1e6).toFixed(1)} MB; the Ship Lab renders models of 15 MB at most.`;
  return null;
}

/** Bytes as base64, a piece at a time (a large model would overflow one call's arguments). */
export function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Base64 as bytes; null when it is missing or isn't base64. */
export function fromBase64(text) {
  if (typeof text !== "string" || !text) return null;
  try { return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); } catch { return null; }
}

const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** The tweaks as the worker takes them, each kept in its range. */
export function tweaks({ front = 0, tilt = 0, palette = 0, outline = false } = {}) {
  return {
    front: whole(front, 0, FRONT_MAX),
    tilt: whole(tilt, 0, TILT_MAX),
    palette: PALETTES.includes(Number(palette)) ? Number(palette) : 0,
    outline: !!outline,
  };
}

/** The render job the page posts: the model as base64, its format, the tweaks, and a roll sheet too. */
export function renderJob(bytes, name, t = {}) {
  const { front, tilt, palette, outline } = tweaks(t);
  const job = { kind: "render", format: modelFormat(name), model: base64(bytes), front, tilt, palette, roll: true };
  if (outline) job.outline = OUTLINE;
  return job;
}

/** Whether the mode shows: only a status answer that says the site renders. A 404 (no worker), a 5xx,
    a network error, an empty body or any other answer keeps it hidden. */
export function modelAvailable(r) {
  return r?.ok === true && !!r.data && typeof r.data === "object" && r.data.render === true;
}

/** The render's steps, in the order the page shows them. */
export const STAGES = Object.freeze([
  { id: "queued", label: "Queued" },
  { id: "rendering", label: "Rendering" },
  { id: "sheet", label: "Sheet" },
  { id: "roll", label: "Roll" },
]);

/** The four steps for a job: each { id, label, state }, state "todo", "now", "done" or "failed". A
    state the page doesn't know shows nothing done. */
export function progress(job) {
  const of = {
    queued: ["now", "todo", "todo", "todo"],
    running: ["done", "now", "todo", "todo"],
    done: ["done", "done", "done", job?.result?.roll ? "done" : "todo"],
    failed: ["done", "failed", "todo", "todo"],
  }[job?.state] || ["todo", "todo", "todo", "todo"];
  return STAGES.map((s, i) => ({ ...s, state: of[i] }));
}

/** What the page says when the render failed: the worker's words where it has them. */
export function failedWords(job) {
  const m = typeof job?.message === "string" ? job.message.trim() : "";
  return m ? `The render failed: ${m}` : "The render failed. Try again, or try a smaller model.";
}

/**
 * What one answer to GET /jobs/{id} means:
 * - { kind: "wait", job }: queued or running, ask again;
 * - { kind: "done", job, sheet, roll }: the PNG bytes (roll null when there is none);
 * - { kind: "failed", job, message }: the render failed;
 * - { kind: "retry", message }: no usable answer (network, 5xx, 429, an empty or broken body);
 * - { kind: "gone", message }: the job expired or isn't the player's, or they signed out;
 * - { kind: "unknown", job, message }: a state this page doesn't know.
 */
export function jobView(r) {
  if (!r?.ok) {
    if (r?.status === 401) return { kind: "gone", message: "You're signed out. Sign in and render it again." };
    if (r?.status === 404) return { kind: "gone", message: "That render is gone: it may have expired. Render it again." };
    return { kind: "retry", message: "The Ship Lab didn't answer." };
  }
  const job = r.data;
  if (!job || typeof job !== "object" || typeof job.state !== "string") return { kind: "retry", message: "The Ship Lab's answer was empty." };
  if (job.state === "queued" || job.state === "running") return { kind: "wait", job };
  if (job.state === "failed") return { kind: "failed", job, message: failedWords(job) };
  if (job.state === "done") {
    const sheet = fromBase64(job.result?.sheet);
    if (!sheet) return { kind: "failed", job, message: "The render finished without a sheet. Render it again." };
    return { kind: "done", job, sheet, roll: fromBase64(job.result?.roll) };
  }
  return { kind: "unknown", job, message: "The Ship Lab sent a state this page doesn't know. Reload the page and render it again." };
}

/** What the page says when the render didn't start. */
export function startWords(r) {
  switch (r?.status) {
    case 401: return "Sign in to render a model.";
    case 404: return "The Ship Lab isn't rendering models right now.";
    case 413: return "That model is too large to send. The Ship Lab renders models of 15 MB at most.";
    case 429: return `You've used this hour's renders. Try again in ${waitWords(r.retryAfter ?? 3600)}.`;
    case 0: return "The Ship Lab couldn't be reached. Check your connection and try again.";
    default: return r?.error?.message || "The render didn't start. Try again.";
  }
}

/**
 * Starts a render for the page: waits for `signedIn` (a promise of a boolean), builds the job with
 * `job()` and posts it with `start`. `token` is the page's generation, taken before the first wait;
 * once `isCurrent(token)` is false (a newer file or render) the answer is stale and dropped. Answers
 * { kind: "started", id }, { kind: "signin", message }, { kind: "refused", message } or { kind: "stale" }.
 */
export async function startRender({ token, isCurrent, signedIn, start, job }) {
  const ok = await signedIn;
  if (!isCurrent(token)) return { kind: "stale" };
  if (!ok) return { kind: "signin", message: "Sign in to render a model: the Ship Lab renders for accounts." };
  const r = await start(job());
  if (!isCurrent(token)) return { kind: "stale" };
  if (!r?.ok) return { kind: "refused", message: startWords(r) };
  const id = r.data?.id;
  if (!((typeof id === "string" && id) || Number.isInteger(id))) return { kind: "refused", message: "The Ship Lab's answer had no render in it. Try again." };
  return { kind: "started", id: String(id) };
}

/**
 * Polls one job until it is done, failed, gone or unknown, telling `onUpdate` each view (jobView). An
 * answer worth retrying is asked again up to `retries` times in a row, waiting longer each time
 * ({ kind: "retrying" }); after that it reports { kind: "lost" } and stops, and the page offers to
 * check again. `stop()` ends it: no later answer is reported and no further request is made.
 */
export function pollJob({ id, fetchJob, onUpdate, every = 1500, retries = 3, timers = globalThis }) {
  let stopped = false, timer = null, fails = 0;
  const stop = () => {
    stopped = true;
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };
  const later = (ms) => { timer = timers.setTimeout(() => { timer = null; step(); }, ms); };
  async function step() {
    if (stopped) return;
    const r = await fetchJob(id);
    if (stopped) return;
    const v = jobView(r);
    if (v.kind === "retry") {
      fails++;
      if (fails > retries) {
        stop();
        onUpdate({ kind: "lost", message: `${v.message} Check again in a moment.` });
        return;
      }
      onUpdate({ kind: "retrying", message: `${v.message} Trying again…`, attempt: fails });
      later(every * 2 ** fails);
      return;
    }
    fails = 0;
    if (v.kind !== "wait") stop();
    onUpdate(v);
    if (v.kind === "wait") later(every);
  }
  step();
  return { stop, get stopped() { return stopped; } };
}

/** The Ship Lab's calls, each answering as account.js's api does ({ ok, status, data, error, retryAfter }). */
export function shiplab(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  return {
    status: () => call(STATUS),
    start: (job) => call(JOBS, { method: "POST", body: job }),
    job: (id) => call(`${JOBS}/${encodeURIComponent(id)}`),
  };
}

/** The credit a kept sheet carries (site-service docs/api.md, "Credits"). */
export function renderCredit(madeAt) {
  return { source: "model", provider: "shiplab", made_at: madeAt };
}

/** What the page shows under Credit for a rendered sheet. */
export function modelCredit({ file, date }) {
  return `Rendered from your model (${file || "the model you loaded"}) by the Ship Lab on ${date}.`;
}

/** The download's name: the model's own, as the sheet PNG. */
export function modelFile(name) {
  const base = String(name || "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return `${base || "ship"}-sheet.png`;
}

/** Keeps the rendered sheet (the worker's PNG, unchanged) in the account's Armory as a graphic standing
    in for game ship `slot` (0-7), credited as rendered from the player's model. Answers as api does. */
export async function keepRender({ png, name, madeBy, slot, madeAt = Math.floor(Date.now() / 1000) }, fetchImpl = globalThis.fetch) {
  const q = new URLSearchParams({ kind: "graphic", name, made_by: madeBy, sheet: `ship${slot + 1}`,
    credit: JSON.stringify(renderCredit(madeAt)) });
  let res;
  try {
    res = await fetchImpl(`${ARMORY}/files?${q}`, { method: "POST", credentials: "same-origin",
      headers: { Accept: "application/json", "Content-Type": "application/octet-stream" }, body: png });
  } catch { return { ok: false, status: 0, data: null, error: { code: "network", message: "" } }; }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.ok) return { ok: true, status: res.status, data, error: null };
  const e = data && typeof data.error === "object" && data.error ? data.error : {};
  return { ok: false, status: res.status, data,
    error: { code: typeof e.code === "string" ? e.code : (res.status >= 500 ? "internal" : "unknown"), message: typeof e.message === "string" ? e.message : "" } };
}
