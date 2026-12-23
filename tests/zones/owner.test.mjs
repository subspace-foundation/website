// Unit tests for the owner editors on an arena's page on My arenas (static/zone-owner.js) and the
// site's uploads (static/uploads.js), against a stubbed site service and a zone that keeps an
// arena's content. Run: node --test tests/zones/
import { test } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { tick } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import {
  ownerKinds, ownerLimits, typeWords, valueProblem, settingChanges, zoneFileName, ownerRefusal,
  bytesWords, OFF_NOTE, PACK_MAX, sha256Hex, sameUpload,
} from "../../static/zone-owner.js";
import { upload, uploadWords, SITE_MAX } from "../../static/uploads.js";

/** The SHA-256, as hex, of `size` zero bytes: what a test file holds. */
const zeros = (size) => createHash("sha256").update(new Uint8Array(size)).digest("hex");
const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.4.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const ALL = ["settings", "map", "files", "pack"];
const SETTINGS = [
  { section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: "Welcome." },
  { section: "Ship1", key: "InitialSpeed", type: { type: "int", min: 0, max: 5000 }, value: null },
];
const policy = (owner_writes = ALL, more = {}) => ({ mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes, files_max: 2, file_max_bytes: 1000, map_max_bytes: 3000, ...more });

/** The site service and a zone whose bound player, Nova, owns the open arena duel-pit. `refuse`:
    an op's zone refusal; `uploadAs`: the site's answer to an upload, [status, body]. */
function fakeSite({ writes = ALL, refuse = {}, uploadAs = null, pending = false, uploads = [], more = {}, keeps = null } = {}) {
  const calls = [];
  const content = {
    arena: "duel-pit",
    settings: structuredClone(SETTINGS),
    map: { name: "duel-pit.lvl", size: 2048, sha256: "aa" },
    pending_map: null,
    files: [{ name: "walls.lvz", size: 300, sha256: "bb" }],
    pack: null,
  };
  let n = 0;
  const zoneError = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zoneError(...refuse[op]);
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], arenas: policy(writes, more) } }];
      case "list_my_arenas": return [200, { ok: { arenas: [{ name: "duel-pit", owner: "nova", state: "active", template: "default", pitch: "Duels.", reason: null }] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: structuredClone(content) }];
      case "set_arena_settings":
        if (a.dry_run) {
          const changes = [];
          for (const c of a.changes) {
            const s = content.settings.find((x) => x.section === c.section && x.key === c.key);
            if ((s.value ?? null) !== c.value) changes.push({ section: c.section, key: c.key, from: s.value ?? null, to: c.value });
          }
          return [200, { ok: { arena: a.name, dry_run: true, changes, refused: [] } }];
        }
        for (const c of a.changes) content.settings.find((s) => s.section === c.section && s.key === c.key).value = c.value;
        return [200, { ok: { arena: a.name, settings: a.changes } }];
      case "set_arena_map": {
        const m = { name: a.file, size: a.size, sha256: a.sha256 };
        if (pending) content.pending_map = m; else content.map = m;
        return [200, { ok: { arena: a.name, map: m, pending } }];
      }
      case "add_arena_file":
        content.files = content.files.filter((f) => f.name !== a.file).concat({ name: a.file, size: a.size, sha256: a.sha256 });
        return [200, { ok: { arena: a.name, files: content.files } }];
      case "remove_arena_file":
        if (!content.files.some((f) => f.name === a.file)) return zoneError("no_such_file");
        content.files = content.files.filter((f) => f.name !== a.file);
        return [200, { ok: { arena: a.name, files: content.files } }];
      case "restart_arena": return [200, { ok: { arena: a.name } }];
      case "list_arenas": return [200, { ok: { arenas: [{ name: "duel-pit", live: true }] } }];
      case "set_arena_pack":
        content.pack = a.url === null ? null : { id: "nova.duel-looks", version: "1.0.0", sha256: a.sha256 };
        return [200, { ok: { arena: a.name, pack: content.pack } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : init.body;
    calls.push({ key: `${init.method} ${path}`, body, init });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (isOps) res = answer(body.op, body.args || {});
    else if (path.startsWith("/api/me/uploads?kind=") && init.method === "POST") {
      const kind = path.split("=")[1];
      // The site's answer names what it kept: the bytes' own hash and size, unless `keeps` changes it.
      const kept = { name: `u${++n}`, kind, url: `https://files.example.org/u/u${n}`, size: body.length, sha256: createHash("sha256").update(body).digest("hex"), created_at: 1800000000, expires_at: 1802592000 };
      res = uploadAs || [201, keeps ? { ...kept, ...keeps } : kept];
    } else if (path === "/api/me/uploads" && init.method === "GET") res = [200, { uploads, limits: {} }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.content = content;
  return fetch;
}

/** The editors for duel-pit, as its page on My arenas shows them. */
async function openEditors(fetch) {
  const box = await ownerEditors(fetch, ZID);
  await settle();
  return box;
}
const ops = (fetch) => fetch.calls.filter((c) => c.key.endsWith("/ops")).map((c) => c.body);
const lastOp = (fetch, op) => ops(fetch).filter((c) => c.op === op).at(-1);
const part = (box, title) => box.all().find((e) => e.className.split(" ")[0] === "ow-part" && e.children[0]._text === title);
const fileOf = (name, size) => ({ name, size, arrayBuffer: async () => new Uint8Array(size).buffer });
const pick = async (sec, file) => {
  const i = sec.all().find((e) => e.tagName === "INPUT" && e.type === "file");
  i.files = [file];
  await i.fire("change");
};

/* ------------------------------------------------------------ pure parts */

test("values are checked as the zone checks them", () => {
  const int = { type: "int", min: -10, max: 5000 }, text = { type: "text", max: 5 };
  for (const ok of ["0", "250", "-3", "5000", "-10", ""]) assert.equal(valueProblem(int, ok), "", ok);
  for (const bad of ["+3", "03", "-0", " 3", "3.5", "x"]) assert.match(valueProblem(int, bad), /whole number/, bad);
  assert.equal(valueProblem(int, "5001"), "From -10 to 5000.");
  assert.equal(valueProblem(text, "hello"), "");
  assert.match(valueProblem(text, "hello!"), /At most 5 characters; this is 6/);
  assert.match(valueProblem(text, "a\nb"), /one line/);
  assert.equal(typeWords(int), "A whole number from -10 to 5000.");
  assert.equal(typeWords(text), "Text, up to 5 characters.");
});

test("only changed settings are sent, and an emptied box is null", () => {
  const typed = { "Misc:GreetMessage": "Welcome.", "Ship1:InitialSpeed": "900" };
  assert.deepEqual(settingChanges(SETTINGS, typed), [{ section: "Ship1", key: "InitialSpeed", value: "900" }]);
  assert.deepEqual(settingChanges(SETTINGS, { "Misc:GreetMessage": "" }), [{ section: "Misc", key: "GreetMessage", value: null }]);
  assert.deepEqual(settingChanges(SETTINGS, { "Ship1:InitialSpeed": "" }), [], "already empty");
});

test("file names follow the zone's rules", () => {
  assert.equal(zoneFileName("Duel Pit v2.LVL", ".lvl"), "duel-pit-v2.lvl");
  assert.equal(zoneFileName("walls_1.lvz", ".lvz"), "walls_1.lvz");
  assert.equal(zoneFileName("???.lvz", ".lvz"), "file.lvz");
  assert.equal(zoneFileName("x".repeat(50), ".lvl").length, 32 + 4);
  assert.match(zoneFileName("a".repeat(31) + " b.lvz", ".lvz"), /^[a-z0-9_-]{1,32}\.lvz$/);
});

test("the policy's owner writes and limits, with the spec's defaults", () => {
  assert.deepEqual([...ownerKinds({ owner_writes: ["map", "pack", "scripts"] })], ["map", "pack"]);
  assert.equal(ownerKinds({}).size, 0, "a zone before 0.4.0 allows none");
  assert.deepEqual(ownerLimits({}), { map: 2097152, filesMax: 10, file: 5242880 });
  assert.deepEqual(ownerLimits({ files_max: 3, file_max_bytes: 10, map_max_bytes: 20 }), { map: 20, filesMax: 3, file: 10 });
  assert.equal(bytesWords(2048), "2 KB");
  assert.equal(PACK_MAX, 4194304);
});

test("every owner-write refusal has its own plain sentence", () => {
  const zr = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error", message: "x" }, data: { error: { code: "zone_error", zone_code, detail } } });
  const fallback = () => "FALLBACK";
  const cases = [
    ["forbidden", {}, /only what the zone's operator allows/],
    ["wrong_state", {}, /not open now/],
    ["limit_reached", { limit: "per_minute" }, /a lot of changes in a minute/],
    ["limit_reached", { limit: "files" }, /as many level files as the zone allows/],
    ["too_large", {}, /larger than the zone takes/],
    ["invalid_file", {}, /not a working one of its kind/],
    ["invalid_pack", { check: { code: "x", where: "manifest.toml", message: "No pack_id." } }, /not a working pack\. It said: No pack_id\./],
    ["has_scripts", {}, /^Packs for your arena can't contain scripts/],
    ["not_cosmetic", {}, /cosmetic = true/],
    ["pack_conflict", {}, /different pack with that name and version/],
    ["name_taken", {}, /from its setup\. Rename your file/],
    ["no_such_file", {}, /no such file/],
    ["bad_value", { section: "Ship1", key: "InitialSpeed" }, /for Ship1:InitialSpeed/],
    ["source_denied", {}, /does not fetch files from this site/],
    ["fetch_failed", {}, /could not fetch the file/],
    ["hash_mismatch", {}, /Upload it again/],
    ["bad_request", {}, /did not accept that/],
  ];
  for (const [code, detail, says] of cases) {
    const t = ownerRefusal(zr(code, detail), fallback);
    assert.match(t, says, code);
    assert.doesNotMatch(t, /_arena|zone_code|OwnerWrites|!/, code);
  }
  assert.equal(ownerRefusal({ ok: false, error: { code: "zone_offline" } }, fallback), "FALLBACK");
});

test("every upload refusal has its own plain sentence, a full site store included", () => {
  const r = (status, code, limit) => ({ ok: false, status, data: { error: { code, detail: limit ? { limit } : undefined } }, error: { code, message: "" } });
  const cases = [
    [r(0, "network"), /did not answer/],
    [r(401, "not_signed_in"), /Sign in first/],
    [r(403, "not_an_owner"), /Only a player who owns an arena/],
    [r(413, "too_large"), /larger than the site takes/],
    [r(422, "invalid_file"), /not one of the kind/],
    [r(429, "limit_reached", "per_day"), /as many files today/],
    [r(409, "limit_reached", "storage"), /fill the room the site keeps for you/],
    [r(507, "limit_reached", "site"), /The site's storage is full just now/],
    [r(404, "not_found"), /does not take uploads/],
    [r(500, "internal"), /could not keep the file/],
  ];
  for (const [res, says] of cases) {
    assert.match(uploadWords(res), says, res.error.code);
    assert.doesNotMatch(uploadWords(res), /!/);
  }
});

test("an upload posts the bytes as they are, with the kind in the query", async () => {
  const calls = [];
  const f = async (path, init) => { calls.push([path, init]); return { ok: true, status: 201, json: async () => ({ name: "u1" }) }; };
  const bytes = new Uint8Array([1, 2, 3]);
  const r = await upload(f, "map", bytes);
  assert.equal(r.ok, true);
  assert.equal(r.data.name, "u1");
  const [path, init] = calls[0];
  assert.equal(path, "/api/me/uploads?kind=map");
  assert.equal(init.method, "POST");
  assert.equal(init.body, bytes);
  assert.equal(init.headers["Content-Type"], "application/octet-stream");
  assert.equal(init.credentials, "same-origin");
  assert.throws(() => upload(f, "script", bytes));
  assert.equal((await upload(async () => { throw new Error("down"); }, "file", bytes)).error.code, "network");
  assert.deepEqual(SITE_MAX, { map: 2097152, file: 5242880, pack: 5242880 });
});

/* ------------------------------------------------------------ the editors */

test("with owner writes off, the editors are hidden and a note says why", async () => {
  const fetch = fakeSite({ writes: [] });
  const body = await openEditors(fetch);
  assert.equal(body.querySelector(".ow-part"), null);
  assert.match(body.textContent, new RegExp(OFF_NOTE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.ok(!ops(fetch).some((c) => c.op === "arena_content"), "nothing is read");
});

test("only the kinds the zone allows are shown", async () => {
  const fetch = fakeSite({ writes: ["files"] });
  const box = await openEditors(fetch);
  assert.deepEqual(box.all().filter((e) => e.className === "ow-part").map((p) => p.children[0]._text), ["Controls", "Level files", "This arena's armory"], "the armory is a level file, so it comes with them");
  assert.deepEqual(lastOp(fetch, "arena_content").args, { name: "duel-pit" });
});

test("settings: a box per owner setting, checked as typed, and only changes sent", async () => {
  const fetch = fakeSite();
  const box = await openEditors(fetch);
  const sec = part(box, "Settings");
  const box_ = (id) => sec.all().find((e) => e.dataset.setting === id);
  const [greet, speed] = [box_("Misc:GreetMessage"), box_("Ship1:InitialSpeed")];
  assert.equal(greet.value, "Welcome.");
  assert.equal(speed.value, "", "no value of its own: empty");
  assert.match(sec.textContent, /Misc:GreetMessage/);
  assert.match(sec.textContent, /A whole number from 0 to 5000\./);
  await speed.type_("05");
  assert.match(sec.textContent, /no spaces, \+ or leading zeros/);
  assert.equal(speed.getAttribute("aria-invalid"), "true");
  const form = sec.querySelector("form");
  await form.fire("submit");
  assert.equal(lastOp(fetch, "set_arena_settings"), undefined, "nothing is sent while a value is wrong");
  await speed.type_("900");
  await greet.type_("");
  await form.fire("submit");
  await settle();
  // Save previews first (dry_run); only Apply writes
  const want = [{ section: "Misc", key: "GreetMessage", value: null }, { section: "Ship1", key: "InitialSpeed", value: "900" }];
  assert.deepEqual(lastOp(fetch, "set_arena_settings").args, { name: "duel-pit", changes: want, dry_run: true });
  assert.match(sec.textContent, /Misc:GreetMessage: Welcome\. → \(default\)/);
  assert.match(sec.textContent, /Ship1:InitialSpeed: \(default\) → 900/);
  await sec.button("Apply 2 changes").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "set_arena_settings").args, { name: "duel-pit", changes: want });
  assert.match(sec.textContent, /Saved 2 settings\./);
  await form.fire("submit");
  assert.match(sec.textContent, /Nothing has changed\./);
});

test("settings: the zone's bad_value is said plainly", async () => {
  const fetch = fakeSite({ refuse: { set_arena_settings: ["bad_value", { section: "Ship1", key: "InitialSpeed" }] } });
  const box = await openEditors(fetch);
  const sec = part(box, "Settings");
  await sec.all().find((e) => e.dataset.setting === "Ship1:InitialSpeed").type_("10");
  await sec.querySelector("form").fire("submit");
  await settle();
  assert.match(sec.textContent, /The zone did not take the value for Ship1:InitialSpeed/);
});

test("map: a .lvl is uploaded, then the zone is asked to fetch it by address and hash", async () => {
  const fetch = fakeSite();
  const box = await openEditors(fetch);
  const sec = part(box, "Map");
  assert.match(sec.textContent, /Now: duel-pit\.lvl, 2 KB\./);
  assert.match(sec.textContent, /Up to 3 KB/, "the zone's limit, being smaller than the site's");
  await sec.button("Use this map").click();
  assert.match(sec.textContent, /Choose a file first/);
  await pick(sec, fileOf("Big One.lvl", 4000));
  await sec.button("Use this map").click();
  assert.match(sec.textContent, /That file is 4 KB; the most this takes is 3 KB/);
  assert.ok(!fetch.calls.some((c) => c.key.startsWith("POST /api/me/uploads")), "too large: nothing sent");
  await pick(sec, fileOf("Duel Pit 2.lvl", 1200));
  await sec.button("Use this map").click();
  await settle();
  const up = fetch.calls.find((c) => c.key === "POST /api/me/uploads?kind=map");
  assert.equal(up.body.length, 1200);
  assert.deepEqual(lastOp(fetch, "set_arena_map").args, { name: "duel-pit", file: "duel-pit-2.lvl", url: "https://files.example.org/u/u1", sha256: zeros(1200), size: 1200 });
  assert.match(sec.textContent, /duel-pit now uses duel-pit-2\.lvl\./);
  assert.match(sec.textContent, /Now: duel-pit-2\.lvl/);
});

test("map: with players in the arena it is pending until the arena is empty", async () => {
  const fetch = fakeSite({ pending: true });
  const box = await openEditors(fetch);
  const sec = part(box, "Map");
  await pick(sec, fileOf("next.lvl", 100));
  await sec.button("Use this map").click();
  await settle();
  assert.match(sec.textContent, /next\.lvl is pending until the arena is empty/);
  assert.match(sec.textContent, /Now: duel-pit\.lvl/, "the arena keeps its map meanwhile");
});

test("map: one published from the map editor can be put in at once", async () => {
  const uploads = [
    { name: "u9", kind: "map", url: "https://files.example.org/u/u9", size: 900, sha256: "s9", created_at: 1800000000 },
    { name: "u8", kind: "pack", url: "https://files.example.org/u/u8", size: 50, sha256: "s8", created_at: 1800000000 },
  ];
  const fetch = fakeSite({ uploads });
  const box = await openEditors(fetch);
  const sec = part(box, "Map");
  assert.match(sec.textContent, /Maps you published from the map editor/);
  assert.equal(sec.all().filter((e) => e.tagName === "BUTTON" && e._text === "Use it").length, 1, "maps only");
  await sec.button("Use it").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "set_arena_map").args, { name: "duel-pit", file: "map.lvl", url: "https://files.example.org/u/u9", sha256: "s9", size: 900 });
  assert.ok(!fetch.calls.some((c) => c.key.startsWith("POST /api/me/uploads")), "already uploaded");
});

test("level files: the zone's limits shown, add and remove", async () => {
  const fetch = fakeSite();
  const box = await openEditors(fetch);
  const sec = part(box, "Level files");
  assert.match(sec.textContent, /1 of the 2 level files the zone allows, each up to 1000 bytes\./);
  assert.match(sec.textContent, /walls\.lvz/);
  await pick(sec, fileOf("Stars.LVZ", 500));
  await sec.button("Add this file").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "add_arena_file").args, { name: "duel-pit", file: "stars.lvz", url: "https://files.example.org/u/u1", sha256: zeros(500), size: 500 });
  assert.match(sec.textContent, /Added stars\.lvz\./);
  assert.match(sec.textContent, /2 of the 2 level files/);
  // At the limit, a new name is refused here; the same name replaces.
  await pick(sec, fileOf("more.lvz", 10));
  await sec.button("Add this file").click();
  assert.match(sec.textContent, /as many level files as the zone allows\. Remove one first/);
  assert.equal(ops(fetch).filter((c) => c.op === "add_arena_file").length, 1);
  await pick(sec, fileOf("walls.lvz", 10));
  await sec.button("Add this file").click();
  await settle();
  assert.equal(ops(fetch).filter((c) => c.op === "add_arena_file").length, 2, "replacing one is fine");
  const rm = sec.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Remove stars.lvz");
  await rm.click();
  await settle();
  assert.deepEqual(lastOp(fetch, "remove_arena_file").args, { name: "duel-pit", file: "stars.lvz" });
  assert.match(sec.textContent, /Removed stars\.lvz\./);
  assert.doesNotMatch(sec.textContent, /stars\.lvz,/);
});

test("graphics: a looks-only pack, a script refused in plain words, and removing it", async () => {
  const fetch = fakeSite({ refuse: {} });
  const box = await openEditors(fetch);
  const sec = part(box, "Graphics");
  assert.match(sec.textContent, /No pack of yours yet/);
  assert.equal(sec.button("Remove the pack").hidden, true);
  await pick(sec, fileOf("looks.zip", 2000));
  await sec.button("Use this pack").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "set_arena_pack").args, { name: "duel-pit", url: "https://files.example.org/u/u1", sha256: zeros(2000) });
  assert.match(sec.textContent, /duel-pit now offers nova\.duel-looks 1\.0\.0\./);
  assert.equal(sec.button("Remove the pack").hidden, false);
  await sec.button("Remove the pack").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "set_arena_pack").args, { name: "duel-pit", url: null });
  assert.match(sec.textContent, /The pack is removed\./);

  const f2 = fakeSite({ refuse: { set_arena_pack: ["has_scripts"] } });
  const s2 = part(await openEditors(f2), "Graphics");
  await pick(s2, fileOf("looks.zip", 2000));
  await s2.button("Use this pack").click();
  await settle();
  assert.match(s2.textContent, /Packs for your arena can't contain scripts/);
});

test("the site's refusals of an upload reach the editor, a full store as 507", async () => {
  for (const [res, says] of [
    [[507, { error: { code: "limit_reached", message: "x", detail: { limit: "site" } } }], /The site's storage is full just now/],
    [[409, { error: { code: "limit_reached", message: "x", detail: { limit: "storage" } } }], /Remove some you no longer need/],
    [[429, { error: { code: "limit_reached", message: "x", detail: { limit: "per_day" } } }], /Try again tomorrow/],
    [[403, { error: { code: "not_an_owner", message: "x" } }], /Only a player who owns an arena/],
    [[422, { error: { code: "invalid_file", message: "x" } }], /not one of the kind/],
  ]) {
    const fetch = fakeSite({ uploadAs: res });
    const sec = part(await openEditors(fetch), "Level files");
    await pick(sec, fileOf("x.lvz", 10));
    await sec.button("Add this file").click();
    await settle();
    assert.match(sec.textContent, says);
    assert.equal(lastOp(fetch, "add_arena_file"), undefined, "the zone is not asked");
  }
});

test("a zone refusal of a write is said in the editor", async () => {
  for (const [refusal, says] of [
    [["limit_reached", { limit: "per_minute" }], /a lot of changes in a minute/],
    [["wrong_state"], /not open now/],
    [["invalid_file"], /not a working one of its kind/],
    [["source_denied"], /does not fetch files from this site/],
  ]) {
    const fetch = fakeSite({ refuse: { set_arena_map: refusal } });
    const sec = part(await openEditors(fetch), "Map");
    await pick(sec, fileOf("m.lvl", 10));
    await sec.button("Use this map").click();
    await settle();
    assert.match(sec.textContent, says);
  }
});

test("the hash is computed here, and an upload the site answers for other bytes is refused", async () => {
  assert.equal(await sha256Hex(new Uint8Array(0)), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(await sha256Hex(new Uint8Array(3)), zeros(3));
  const u = { url: "https://files.example.org/u/u1", sha256: zeros(3).toUpperCase(), size: 3 };
  assert.equal(sameUpload(u, zeros(3), 3), true, "hex in either case");
  assert.equal(sameUpload({ ...u, size: 4 }, zeros(3), 3), false);
  assert.equal(sameUpload({ ...u, sha256: zeros(4) }, zeros(3), 3), false);
  assert.equal(sameUpload(null, zeros(3), 3), false);

  for (const keeps of [{ sha256: zeros(9) }, { size: 9 }]) {
    for (const [title, button, file] of [["Map", "Use this map", "m.lvl"], ["Level files", "Add this file", "x.lvz"], ["Graphics", "Use this pack", "p.zip"]]) {
      const fetch = fakeSite({ keeps });
      const sec = part(await openEditors(fetch), title);
      await pick(sec, fileOf(file, 10));
      await sec.button(button).click();
      await settle();
      assert.match(sec.textContent, /The site kept a different file from the one sent, so the zone was not asked/, `${title} ${JSON.stringify(keeps)}`);
      assert.ok(!ops(fetch).some((c) => ["set_arena_map", "add_arena_file", "set_arena_pack"].includes(c.op)), title);
    }
  }
});

test("a settings box takes as many characters as the zone counts, not UTF-16 units", async () => {
  const fetch = fakeSite();
  const sec = part(await openEditors(fetch), "Settings");
  const greet = sec.all().find((e) => e.dataset.setting === "Misc:GreetMessage");
  assert.equal(greet.getAttribute("maxlength"), null);
  await greet.type_("\u{1F680}".repeat(40));
  assert.doesNotMatch(sec.textContent, /At most 40 characters/, "40 rockets are 40 characters");
  await greet.type_("\u{1F680}".repeat(41));
  assert.match(sec.textContent, /At most 40 characters; this is 41/);
});

test("a map answer that names no map is said, not a crash", async () => {
  const fetch = fakeSite();
  const inner = fetch;
  const wrapped = async (path, init) => {
    const r = await inner(path, init);
    if (path.endsWith("/ops") && JSON.parse(init.body).op === "set_arena_map") return { ...r, json: async () => ({ ok: { arena: "duel-pit", pending: false } }) };
    return r;
  };
  wrapped.calls = inner.calls;
  const sec = part(await openEditors(wrapped), "Map");
  await pick(sec, fileOf("m.lvl", 10));
  await sec.button("Use this map").click();
  await settle();
  assert.match(sec.textContent, /did not say which/);
});

// ---- website#338: a dropped level file, and a restart offered after a level file changes -----------

test("level files: a file dropped on the part is added; one that isn't .lvz is refused unsent", async () => {
  const fetch = fakeSite();
  const sec = part(await openEditors(fetch), "Level files");
  // the fake DOM's classList has add only
  sec.classList.remove = (c) => { sec.className = sec.className.split(" ").filter((x) => x !== c).join(" "); };
  const over = () => sec.className.split(" ").includes("os-over");
  let prevented = false;
  await sec.fire("dragover", { dataTransfer: { types: ["text/plain"] }, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false, "dragged text isn't a file");
  assert.ok(!over());
  await sec.fire("dragover", { dataTransfer: { types: ["Files"] }, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, "the part takes drops of files");
  assert.ok(over());
  await sec.fire("drop", { dataTransfer: { files: [fileOf("notes.txt", 10)] } });
  assert.match(sec.textContent, /notes\.txt isn't a level file: they end in \.lvz\./);
  assert.equal(lastOp(fetch, "add_arena_file"), undefined);
  await sec.fire("drop", { dataTransfer: { files: [fileOf("Stars.lvz", 500)] } });
  await settle();
  assert.deepEqual(lastOp(fetch, "add_arena_file").args, { name: "duel-pit", file: "stars.lvz", url: "https://files.example.org/u/u1", sha256: zeros(500), size: 500 });
  assert.ok(!over());
  assert.match(sec.textContent, /Added stars\.lvz\. Players get it when the arena restarts\./, "no restart offered: the zone gives no restart");
  assert.equal(sec.all().find((e) => e.className === "os-restart"), undefined);
});

test("level files: after an add or a remove, a zone that lets owners restart offers it, asked first", async () => {
  const fetch = fakeSite({ more: { owner_controls: ["restart"] } });
  const sec = part(await openEditors(fetch), "Level files");
  const offer = sec.all().find((e) => e.className === "os-restart");
  assert.equal(offer.hidden, true, "nothing to restart for yet");
  await pick(sec, fileOf("stars.lvz", 500));
  await sec.button("Add this file").click();
  await settle();
  assert.equal(offer.hidden, false);
  assert.match(sec.textContent, /Players get level files when the arena restarts\./);
  await sec.button("Restart arena now…").click();
  assert.equal(lastOp(fetch, "restart_arena"), undefined, "asked first");
  assert.match(sec.textContent, /Restart duel-pit now\? Everyone in it re-enters and the scores start over\./);
  await sec.button("Restart duel-pit").click();
  await settle();
  assert.deepEqual(lastOp(fetch, "restart_arena").args, { name: "duel-pit" });
  assert.match(sec.textContent, /duel-pit restarted\./);
  const rm = sec.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Remove walls.lvz");
  await rm.click();
  await settle();
  assert.equal(sec.button("Restart arena now…").disabled, false, "offered again after a remove");
});

test("level files: a refused restart is worded as a control op's", async () => {
  const fetch = fakeSite({ more: { owner_controls: ["restart"] }, refuse: { restart_arena: ["not_running"] } });
  const sec = part(await openEditors(fetch), "Level files");
  await pick(sec, fileOf("stars.lvz", 500));
  await sec.button("Add this file").click();
  await settle();
  await sec.button("Restart arena now…").click();
  await sec.button("Restart duel-pit").click();
  await settle();
  assert.match(sec.textContent, /The arena isn't running now, so there's nothing to restart\./);
});

test("level files: a file that can't be read leaves the part working", async () => {
  const fetch = fakeSite();
  const sec = part(await openEditors(fetch), "Level files");
  sec.classList.remove = () => {}; // the fake DOM's classList has add only
  await sec.fire("drop", { dataTransfer: { files: [{ name: "bad.lvz", size: 10, arrayBuffer: async () => { throw new Error("gone"); } }] } });
  await settle();
  assert.match(sec.textContent, /bad\.lvz couldn't be read or sent\. Try again\./);
  assert.equal(sec.button("Add this file").disabled, false);
  await sec.fire("drop", { dataTransfer: { files: [fileOf("good.lvz", 20)] } });
  await settle();
  assert.match(sec.textContent, /Added good\.lvz\./, "not stuck busy");
});

test("rights (website#501): the editors show the parts the arena's rights allow, of those the operator allows", async () => {
  // a moderator here: settings and the controls' restart and messages, no uploads
  const mod = { group: "pubmod", level: "mod", from: "staff", caps: new Set(["arena_settings", "arena_controls"]) };
  const box = await ownerEditors(fakeSite(), ZID, { rights: mod });
  await settle();
  assert.ok(part(box, "Settings"), "settings");
  assert.equal(part(box, "Map"), undefined, "no map");
  assert.equal(part(box, "Level files"), undefined, "no level files");
  // no settings either: the editors say nothing is on for them
  const none = { group: "default", level: "default", from: "zone", caps: new Set() };
  const empty = await ownerEditors(fakeSite(), ZID, { rights: none, parts: ["settings", "map", "files", "pack"] });
  assert.equal(part(empty, "Settings"), undefined);
  assert.equal(part(empty, "Map"), undefined);
});
