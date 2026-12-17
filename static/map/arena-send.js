// Publish to my arena, spawn part: the spawn labels' settings (labels.js spawnSettings) set in an arena
// the player owns, through the owner settings (zone-link set_arena_settings). Only the settings the
// zone lets owners change in that arena (arena_content's `settings`) are sent; the rest are listed as
// skipped. Reads GET /api/me/zones and, per zone that can answer, zone_info and list_my_arenas.

import { api } from "../account.js";

/** One zone op through the site: POST /api/me/zones/<id>/ops, answered as account.js's api() does. */
export const zoneOp = (fetchImpl, zoneId, op, args) =>
  api(`/api/me/zones/${encodeURIComponent(zoneId)}/ops`, { method: "POST", body: args ? { op, args } : { op } }, fetchImpl);

/** The player's open arenas in every zone that can answer: [{ zoneId, zone, arena }], or
    { error } when the zones could not be read (signed out included: error.code "not_signed_in"). */
export async function myArenas(fetchImpl) {
  const r = await api("/api/me/zones", {}, fetchImpl);
  if (!r.ok || !r.data || !Array.isArray(r.data.zones)) return { error: r.error || { code: "unknown", message: "" } };
  const zones = r.data.zones.filter((z) => z && typeof z.zone_id === "string" && z.online && Array.isArray(z.bindings) && z.bindings.length);
  const per = await Promise.all(zones.map(async (z) => {
    const [info, my] = await Promise.all([zoneOp(fetchImpl, z.zone_id, "zone_info"), zoneOp(fetchImpl, z.zone_id, "list_my_arenas")]);
    const name = info.ok && info.data && info.data.ok && typeof info.data.ok.name === "string" ? info.data.ok.name.trim().slice(0, 64) : "";
    const list = my.ok && my.data && my.data.ok && Array.isArray(my.data.ok.arenas) ? my.data.ok.arenas : [];
    return list.filter((a) => a && typeof a.name === "string" && a.state === "active")
      .map((a) => ({ zoneId: z.zone_id, zone: name || z.zone_id, arena: a.name }));
  }));
  return { arenas: per.flat() };
}

/** Splits `settings` ({ "Section:Key": value }) by what the arena lets its owner set (`allowed`:
    arena_content's settings, [{ section, key }]): { changes: [{ section, key, value }], skipped: [names] }.
    Sections and keys match without regard to case, as zones read them. */
export function splitAllowed(settings, allowed) {
  const ok = new Map((Array.isArray(allowed) ? allowed : [])
    .filter((s) => s && typeof s.section === "string" && typeof s.key === "string")
    .map((s) => [`${s.section}:${s.key}`.toLowerCase(), s]));
  const changes = [], skipped = [];
  for (const [name, value] of Object.entries(settings)) {
    const s = ok.get(name.toLowerCase());
    if (s) changes.push({ section: s.section, key: s.key, value: String(value) });
    else skipped.push(name);
  }
  return { changes, skipped };
}

/** Restore only unlabelled settings that already have a value in this arena. */
function withResets(settings, allowed) {
  const present = new Set(allowed.filter((s) => s && s.value != null && String(s.value).trim())
    .map((s) => `${s.section}:${s.key}`.toLowerCase()));
  const out = { ...settings };
  const reset = (name, value) => {
    if (present.has(name.toLowerCase())) out[name] ??= value;
  };
  for (const k of ["X", "Y", "Radius"]) {
    for (let i = 0; i < 4; i++) reset(`Spawn:Team${i}-${k}`, 0);
    reset(`Flag:Spawn${k}`, k === "Radius" ? 50 : 512);
    const ball = `Soccer:Spawn${k}`;
    const first = settings[ball] ?? (k === "Radius" ? 20 : 512);
    for (let i = 0; i < 8; i++) reset(ball + (i || ""), first);
  }
  return out;
}

/** Sets the spawn settings in one arena: { set, skipped, error }. `error` is the zone's answer when
    reading or changing the arena failed. */
export async function sendSpawns(fetchImpl, zoneId, arena, settings) {
  const content = await zoneOp(fetchImpl, zoneId, "arena_content", { name: arena });
  if (!content.ok) return { set: 0, skipped: [], error: content };
  const allowed = content.data && content.data.ok && Array.isArray(content.data.ok.settings) ? content.data.ok.settings : [];
  const { changes, skipped } = splitAllowed(withResets(settings, allowed), allowed);
  if (!changes.length) return { set: 0, skipped, error: null };
  const r = await zoneOp(fetchImpl, zoneId, "set_arena_settings", { name: arena, changes });
  return r.ok ? { set: changes.length, skipped, error: null } : { set: 0, skipped, error: r };
}

/** What sendSpawns did, in a sentence. `why(r)` puts a failed answer in words. */
export function sendWords(arena, { set, skipped, error }, why = () => "The zone refused.") {
  if (error) return `Spawn settings not set in ${arena}: ${why(error)}`;
  const head = set ? `Set ${set} spawn setting${set === 1 ? "" : "s"} in ${arena}.` : `No spawn settings set in ${arena}.`;
  return skipped.length ? `${head} Skipped, as the zone doesn't let owners set them: ${skipped.join(", ")}.` : head;
}
