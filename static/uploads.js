/* Owner uploads (site-service docs/api.md, "Owner uploads"): a map, a level file or a looks-only
   pack, sent to the site so an arena's owner can then ask their zone to fetch it by its address
   and hash. The site keeps uploads for its own limited time and serves them only as downloads,
   from a host apart from the site's own.

   Only the owner of an arena on a linked zone may upload. The Owned arenas tab (zone-owner.js)
   and the map editor's Put on use this module; nothing else calls these endpoints. */

/** The site's largest upload of each kind, in bytes (site-service uploads.rs). The zone's own
    limits may be smaller; both are checked before anything is sent. */
export const SITE_MAX = Object.freeze({ map: 2 * 1024 * 1024, file: 5 * 1024 * 1024, pack: 5 * 1024 * 1024 });

const KINDS = new Set(["map", "file", "pack"]);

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

/** Sends `bytes` (a Uint8Array or ArrayBuffer) as an upload of `kind`: the result's `data` is the
    upload, `{name, kind, url, size, sha256, created_at, expires_at}`. */
export function upload(fetchImpl, kind, bytes) {
  if (!KINDS.has(kind)) throw new Error(`not an upload kind: ${kind}`);
  return send(fetchImpl, `/api/me/uploads?kind=${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: bytes,
  });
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
    default:
      return r && r.status >= 500 ? "The site could not keep the file. Try again in a moment." : "The site did not take the file.";
  }
}
