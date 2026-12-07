// File names for downloaded maps: the picked file's name without ".lvl", reduced to characters every
// zone's file system keeps (letters, digits, "-" and "_"), at most 11 long. The classic protocol's map
// packet holds the file name in 16 bytes, ".lvl" and the closing zero included, so a longer name is cut
// off in game. An empty or odd name becomes "map".
export const MAX_MAP_NAME = 11;

export function mapName(fileName) {
  const base = String(fileName || "").replace(/^.*[\\/]/, "").replace(/\.lvl$/i, "");
  const safe = base.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+/, "").slice(0, MAX_MAP_NAME).replace(/-+$/, "");
  return safe || "map";
}
