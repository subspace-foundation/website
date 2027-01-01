// "Try on the stage" (website#606): the Skins tab puts one of the design's skins on a ship of the
// live stage, through the client's preview export try_skin(json), which draws it as a zone's
// SHIP_VISUAL is (spec page ship-visual): a sheet that isn't a skin for that ship, or not a usable
// sheet, is drawn stock, as in a zone. Two ships can wear one: the author's own, and the "pair"
// scene's second ship. Nothing is sent anywhere, and nothing is written into the pack; the tried
// skins last until another pack opens.
//
//   PARTS                        the ships a skin can be tried on: yours and the other one
//   sceneFor(chosen, canTry)     the scene the stage starts in: "pair" only with try_skin
//   skinsToSend(tried, skins)    { json, gone }: what try_skin gets, and the parts whose skin is gone
//   triedText(tried, skins)      what the Skins tab says is on the stage
//   createTrySkin({ ... })       the tried skins and their sends
//   tryThenShow(sendNow, { ... }) a try from the Skins tab: send, save, show the stage
//
// The stage runs the pack as last saved, so a skin is tried from its sheet in that save.

import { SHIPS } from "./ships.js";
import { shipsOf } from "./skins-page.js";

export const PARTS = [
  { id: "me", label: "Your ship" },
  { id: "other", label: "The other ship" },
];

/** The scene the stage starts in: `chosen`, but "solo" for a client without try_skin (it refuses "pair"). */
export function sceneFor(chosen, canTry) {
  return chosen === "pair" && !canTry ? "solo" : chosen || "solo";
}

const partOf = (id) => PARTS.find((p) => p.id === id);

/**
 * What try_skin gets for `tried` ({ me, other }, each { skin, ship } or null): each part as
 * { ship, sheet } (a skin's id is its [[ship_sheet]] id). A part whose skin the design no longer
 * has, or no longer writes (no ship picked), is left out and named in `gone`. A ship the skin no
 * longer lists is still sent: the client draws it stock, as a zone would.
 */
export function skinsToSend(tried, skins) {
  const json = {}, gone = [];
  for (const { id } of PARTS) {
    const t = tried?.[id];
    if (!t) continue;
    const skin = skins.find((s) => s.id === t.skin);
    if (!skin || !shipsOf(skin).length) { gone.push(id); continue; }
    json[id] = { ship: t.ship, sheet: t.skin };
  }
  return { json, gone };
}

/** What the Skins tab says is on the stage, in one line: "" when nothing is tried. */
export function triedText(tried, skins) {
  const parts = [];
  for (const { id, label } of PARTS) {
    const t = tried?.[id];
    if (!t) continue;
    const skin = skins.find((s) => s.id === t.skin);
    const ship = SHIPS[t.ship] ?? `ship ${t.ship}`;
    if (!skin || !shipsOf(skin).length) parts.push(`${label}: sheet ${t.skin} isn't a skin the pack writes now, so nothing is tried on it.`);
    else if (!shipsOf(skin).includes(t.ship)) parts.push(`${label}: ${skin.name || `Skin ${skin.id}`} on the ${ship}, which it no longer lists, so the ${ship} is drawn stock.`);
    else parts.push(`${label}: ${skin.name || `Skin ${skin.id}`} on the ${ship}.`);
  }
  return parts.join(" ");
}

/** Said when the other ship has a skin but the client started in "solo", which has no other ship. */
export const SOLO = "The stage started in the Solo scene, which has no other ship: choose Pair under Scene in the Design tab and reload the page.";

/** Said, with the Try controls off, when the client has loaded and has no try_skin. */
export const NO_HOOK = "This build of the client can't try skins: it has no try_skin. The turning preview above shows the skin.";

/** Said, with the Try controls off, when the live client can't run here: `why` says why. */
export const cantRun = (why) => `The live client can't run here, so skins can't be tried on it. ${why}`;

/** The sentence for what the last send said, or "" when it went. */
export function sendText(how) {
  switch (how) {
    case "unsupported": return NO_HOOK;
    case "refused": return "The client didn't take these skins.";
    case "other": return "The stage runs another pack (the client runs one a page), so these skins aren't on it. Tried skins are forgotten when the page reloads or another pack opens.";
    case null: return "The live client isn't running this pack yet: set the stage to Live client in the Design tab, and the skins go to it once it runs.";
    default: return "";
  }
}

/**
 * The tried skins, for the open pack (`packId()`), and their sends: `send(json)` answers as the
 * stage's trySkin does ("sent", "unsupported", "refused", "other", or null while no client runs).
 * `skins()` is the design's skins now, `scene()` the scene the client started in (null before it
 * did). `blocked()` is null, or the sentence saying why no skin can be tried (NO_HOOK, cantRun):
 * then nothing is recorded or sent, and the line says only that. Another pack's id starts with
 * nothing tried.
 */
export function createTrySkin({ send, packId, skins, scene = () => null, blocked = () => null }) {
  const none = () => ({ me: null, other: null });
  let tried = none();
  let forPack = null;
  let how = undefined; // what the last send said; undefined before the first

  function load() {
    const id = packId();
    if (id !== forPack) { forPack = id; tried = none(); how = undefined; }
    // Nothing tried while trying can't work (tried before the client had loaded, say).
    if (blocked() && (tried.me || tried.other)) { tried = none(); how = undefined; }
  }

  /** Sends the tried skins. Also with nothing tried, once something was: {} takes them off. */
  function apply() {
    load();
    how = send(skinsToSend(tried, skins()).json);
    return how;
  }

  const anything = () => !!(tried.me || tried.other);

  return {
    parts: PARTS,
    /** Puts skin `skin` on ship `ship` of `part` ("me" or "other") and sends the tried skins; "blocked", recording nothing, when it can't. */
    tryOn(part, skin, ship) {
      load();
      if (!partOf(part)) throw new Error(`no part ${part}`);
      if (blocked()) return "blocked";
      tried = { ...tried, [part]: { skin, ship } };
      return apply();
    },
    /** Takes every tried skin off. */
    takeOff() {
      load();
      if (blocked()) return "blocked";
      tried = none();
      return apply();
    },
    /** Sends the tried skins again, if any: after the pack reloads or the client starts. */
    again() {
      load();
      if (!anything() || blocked()) return undefined;
      return apply();
    },
    /**
     * The open pack is closing (another opens): its skins come off the client ({} while this pack
     * is still the open one, so the send reaches the client running it), and nothing is tried.
     */
    closing() {
      load();
      if (!anything()) return undefined;
      tried = none();
      const sent = apply();
      how = undefined; // nothing tried now, so nothing to say about the last send
      return sent;
    },
    /** The pack's id changed (the Details panel): its tried skins move with it. */
    moved(from, to) { if (forPack === from) forPack = to; },
    /** Whether a skin can be tried now (the controls are on). */
    get usable() { return !blocked(); },
    /** The line the Skins tab shows: why nothing can be tried; or what is tried, then what the last send said. */
    text() {
      load();
      const why = blocked();
      if (why) return why;
      const list = skins();
      const alone = tried.other && how === "sent" && scene() === "solo" ? SOLO : "";
      return [triedText(tried, list), how === undefined ? "" : sendText(how), alone].filter(Boolean).join(" ");
    },
    get tried() { load(); return tried; },
    get how() { load(); return how; },
  };
}

/**
 * A try from the Skins tab: `sendNow()` puts the skin on the stage; `save()` saves the pack, whose
 * reload sends the tried skins again from the art as it is now (a skin is tried from its sheet as
 * saved); and `show()` shows the stage, once the skin went. Resolves to what the send said, once
 * the save is done.
 */
export async function tryThenShow(sendNow, { save, show }) {
  const how = sendNow();
  const saved = save();
  if (how === "sent") show();
  await saved;
  return how;
}
