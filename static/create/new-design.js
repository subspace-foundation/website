// "Start a blank design" on the pack creator's start page: a small form that asks for the design's
// name and makes the pack id from it (kept free of the ids already in this browser) until the user
// types an id of their own. Pure checks are exported for the tests.

import { fieldProblems, idFromName, freeId } from "./manifest.js";
import { BLANK_DESIGN, openPack } from "./open.js";
import { newSkin } from "./skins-page.js";
import { buildPack } from "./core.js";
import { designerFiles } from "./design.js";

export const BLANK_DESCRIPTION = "Made in the Foundation pack creator.";

/**
 * The design a new pack starts with: blank, or for a cosmetic pack (how players look only, opening
 * on the Skins tab, with Name effects beside it) blank with one skin for the Warbird and a list for
 * name effects, empty until the author adds one.
 */
export function startingDesign(kind) {
  return kind === "cosmetic" ? { ...BLANK_DESIGN, cosmetic: true, skins: [newSkin(BLANK_DESIGN)], name_effects: [] } : BLANK_DESIGN;
}

/**
 * What the form's button makes: the new pack, built with the starting design for `kind` (null, or
 * "cosmetic") and the designer's runtime, at script API 2, opened as the start page opens a pack.
 * Returns { zip, report, editor }: `editor` is what the design editor opens with. A cosmetic pack
 * opens on the Skins tab, with its files as a copy, so the editor saves it at once: its first
 * skin's sheet and `cosmetic = true` are then in the pack. Throws the first build problem.
 */
export async function makeNewPack({ fields, kind = null, recipe = null, runtimeText }) {
  const meta = { ...fields, api_version: 2 };
  const built = await buildPack({ meta, files: designerFiles(startingDesign(kind), runtimeText) });
  if (!built.ok) throw new Error(built.problems[0].message);
  const report = await openPack(built.zip);
  const cosmetic = kind === "cosmetic";
  return {
    zip: built.zip, report,
    editor: { report, files: cosmetic ? [...report.files] : report.files, packId: meta.pack_id, recipe, ...(cosmetic ? { tab: "skins" } : {}) },
  };
}

/**
 * The manifest a blank design starts with, and the first problem in reading order (or null):
 * a missing name, then the spec's rules for the name and id, then an id another kept pack has.
 */
export function newDesignFields(name, packId, taken) {
  const meta = { pack_id: packId, version: "0.1.0", name, description: BLANK_DESCRIPTION, authors: [] };
  if (!name) return { meta, problem: "Give the design a name." };
  const rule = fieldProblems(meta).find((p) => p.where === "name" || p.where === "pack_id");
  if (rule) return { meta, problem: rule.message };
  if (taken.has(packId)) return { meta, problem: `Another pack in this browser is ${packId}: pick another id, or open that one.` };
  return { meta, problem: null };
}

/**
 * Wires the form. `$` finds page elements, `store` lists the kept packs, `make(meta)` makes the
 * design (and may throw: its message is shown on the form).
 */
export function createNewDesignForm({ $, store, make }) {
  let taken = new Set();
  let idTyped = false;

  async function ask() {
    taken = new Set((await store.list().catch(() => [])).map((r) => r.pack_id));
    idTyped = false;
    $("nd-name").value = "";
    $("nd-id").value = "";
    $("nd-msg").textContent = "";
    $("nd-form").hidden = false;
    $("new-design").setAttribute("aria-expanded", "true");
    $("nd-name").focus();
  }

  function close() {
    $("nd-form").hidden = true;
    $("new-design").setAttribute("aria-expanded", "false");
    $("new-cosmetic")?.setAttribute("aria-expanded", "false");
  }

  async function submit(ev) {
    ev?.preventDefault();
    const { meta, problem } = newDesignFields($("nd-name").value.trim(), $("nd-id").value.trim(), taken);
    $("nd-msg").textContent = problem ?? "";
    if (problem) return;
    $("nd-create").disabled = true;
    try {
      await make(meta);
      close();
    } catch (e) {
      $("nd-msg").textContent = `The design couldn't be made: ${e.message}`;
    } finally {
      $("nd-create").disabled = false;
    }
  }

  // The form is shared with the cosmetic start: from that one, this button switches it, not closes it.
  $("new-design").addEventListener("click", () => {
    if ($("nd-form").hidden) return ask();
    if ($("new-design").getAttribute("aria-expanded") === "true") close();
    else { $("new-design").setAttribute("aria-expanded", "true"); $("nd-name").focus(); }
    return undefined;
  });
  $("nd-name").addEventListener("input", () => {
    if (!idTyped) $("nd-id").value = $("nd-name").value.trim() ? freeId(idFromName($("nd-name").value), taken) : "";
    $("nd-msg").textContent = "";
  });
  $("nd-id").addEventListener("input", () => { idTyped = $("nd-id").value.trim() !== ""; $("nd-msg").textContent = ""; });
  $("nd-cancel").addEventListener("click", () => {
    const opener = $("new-cosmetic")?.getAttribute("aria-expanded") === "true" ? $("new-cosmetic") : $("new-design");
    close();
    opener.focus();
  });
  $("nd-form").addEventListener("submit", submit);

  return { ask, close, submit };
}
