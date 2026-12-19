/* Owner uploads (site-service docs/api.md, "Owner uploads"): a map, a level file or a looks-only
   pack, sent to the site so an arena's owner can then ask their zone to fetch it by its address
   and hash. The site keeps uploads for its own limited time and serves them only as downloads,
   from a host apart from the site's own.

   Only the owner of an arena on a linked zone may upload. The Owned arenas tab (zone-owner.js)
   and the map editor's Put on use this module; nothing else calls these endpoints.

   A file or pack that carries a sheet of the Classic community tilesets is refused (website#263):
   the site's upload endpoints take the bytes alone, with no field to record the sheet's hash with
   them (R7), so the classic sheets stay download only. A map is sent as it is: the map editor
   publishes it with the sheet's credit said. My Armory's file upload asks the same of the files
   it keeps (armory-files.js), which is what the Foundry shares. */

import { classicSheetOf, sha256Hex, tilesetBmp } from "./map/tilesets.js";
import { loadCollection } from "./tiles/classic.js";
import { centralDirectory, readEntry } from "./create/unzip.js";

/** The site's largest upload of each kind, in bytes (site-service uploads.rs). The zone's own
    limits may be smaller; both are checked before anything is sent. */
export const SITE_MAX = Object.freeze({ map: 2 * 1024 * 1024, file: 5 * 1024 * 1024, pack: 5 * 1024 * 1024 });

const KINDS = new Set(["map", "file", "pack"]);

/** What an upload refused for carrying a Classic community sheet says, in one sentence. */
export const CLASSIC_UPLOAD_WORDS = "A Classic community tileset's rights are unverified, so the site keeps the classic sheets for download only and can't host a file that carries one.";

/** A zip is looked into only so far (website#263): at most this many entries, and only entries that
    can hold a sheet's art (a .bmp or .bm2, or a small file) are inflated, up to this many bytes in
    all. A zip past any of these is refused, as a sheet would be. */
const ZIP_MAX_ENTRIES = 2000;
const ZIP_MAX_ENTRY = 1024 * 1024; // 1 MB
const ZIP_MAX_INFLATED = 16 * 1024 * 1024; // 16 MB

/** classicSheetIn's answer when a file is refused though no sheet was matched: a zip past its
    bounds, or a collection whose sheets couldn't be read. Callers refuse on any truthy answer. */
const REFUSED = Symbol("classic:refused");
/** classicArts' marker when the collection's index listed sheets but none of their pictures could
    be read: classicSheetIn then refuses, rather than let a sheet by. */
const SHEETS_UNREADABLE = Symbol("classic:unreadable");

/** A failed call, shaped as account.js's api() shapes one. */
const failed = (status, data) => {
  const e = data && typeof data === "object" && data.error && typeof data.error === "object" ? data.error : null;
  return {
    ok: false,
    status,
    data,
    error: { code: e && typeof e.code === "string" ? e.code : status >= 500 ? "internal" : "unknown", message: e && typeof e.message === "string" ? e.message : "" },
  };
};

async function send(fetchImpl, path, init) {
  let res;
  try {
    res = await fetchImpl(path, { credentials: "same-origin", ...init, headers: { Accept: "application/json", ...(init.headers || {}) } });
  } catch {
    return { ok: false, status: 0, data: null, error: { code: "network", message: "" } };
  }
  let data = null;
  if (res.status !== 204) {
    try { data = await res.json(); } catch { data = null; }
  }
  return res.ok ? { ok: true, status: res.status, data, error: null } : failed(res.status, data);
}

/** The build's Classic community sheets, fetched once for each `fetchImpl`: every sheet's own
    bytes and their SHA-256, as { "classic:<id>": { bmp, sha256 } }, the shape classicSheetOf reads.
    {} when the build has none. When the collection's index listed sheets but none of their pictures
    could be read, the object is marked SHEETS_UNREADABLE, and classicSheetIn refuses (the check can't
    know a sheet from anything, so it never lets one by). */
export function classicArts(fetchImpl) {
  let p = artsOf.get(fetchImpl);
  if (!p) {
    p = (async () => {
      const { sheets } = await loadCollection(fetchImpl);
      if (!sheets.length) return {}; // the build has no Classic community sheets
      const arts = {};
      for (const s of sheets) {
        try {
          const r = await fetchImpl(s.bmp);
          if (!r.ok) continue;
          const bmp = new Uint8Array(await r.arrayBuffer());
          arts[`classic:${s.id}`] = { bmp, sha256: await sha256Hex(bmp) };
        } catch { /* left out */ }
      }
      return Object.keys(arts).length ? arts : { [SHEETS_UNREADABLE]: true };
    })().catch(() => ({}));
    artsOf.set(fetchImpl, p);
  }
  return p;
}
const artsOf = new WeakMap();

/**
 * The `classic:<id>` sheet an uploaded file carries (website#263), or null: the file is the sheet's
 * own art (a tileset, or a map's own tileset, known by its hash then its picture), or holds the
 * sheet's own art among a zip's files (a pack or a level file). `arts` is what classicArts fetched.
 * Refused (a truthy answer that is not a sheet id) when the file can't be checked: a zip with more
 * entries than it reads, entries that inflate past its bound, or a collection whose sheets can't be
 * read. A zip this reader doesn't take answers null: the zone checks the file itself.
 */
export async function classicSheetIn(bytes, arts) {
  if (arts && arts[SHEETS_UNREADABLE]) return REFUSED;
  const held = await classicSheetOf(arts, tilesetBmp(bytes));
  if (held) return held;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const entries = centralDirectory(u8);
  if (!entries) return null; // not a zip this reader takes
  if (entries.length > ZIP_MAX_ENTRIES) return REFUSED; // too many entries to look through
  let inflated = 0;
  for (const e of entries) {
    if (e.dir) continue;
    // only entries that can be a sheet's art, or that are small enough to check, are inflated
    if (!/\.(bmp|bm2)$/i.test(e.name) && e.size > ZIP_MAX_ENTRY) continue;
    if (inflated + e.size > ZIP_MAX_INFLATED) return REFUSED; // inflating it would pass the bound
    const data = await readEntry(u8, e);
    if (!data) continue; // damaged: the zone checks the file itself
    inflated += data.length;
    const inZip = await classicSheetOf(arts, tilesetBmp(data));
    if (inZip) return inZip;
  }
  return null;
}

/** Sends `bytes` (a Uint8Array or ArrayBuffer) as an upload of `kind`: the result's `data` is the
    upload, `{name, kind, url, size, sha256, created_at, expires_at}`. A file or pack carrying a
    Classic community sheet is refused in the browser first (website#263). */
export function upload(fetchImpl, kind, bytes) {
  if (!KINDS.has(kind)) throw new Error(`not an upload kind: ${kind}`);
  const go = () => send(fetchImpl, `/api/me/uploads?kind=${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: bytes,
  });
  if (kind === "map") return go(); // published to an arena with the sheet's credit said
  return classicArts(fetchImpl)
    .then((arts) => classicSheetIn(bytes, arts))
    .then((held) => (held ? { ok: false, status: 0, data: null, error: { code: "classic_tiles", message: "" } } : go()));
}

/** The account's uploads, newest first, and the site's limits: `data` is `{uploads, limits}`. */
export const listUploads = (fetchImpl) => send(fetchImpl, "/api/me/uploads", { method: "GET" });

/** Whether the site takes uploads, from `listUploads`' answer: a site with uploads off answers
    `404 not_found` (site-service docs/api.md, "Owner uploads"). Any other answer, an outage or a
    lapsed session included, counts as taking them: the picker stays, and the upload itself says
    what is wrong. */
export const takesUploads = (r) => !(r && !r.ok && r.status === 404 && r.error && r.error.code === "not_found");

/** What a refused upload says, in plain words. */
export function uploadWords(r) {
  const code = r && r.error ? r.error.code : "";
  const limit = r && r.data && r.data.error && r.data.error.detail ? r.data.error.detail.limit : "";
  switch (code) {
    case "network": return "The site did not answer. Check your connection and try again.";
    case "not_signed_in": return "Sign in first: uploads belong to your account.";
    case "not_an_owner": return "Only a player who owns an arena on a linked zone, or has asked for one, can upload files.";
    case "too_large": return "That file is larger than the site takes.";
    case "invalid_file": return "That file is not one of the kind it was sent as: check that it is the right file.";
    case "bad_origin": return "The upload has to come from the site's own page. Reload it and try again.";
    case "rate_limited": return "That is a lot of uploads in a short time. Wait a few minutes and try again.";
    case "limit_reached":
      if (limit === "per_day") return "You have uploaded as many files today as the site takes. Try again tomorrow.";
      if (limit === "storage") return "Your uploads fill the room the site keeps for you. Remove some you no longer need, or wait for old ones to expire.";
      if (limit === "site") return "The site's storage is full just now. Try again later.";
      return "The site is not taking that upload now.";
    case "not_found": return "This site does not take uploads.";
    case "classic_tiles": return CLASSIC_UPLOAD_WORDS;
    default:
      return r && r.status >= 500 ? "The site could not keep the file. Try again in a moment." : "The site did not take the file.";
  }
}
