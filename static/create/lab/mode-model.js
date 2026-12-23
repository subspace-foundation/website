// Ship Lab: the "From a 3D model" mode (website#295). Upload a .glb, .gltf or .obj (at most 20 MB,
// signed in); the Ship Lab service renders it into the game's ship sheet (360×144, 40 headings of
// 36×36, as turn.js's SHIP) and a real roll sheet (site-service docs/api.md, "Ship Lab renders",
// issues #61 and #294). The page polls the job: queued → rendering → sheet → roll. Front, tilt,
// palette and outline are free tweaks: every render takes them, and rendering again costs nothing.
// The sheet downloads and keeps like any other, credited "rendered from your model". The mode hides
// when /api/shiplab/status says the site doesn't render.
//
// The client answers as account.js's api does ({ ok, status, data, error }). The service's answers:
//   GET  /api/shiplab/status            { render: boolean }
//   POST /api/shiplab/renders?name=…&front=…&tilt=…&palette=…&outline=…   the raw model as the body
//                                       { id, state: "queued" }
//   GET  /api/shiplab/renders/{id}      { id, state, sheet?, roll?, error? }
// A job's state is "queued", "rendering", "done" or "failed"; sheet and roll are { width, height,
// pixels }, the pixels base64 RGBA, once the render brings them.
//
// Pure (no DOM), for node tests; the page (page.js) drives it in a browser.

import { api } from "../../account.js";

export const SHIPLAB = "/api/shiplab";
/** The model files the mode takes, and the most bytes one may be. */
export const MODEL_EXTS = Object.freeze([".glb", ".gltf", ".obj"]);
export const MODEL_MAX = 20 * 1024 * 1024;

/** Why the file can't be rendered, or null: its extension and the 20 MB limit. */
export function modelProblem({ name = "", size = 0 } = {}) {
  const at = name.lastIndexOf(".");
  const ext = at < 0 ? "" : name.slice(at).toLowerCase();
  if (!MODEL_EXTS.includes(ext)) return `The Ship Lab renders .glb, .gltf and .obj files, not ${name || "that"}.`;
  if (!size) return "That file is empty.";
  if (size > MODEL_MAX) return `That model is ${Math.round(size / (1024 * 1024))} MB; the Ship Lab renders 20 MB at most.`;
  return null;
}

/** The render's steps, in the order the page shows them. */
export const STAGES = Object.freeze([
  { id: "queued", label: "Queued" },
  { id: "rendering", label: "Rendering" },
  { id: "sheet", label: "Sheet" },
  { id: "roll", label: "Roll" },
]);

/**
 * The page's progress for a job, as its four steps: each { id, label, state }, state one of "todo",
 * "now", "done" or "failed". While the job renders, the sheet and the roll steps complete as the
 * job brings them; a failed job failed while rendering; anything else reads as queued.
 */
export function progress(job) {
  const state = job?.state;
  return STAGES.map((s, i) => ({
    ...s,
    state: state === "failed" ? (i < 1 ? "done" : i === 1 ? "failed" : "todo")
      : state === "done" ? "done"
        : state === "rendering" ? (i === 0 ? "done" : i === 1 ? "now" : (i === 2 ? job.sheet : job.roll) ? "done" : "todo")
          : i === 0 ? "now" : "todo",
  }));
}

/** What the page says when the render failed: the service's words where it has them. */
export function failedWords(job) {
  const m = job?.error?.message;
  return m ? `The render failed: ${m}` : "The render failed. Try again, or a smaller model.";
}

/** What the page says when the render didn't start: signing in first, where that is what it wants. */
export function startWords(r) {
  if (r?.status === 401) return "Sign in to render a model.";
  return r?.error?.message || "The render didn't start. Try again.";
}

/** Whether the status answer says the site renders: only an answer that says so counts. The mode
    hides when the status says render is off. */
export const renderOn = (status) => status?.ok === true && status.data?.render === true;

/** A job's sheet or roll as a picture ({ width, height, data }), or null: the service sends its
    pixels as base64 RGBA. */
export function renderPicture(x) {
  if (!x || typeof x.pixels !== "string" || !x.width || !x.height) return null;
  return { width: x.width, height: x.height, data: Uint8ClampedArray.from(atob(x.pixels), (c) => c.charCodeAt(0)) };
}

/** What the credit says about a rendered sheet: it was rendered from the maker's model, with the
    tweaks that render took. */
export function modelCredit({ file, date, palette = "none", tilt = 0, outline = false }) {
  const after = [tilt ? `tilted ${tilt}°` : "", outline ? "with an outline" : "", palette !== "none" ? `kept to the ${palette} palette` : ""].filter(Boolean);
  return `Rendered from your model (${file || "the model you loaded"}) with the Ship Lab${after.length ? `, ${after.join(" and ")},` : ","} on ${date}.`;
}

/** The download's name: the model's own, as the sheet PNG. */
export function modelFile(name) {
  const base = String(name || "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return `${base || "ship"}-sheet.png`;
}

/** Keeps a rendered sheet in the account's Armory as a graphic standing in for game ship `slot` (0-7). */
export function keepRender(client, { png, name, madeBy, slot }) {
  return client.uploadFile("graphic", png, { name, madeBy, sheet: `ship${slot + 1}` });
}

// ---------------------------------------------------------------- the client

/** The Ship Lab's client: each call answers as account.js's api does ({ ok, status, data, error }). */
export function shiplab(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  return {
    /** Whether this site renders models: { render: boolean }. */
    status: () => call(`${SHIPLAB}/status`),
    /** Queues a render of the model's bytes with its tweaks; answers { id, state: "queued" }. The
        body is the raw model file. */
    start: async (bytes, { name = "", front = 0, tilt = 0, palette = "none", outline = false } = {}) => {
      const q = new URLSearchParams({ name, front: String(front), tilt: String(tilt), palette, outline: outline ? "1" : "0" });
      let res;
      try {
        res = await fetchImpl(`${SHIPLAB}/renders?${q}`, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/octet-stream" }, body: bytes });
      } catch { return { ok: false, status: 0, data: null, error: { code: "network", message: "" } }; }
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (res.ok) return { ok: true, status: res.status, data, error: null };
      const e = data && data.error && typeof data.error === "object" ? data.error : {};
      return { ok: false, status: res.status, data, error: { code: typeof e.code === "string" ? e.code : (res.status >= 500 ? "internal" : "unknown"), message: typeof e.message === "string" ? e.message : "" } };
    },
    /** The job's state: { id, state, sheet?, roll?, error? }. */
    job: (id) => call(`${SHIPLAB}/renders/${encodeURIComponent(id)}`),
  };
}