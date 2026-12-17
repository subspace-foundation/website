// The owner walkthrough's browser half: a test account goes through the Hub's own pages in headless
// Chrome, against the local site service and zone that walkthrough.sh starts. Each step prints
// "ok <step>: <what it saw>" or "FAIL <step>: <why>" and the run stops at the first failure,
// leaving a screenshot and the page's text in the work directory.
//
//   node drive.mjs --hub http://localhost:8490 --work DIR --chrome PATH --name NAME --password PW
//                  --arena NAME --bind-cmd 'CMD'   (run with the bind code as $CODE, to type ?link)
//                  [--look]   (then add the look fixture, example.look-race, and change its look)
//
// It writes DIR/drive.json with what later checks need (zone id, arena, the settings it chose).

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { launch } from "./cdp.mjs";

const { values: a } = parseArgs({
  options: {
    hub: { type: "string" }, work: { type: "string" }, chrome: { type: "string" },
    name: { type: "string" }, password: { type: "string" }, arena: { type: "string" },
    "bind-cmd": { type: "string" }, layout: { type: "string", default: "big-score" },
    only: { type: "string", default: "" },
    look: { type: "boolean", default: false },
  },
});

const out = { arena: a.arena, layout: a.layout };
const save = () => writeFileSync(join(a.work, "drive.json"), JSON.stringify(out, null, 2));
const b = await launch(a.chrome);
let step = "start";

async function fail(why) {
  console.log(`FAIL ${step}: ${why}`);
  try {
    await b.screenshot(join(a.work, `fail-${step}.png`), writeFileSync);
    const text = await b.eval(() => `${location.href}\n\n${document.body.innerText}`);
    writeFileSync(join(a.work, `fail-${step}.txt`), `${text}\n\n--- console\n${b.console.join("\n")}\n`);
    console.log(`     page: ${join(a.work, `fail-${step}.txt`)} and .png`);
  } catch { /* the browser is gone */ }
  await b.close();
  process.exit(1);
}

async function run(name, fn) {
  step = name;
  try {
    const said = await fn();
    console.log(`ok   ${name}${said ? `: ${said}` : ""}`);
    save();
  } catch (e) {
    await fail(e.message);
  }
}

const hub = a.hub;

// 1. Sign up (no email: active at once, signed in), as a new owner would.
await run("sign-up", async () => {
  await b.goto(`${hub}/sign-up/`);
  await b.type("#sign-up-name", a.name);
  await b.click("#sign-up-mode-none");
  await b.type("#sign-up-password", a.password);
  await b.click("button[type=submit]", "Create account");
  await b.until(() => fetch("/api/me").then((r) => r.ok), [], "the account to be signed in");
  return `signed in as ${a.name}`;
});

// 2. Bind the player: My zones gives a bind code, and the pilot types ?link <code> in the zone.
await run("bind", async () => {
  await b.goto(`${hub}/zones/`);
  await b.click("button[data-code=bind]");
  await b.waitFor("#code-bind .mz-code");
  const code = (await b.texts("#code-bind .mz-code"))[0];
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error(`the bind code reads "${code}"`);
  const said = execFileSync("sh", ["-c", a["bind-cmd"]], { env: { ...process.env, CODE: code }, encoding: "utf8" });
  out.bindLog = said.trim().split("\n").slice(-3);
  await b.goto(`${hub}/zones/`);
  await b.waitFor("#zones-list li", "", 20000);
  const rows = await b.texts("#zones-list li");
  out.zoneRow = rows[0];
  return `code ${code} typed in game; My zones lists: ${rows[0].slice(0, 80)}`;
});

// 3. Claim an arena: the zone's Arena requests tab on My zones, Start an arena (the zone's Mode is auto).
await run("claim-arena", async () => {
  out.zone = await b.eval(() => fetch("/api/me/zones").then((r) => r.json()).then((d) => d.zones[0].zone_id));
  await b.goto(`${hub}/zones/#zone=${out.zone}&tab=requests`);
  await b.type(".ar-form .ar-name", a.arena);
  await b.type(".ar-form input:not(.ar-name)", "Owner walkthrough test arena");
  await b.click(".ar-form button[type=submit]");
  // At the zone's limit (PerPlayer 1 here) the form gives way to a line saying so, and the answer
  // stays beside that line (as a status): so look for it anywhere on the tab, not in the form.
  await b.waitFor("[role=alert], [role=status]", "is open", 60000);
  return (await b.texts("[role=alert], [role=status]")).find((t) => t.includes("is open"));
});

// The arena's own page, on My arenas (the editors moved there from My zones): a tab of it.
const editor = (tab) => `${hub}/my-arenas/#zone=${out.zone}&arena=${a.arena}&tab=${tab}`;
const pageText = () => b.eval(() => document.body.innerText);

// 4. Team spawns, on the arena's All settings tab on My arenas: pick a team, drag on the map, Save, Apply.
await run("spawns", async () => {
  await b.goto(editor("settings"));
  await b.waitFor(".sp-canvas", "", 30000);
  for (const [team, at] of [["Team 0", [0.30, 0.30]], ["Team 1", [0.70, 0.70]]]) {
    await b.click(".sp-team", team);
    await b.drag(".sp-canvas", at, [at[0] + 0.01, at[1] + 0.01]);
  }
  out.spawns = {};
  for (const k of ["Team0-X", "Team0-Y", "Team0-Radius", "Team1-X", "Team1-Y", "Team1-Radius"]) {
    out.spawns[k] = await b.eval((key) => {
      const lab = [...document.querySelectorAll("label")].find((l) => l.textContent.trim() === `Spawn:${key}`);
      const inp = lab && (document.getElementById(lab.htmlFor) || lab.parentElement.querySelector("input"));
      return inp ? inp.value : null;
    }, k);
  }
  if (!out.spawns["Team0-X"] || !out.spawns["Team1-X"]) throw new Error(`dragging on the spawn map filled no boxes: ${JSON.stringify(out.spawns)}`);
  await b.click("button.btn-primary", "Review and apply");
  await b.click("button.btn-primary", "Apply");
  await b.until(() => /Saved \d+ setting/.test(document.body.innerText), [], "Saved N settings", 30000);
  return `Team 0 at ${out.spawns["Team0-X"]},${out.spawns["Team0-Y"]} r${out.spawns["Team0-Radius"]}; Team 1 at ${out.spawns["Team1-X"]},${out.spawns["Team1-Y"]}; saved`;
});

// 5. The arena's Game mode tab on My arenas: the catalogue loads and the wizard asks how to go.
await run("catalogue", async () => {
  await b.goto(editor("mode"));
  const seen = await b.until(() => {
    const t = document.body.innerText;
    if (t.includes("First time adding a game mode?")) return "wizard";
    if (t.includes("The catalogue could not be read")) return "no-catalogue";
    return "";
  }, [], "the Bundles part", 30000);
  if (seen === "no-catalogue") {
    const why = await b.eval((z) => fetch(`/api/me/zones/${z}/catalogue`).then((r) => r.json()), out.zone);
    const code = why.error && (why.error.zone_code || why.error.code);
    throw new Error(`"The catalogue could not be read" (${code})${code === "owner_route_removed" ? " - known: site-service catalogue doesn't accept the zone's owner_route_removed (draft S1)" : ""}`);
  }
  return "the wizard is offered";
});

// 6. The wizard on one page: Capture the flag, the HUD layout, both bases dragged on the map.
await run("wizard", async () => {
  await b.click(".mw-how-btn", "No");
  await b.click(".mw-card", "Capture the flag");
  await b.waitFor("input[type=radio][value=big-score]");
  await b.click(`input[type=radio][value="${a.layout}"]`);
  await b.drag(".mw-body .of-canvas", [0.40, 0.40], [0.45, 0.45]);
  await b.eval(() => document.querySelector("#mw-foundation-ctf-map-BaseB").focus());
  await b.drag(".mw-body .of-canvas", [0.55, 0.55], [0.60, 0.60]);
  out.baseA = await b.value("#mw-foundation-ctf-map-BaseA");
  out.baseB = await b.value("#mw-foundation-ctf-map-BaseB");
  if (!/^rect:\d+,\d+,\d+,\d+$/.test(out.baseA || "") || !/^rect:\d+,\d+,\d+,\d+$/.test(out.baseB || "")) throw new Error(`the bases read "${out.baseA}" and "${out.baseB}"`);
  return `layout ${a.layout}; BaseA ${out.baseA}, BaseB ${out.baseB}`;
});

// 7. Review: the summary says what will be set.
await run("review", async () => {
  await b.click(".mw-body button.btn-primary", "Review");
  await b.waitFor(".mw-body button.btn-primary", "Install");
  const t = await pageText();
  const words = { classic: "Classic", minimal: "Minimal", "big-score": "Big score" }[a.layout];
  if (!t.includes(`Layout: ${words}`)) throw new Error(`the review doesn't say "Layout: ${words}"`);
  if (!/Base of the first team: a rectangle/.test(t) || !/Base of the second team: a rectangle/.test(t)) throw new Error("the review doesn't list both bases");
  return `"Layout: ${words}" and both bases listed`;
});

// 8. Install, and the arena lists the mode with the layout in use.
await run("install", async () => {
  await b.click(".mw-body button.btn-primary", "Install");
  const said = await b.until(() => {
    const t = document.body.innerText;
    if (/Added Capture the flag to/.test(t)) return "ok";
    const m = /The zone said: [^\n]+|The zone does not have what this feature needs\.|The feature did not start[^\n]*/.exec(t);
    return m ? m[0] : "";
  }, [], "the install to finish", 200000);
  if (said !== "ok") {
    let hint = "";
    if (/features module is not loaded/.test(said)) hint = " - known: the zone has no `features` module (drafts O1, D1)";
    if (/answered 404/.test(said)) hint = " - the catalogue's bundle isn't on the public site yet (the Hub isn't deployed), and a local zone fetches bundles only from there (draft E1); --catalogue public tries what is published";
    if (/does not have what this feature needs/.test(said)) {
      const r = await b.eval((z, arena, layout) => fetch(`/api/me/zones/${z}/ops`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "install_arena_feature", args: { name: arena, id: "foundation.ctf", version: "0.2.0", settings: { layout } } }) }).then((x) => x.json()), out.zone, a.arena, a.layout);
      const u = r.error && r.error.detail && r.error.detail.unmet ? r.error.detail.unmet : [];
      hint = ` - the zone's reasons, which the page doesn't show (draft W1): ${JSON.stringify(u)}`;
      if (u.some((x) => x.kind === "module_taken")) hint += "; known: --init-zone's example module takes the id (draft O2)";
    }
    throw new Error(`${said}${hint}`);
  }
  return "Added Capture the flag; the arena lists it";
});

// 9. With --look (the look fixture is in the catalogue and on OwnerList): the owner adds Look race
// from the same tab, then opens its Look editor, changes Team 1's colour and the banner style, and
// applies. walkthrough.sh then checks the zone's store and what the real client resolves.
const LOOK = { name: "Look race", team0: "#FF2E88", banner: "neon", team1: "#4AA8F5" };
if (a.look) {
  await run("look-add", async () => {
    await b.goto(editor("mode"));
    await b.click(`button[aria-label="Add ${LOOK.name}"]`, "", 30000);
    // The wizard asks how to go first, as for Capture the flag: all on one page. Then past the
    // bundle's settings (none here) to the review, and Install.
    await b.click(".mw-how-btn", "No");
    const said = await b.until(() => {
      const t = document.body.innerText;
      if (/Added Look race to/.test(t)) return "ok";
      const m = /The zone said: [^\n]+|The zone does not have what this feature needs\.|The feature did not start[^\n]*/.exec(t);
      if (m) return m[0];
      const btn = [...document.querySelectorAll(".mw-body button.btn-primary")]
        .find((x) => !x.disabled && x.getClientRects().length > 0 && /^(Next|Review|Install)\b/.test(x.textContent.trim()));
      if (btn && !btn.dataset.e2eClicked) { btn.dataset.e2eClicked = "1"; btn.click(); }
      return "";
    }, [], "Look race to be added", 200000);
    if (said !== "ok") throw new Error(said);
    return `Added ${LOOK.name}; the arena lists it`;
  });

  await run("look", async () => {
    await b.click(`button[aria-label="Look of ${LOOK.name}"]`, "", 30000);
    await b.waitFor('[id$="-team_colors-t0"]', "", 20000);
    await b.type('[id$="-team_colors-t0"]', LOOK.team0);
    await b.click(`.lk-cards input[type=radio][value="${LOOK.banner}"]`);
    await b.click("button.btn-primary", "Save…");
    await b.waitFor(".lk-review button.btn-primary", "Apply");
    const lines = await b.texts(".lk-review .lk-lines li");
    if (!lines.some((l) => l.includes(LOOK.team0)) || !lines.some((l) => /neon/i.test(l))) {
      throw new Error(`the review doesn't list both changes: ${JSON.stringify(lines)}`);
    }
    await b.click(".lk-review button.btn-primary", "Apply");
    await b.until(() => /Applied\. Players in the arena see the new look now\./.test(document.body.innerText)
      || (/The zone said: [^\n]+/.exec(document.body.innerText) || [""])[0], [], "the look to be applied", 30000)
      .then((r) => { if (r !== true && typeof r === "string" && r) throw new Error(r); });
    out.look = { team_colors: `${LOOK.team0};${LOOK.team1}`, banner: LOOK.banner };
    return `review: ${lines.join(" | ")}; applied`;
  });
}

save();
await b.close();
