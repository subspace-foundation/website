/* The arena builder's Staff desk (website#480): a view with no arena, `#zone=…&tab=staff` on My
   arenas, for the zone's staff only. Its sections follow the Dare zone's staff page, in its order,
   each filled by the site's existing code:
   - Arena requests: waiting for a decision, with approve and decline (zone-arenas.js
     showStaffArenas, which My zones' Arena requests tab shows too);
   - Make an arena for someone (zone-arenas.js makeArenaForm, create_arena);
   - Players' arena limits (zone-arenas.js showArenaLimits, list_arena_limits and set_arena_limit);
   - Player-owned arenas, with suspend, close and give (showStaffArenas);
   - Zone arenas: those from the zone's own configuration with no owner's record (arena_status
     says not_found), each with Open and, where the zone offers adopt_arena, Give it an owner
     (my-arenas.js adoptPart, #471). Arenas the log already shows have a record and aren't asked
     about; the rest are asked one at a time, after the log, since the site service relays only a
     few requests at once per zone and a limited number per account.
   Who sees it: the zone's staff with zonelink_arenas, as the zone says (zone-rights.js); a zone
   that can't say, a player list_my_arenas gives no limit (null: the zone's staff). Anyone else is
   told it is for the zone's staff. Text from a zone is only ever set as textContent. */

import { decidesArenas } from "../zone-rights.js";
import { showStaffArenas, makeArenaForm, showArenaLimits, zoneOffers, arenaLimit, arenasFromLog } from "../zone-arenas.js";

/** Whether the player may use the Staff desk of a zone: decidesArenas where the zone says the
    player's rights (`rights`, myRights); else whether list_my_arenas (`mine`) gives them no limit
    (null, since zone-link 0.21.0); else, a zone that says neither, `staffRows`: whether My arenas
    lists staff rows of the zone for them (as the arena menu's Staff desk did before the desk). */
export function deskFor(rights, mine, staffRows = false) {
  if (rights) return decidesArenas(rights);
  if (mine && typeof mine === "object" && Object.prototype.hasOwnProperty.call(mine, "per_player")) return mine.per_player === null;
  return Boolean(staffRows);
}

/** The sections the desk shows for a zone whose zone_info is `info`, in Dare's order: keys of
    "requests", "make", "limits", "owned", "zone". Each needs its ops in the zone's list. */
export function deskSections(info) {
  const out = ["requests"];
  if (zoneOffers(info, "create_arena")) out.push("make");
  if (zoneOffers(info, "list_arena_limits") && zoneOffers(info, "set_arena_limit")) out.push("limits");
  out.push("owned");
  if (zoneOffers(info, "list_arenas") && zoneOffers(info, "arena_status")) out.push("zone");
  return out;
}

/** Draws the desk into `box`. `ctx`: { el, say, ask, zoneMessage, left, zid, zoneName, fetchImpl,
    info (zone_info's ok), mine (list_my_arenas's ok, or null), staff (deskFor), listHref (the
    list's address), arenaHref(arena), arenaState(arena) → Promise of { state: "none" | "declined" |
    "record" | "failed", r } (my-arenas.js zoneArenaState),
    adopt(arena, into, known) (Give it an owner, appended to `into`; `known`: "none" or "declined"), onDone(rec, words) (after a make) }. */
export async function showStaffDesk(box, ctx) {
  const { el, say, ask, zoneMessage, left, zid, info } = ctx;
  const head = el("header", "sd-head");
  head.append(el("p", "faint sd-eyebrow", "Zone staff"), el("h1", "h1", "Staff desk"), el("p", "muted sd-zone-name", ctx.zoneName || zid));
  const back = el("a", "link sd-back", "All my arenas");
  back.href = ctx.listHref;
  head.append(back);
  box.append(head);
  if (!ctx.staff) {
    box.append(el("p", "notice sd-gate", "The Staff desk is for the zone's staff. The zone did not say you are one of them."));
    return;
  }

  let uid = 0;
  const section = (title, key) => {
    const s = el("section", `set-sec sd-sec sd-${key}`);
    const h = el("h2", "h2", title);
    h.id = `sd-h-${key}-${++uid}`;
    s.setAttribute("aria-labelledby", h.id);
    s.dataset.desk = key;
    s.append(h);
    return s;
  };
  const kinds = deskSections(info);
  const staffPart = showStaffArenas(box, { el, say, ask, zoneMessage, left, zid, fetchImpl: ctx.fetchImpl, split: true });
  staffPart.section.dataset.desk = "requests";
  staffPart.owned.dataset.desk = "owned";
  const formCtx = { el, say, ask, zoneMessage, left, zid, policy: info && info.arenas ? info.arenas : null, limit: arenaLimit(info && info.arenas, ctx.mine), onDone: ctx.onDone };
  const zoneSec = kinds.includes("zone") ? section("Zone arenas", "zone") : null;
  for (const k of kinds) {
    if (k === "requests") box.append(staffPart.section);
    else if (k === "owned") box.append(staffPart.owned);
    else if (k === "make") {
      const s = section("Make an arena for someone", "make");
      s.append(makeArenaForm(formCtx));
      box.append(s);
    } else if (k === "limits") {
      const s = section("Players' arena limits", "limits");
      box.append(s);
      showArenaLimits(s, formCtx);
    } else if (k === "zone") box.append(zoneSec);
  }
  // the log first: Zone arenas skips the arenas it shows with an owner's record, and asks after
  // it, never alongside. A declined one has no owner: Zone arenas asks about it (website#607)
  await staffPart.refresh();
  if (left()) return;
  if (zoneSec) {
    const fromLog = arenasFromLog(staffPart.log.events);
    const names = (rs) => new Set(rs.map((r) => r.name.toLowerCase()));
    await zoneArenas(zoneSec, ctx, names(fromLog.filter((r) => r.state !== "declined")),
      names(fromLog.filter((r) => r.state === "declined")));
  }
}

/** The Zone arenas section: the arenas list_arenas gives that have no owner's record, each with
    Open and, where the zone offers adopt_arena, Give it an owner. Public (numbered) arenas are
    left out: they can't be given an owner. A zone that speaks zone-link 0.25.0 says which with each
    arena's `record` (false: a zone arena), so nothing more is asked (website#481); `declined`, the names the log
    shows as declined, are drawn as declined ones, as `record` is false for them too (website#616). An older zone is
    asked arena_status one arena at a time, after the log, skipping `logged` (names the arena log
    shows a record for, not a declined one); an arena whose record was declined has no owner and is
    drawn too, its Give it an owner saying so (website#607); a "Reading…" line shows meanwhile and each zone arena is drawn as its
    answer comes. Any the zone refused or didn't answer for are named, as the list may be missing
    them. */
async function zoneArenas(sec, ctx, logged = new Set(), declined = new Set()) {
  const { el, ask, zoneMessage, left, zid, info } = ctx;
  sec.append(el("p", "hint", "Arenas with no owner: from the zone's own configuration, or asked for and declined. Staff change them on their page; giving one an owner gives it the owner tools."));
  const gaps = el("p", "formmsg sd-zone-gaps");
  gaps.hidden = true;
  const reading = el("p", "hint sd-zone-reading");
  reading.hidden = true;
  const body = el("div", "sd-zone-list");
  sec.append(gaps, reading, body);
  const r = await ask(zid, "list_arenas");
  if (left()) return;
  if (!r || !r.ok) { body.append(el("p", "formmsg", r ? zoneMessage(r) : "The zone did not answer.")); return; }
  const listed = r.data && r.data.ok && Array.isArray(r.data.ok.arenas) ? r.data.ok.arenas.filter((a) => a && typeof a.name === "string") : [];
  const says = listed.some((a) => typeof a.record === "boolean");
  const named = (a) => !/^[0-9]+$/.test(a.name);
  const adopts = zoneOffers(info, "adopt_arena");
  let shown = 0;
  const draw = async (name, known = "none") => {
    shown++;
    const row = el("div", "sd-zone-arena");
    row.dataset.arena = name;
    const line = el("div", "sd-zone-line");
    line.append(el("h3", "h3", name));
    const open = el("a", "btn btn-secondary btn-sm", `Open ${name}`);
    open.href = ctx.arenaHref(name);
    line.append(open);
    row.append(line);
    body.append(row);
    if (adopts) await ctx.adopt(name, row, known);
  };
  const failed = [];
  let why = null;
  if (says) {
    const zoneOnes = [...new Set(listed.filter((a) => named(a) && a.record === false).map((a) => a.name.toLowerCase()))].sort();
    for (const name of zoneOnes) {
      // `record` is false for a declined record too (the zone counts only those not declined):
      // the log says which were declined, so their Give it an owner says so (website#616)
      await draw(name, declined.has(name) ? "declined" : "none");
      if (left()) return;
    }
  } else {
    const names = [...new Set(listed.filter(named).map((a) => a.name.toLowerCase()))].filter((n) => !logged.has(n)).sort();
    for (const [k, n] of names.entries()) {
      reading.textContent = `Reading which arenas have an owner: ${k + 1} of ${names.length}…`;
      reading.hidden = false;
      const s = await ctx.arenaState(n);
      if (left()) return;
      if (s.state === "none" || s.state === "declined") await draw(n, s.state);
      else if (s.state === "failed") { failed.push(n); if (!why) why = s.r; }
      if (left()) return;
    }
    reading.hidden = true;
  }
  if (failed.length) {
    const words = why ? zoneMessage(why) : "The zone did not answer.";
    gaps.textContent = `This list may be incomplete: the zone didn't say whether ${failed.join(", ")} ${failed.length === 1 ? "has" : "have"} an owner. ${words}`;
    gaps.hidden = false;
  }
  if (!shown) body.append(el("p", "hint", failed.length ? "No arena the zone answered for is without an owner." : "Every arena the zone lists has an owner's record."));
}
