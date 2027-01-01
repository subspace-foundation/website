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
export const SOLO = "The stage started in the Solo scene, which has no other ship: reload the page, and the stage starts in Pair.";

/** The sentence for what the last send said, or "" when it went. */
export function sendText(how) {
  switch (how) {
    case "unsupported": return "This build of the client can't try skins: it has no try_skin. The turning preview above shows the skin.";
    case "refused": return "The client didn't take these skins.";
    case "other": return "The stage runs another pack, so the skins wait until it runs this one.";
    case null: return "The live client isn't running this pack: set the stage to Live client in the Design tab, and the skins go to it.";
    default: return "";
  }
}

/**
 * The tried skins, for the open pack (`packId()`), and their sends: `send(json)` answers as the
 * stage's trySkin does ("sent", "unsupported", "refused", "other", or null while no client runs).
 * `skins()` is the design's skins now, `scene()` the scene the client started in (null before it
 * did). Another pack's id starts with nothing tried.
 */
export function createTrySkin({ send, packId, skins, scene = () => null }) {
  let tried = { me: null, other: null };
  let forPack = null;
  let how = undefined; // what the last send said; undefined before the first

  function load() {
    const id = packId();
    if (id !== forPack) { forPack = id; tried = { me: null, other: null }; how = undefined; }
  }

  /** Sends the tried skins. Also with nothing tried, once something was: {} takes them off. */
  function apply() {
    load();
    how = send(skinsToSend(tried, skins()).json);
    return how;
  }

  return {
    parts: PARTS,
    /** Puts skin `skin` on ship `ship` of `part` ("me" or "other") and sends the tried skins. */
    tryOn(part, skin, ship) {
      load();
      if (!partOf(part)) throw new Error(`no part ${part}`);
      tried = { ...tried, [part]: { skin, ship } };
      return apply();
    },
    /** Takes every tried skin off. */
    takeOff() { load(); tried = { me: null, other: null }; return apply(); },
    /** Sends the tried skins again, if any: after the pack reloads or the client starts. */
    again() {
      load();
      if (!tried.me && !tried.other) return undefined;
      return apply();
    },
    /** The pack's id changed (the Details panel): its tried skins move with it. */
    moved(from, to) { if (forPack === from) forPack = to; },
    /** The line the Skins tab shows: what is tried, then what the last send said. */
    text() {
      load();
      const list = skins();
      const alone = tried.other && how === "sent" && scene() === "solo" ? SOLO : "";
      return [triedText(tried, list), how === undefined ? "" : sendText(how), alone].filter(Boolean).join(" ");
    },
    get tried() { load(); return tried; },
    get how() { load(); return how; },
  };
}
