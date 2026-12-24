// Builds a pack zip from the creator's state: checks the fields and files against the spec,
// hashes every file into [files], writes manifest.toml and the zip. No DOM here, so the page,
// node tests and CI's oss-pack check all build packs the same way.

import { writeZip, byteOrder } from "./zip.js";
import { fieldProblems, pathProblem, sheetProblems, writeManifest, LIMITS, API_VERSION } from "./manifest.js";

const enc = new TextEncoder();

export async function sha256Hex(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Problems with the files, in the order the spec checks an archive. `files` is
 * [{ path, data: Uint8Array }] without manifest.toml.
 */
export function fileProblems(files) {
  const out = [];
  if (files.length + 1 > LIMITS.files)
    out.push({ code: "too_many_files", where: null,
      message: `The pack has ${files.length + 1} files; packs may have at most ${LIMITS.files}.` });
  const seen = new Set();
  let unpacked = 0;
  for (const f of files) {
    if (f.path === "manifest.toml") {
      out.push({ code: "duplicate_path", where: f.path, message: `${f.path} appears more than once in the pack.` });
      continue;
    }
    const p = pathProblem(f.path);
    if (p) { out.push(p); continue; }
    if (seen.has(f.path)) {
      out.push({ code: "duplicate_path", where: f.path, message: `${f.path} appears more than once in the pack.` });
      continue;
    }
    seen.add(f.path);
    if (f.path.startsWith("scripts/") && f.data.length > LIMITS.script)
      out.push({ code: "script_too_large", where: f.path,
        message: `${f.path} is ${f.data.length} bytes; scripts may be at most 256 KiB (262144 bytes).` });
    unpacked += f.data.length;
  }
  if (unpacked > LIMITS.unpacked)
    out.push({ code: "too_large_unpacked", where: null,
      message: `The pack unpacks to ${unpacked} bytes; packs may unpack to at most 16 MiB (16777216 bytes).` });
  return out;
}

/**
 * The spec's needs_api_2: in a pack whose api_version is 1, each Ogg Vorbis sound, in the zip's
 * order (paths in byte order, as buildPack writes them and oss-pack reports them). An API 1 pack
 * then still loads on a client that knows only WAV.
 */
export function oggProblems(files, apiVersion = API_VERSION) {
  if (apiVersion >= 2) return [];
  return files.filter((f) => /^sounds\/.*\.ogg$/.test(f.path)) // sounds/.ogg is a path too
    .sort((a, b) => byteOrder(a.path, b.path)).map((f) => ({ code: "needs_api_2", where: f.path,
    message: `${f.path} is Ogg Vorbis audio, which needs api_version 2 or later.` }));
}

/**
 * Build a pack. Returns { ok: true, zip, sha256, size, unpacked, manifest, name } or
 * { ok: false, problems: [{ code, where, message }] }.
 */
export async function buildPack({ meta, files, sheets = [] }, opts = {}) {
  const problems = [...fieldProblems(meta), ...fileProblems(files), ...sheetProblems(sheets, files.map((f) => f.path))];
  // Only once the paths and fields are good, as the spec's archive checks order it.
  if (!problems.length) problems.push(...oggProblems(files, meta.api_version || API_VERSION));
  if (problems.length) return { ok: false, problems };

  const sorted = [...files].sort((a, b) => byteOrder(a.path, b.path));
  const hashes = [];
  for (const f of sorted) hashes.push([f.path, await sha256Hex(f.data)]);
  const manifest = writeManifest(meta, hashes, sheets);
  const manifestBytes = enc.encode(manifest);
  const unpacked = manifestBytes.length + sorted.reduce((n, f) => n + f.data.length, 0);
  if (unpacked > LIMITS.unpacked)
    return { ok: false, problems: [{ code: "too_large_unpacked", where: null,
      message: `The pack unpacks to ${unpacked} bytes; packs may unpack to at most 16 MiB (16777216 bytes).` }] };

  const zip = await writeZip([{ path: "manifest.toml", data: manifestBytes }, ...sorted], opts);
  if (zip.length > LIMITS.zip)
    return { ok: false, problems: [{ code: "too_large", where: null,
      message: `The pack is ${zip.length} bytes; packs may be at most 4 MiB (4194304 bytes).` }] };
  return {
    ok: true,
    zip,
    sha256: await sha256Hex(zip),
    size: zip.length,
    unpacked,
    manifest,
    name: `${meta.pack_id}-${meta.version}.zip`,
  };
}
