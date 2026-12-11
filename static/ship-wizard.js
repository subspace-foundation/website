/* The ship wizard in the arena's Settings editor (owner-settings.js): for each ship whose settings
   the zone lets owners change, a role (gunner, bomber, sniper, tank, scout, support), a pace and
   how many items, turned into values for those settings. Every value is worked out inside the
   setting's own range from owner_settings (min + level × (max − min), rounded), so the wizard never
   produces a value the zone would refuse; settings the zone doesn't list are left alone. It fills
   the editor's boxes and lists what each choice changed; every value stays editable, and nothing
   is sent until the owner saves and applies. Text goes in with textContent only. */

export const SHIPS = ["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"];

/** The ship (0–7) a settings section is for: its name, or Ship1 to Ship8; -1 for any other. */
export function shipOf(section) {
  const s = String(section ?? "");
  const i = SHIPS.findIndex((n) => n.toLowerCase() === s.toLowerCase());
  if (i >= 0) return i;
  const m = /^ship([1-8])$/i.exec(s);
  return m ? Number(m[1]) - 1 : -1;
}

/** Each role: a level from 0 (the setting's min) to 1 (its max) for the settings it shapes, and how
    it moves the pace. A delay or a cost is "less is more": a gunner's low BulletFireDelay fires fast. */
export const ROLES = [
  { id: "gunner", name: "Gunner", hint: "Fast, frequent guns; few bombs.", pace: 0,
    levels: { BulletSpeed: 0.8, BulletFireDelay: 0.2, BulletFireEnergy: 0.3, InitialGuns: 0.75, MaxGuns: 0.75, InitialBombs: 0.25, MaxBombs: 0.25 } },
  { id: "bomber", name: "Bomber", hint: "Strong bombs; guns as a sideline.", pace: -0.1,
    levels: { BombSpeed: 0.6, BombFireDelay: 0.3, BombFireEnergy: 0.4, InitialBombs: 0.75, MaxBombs: 0.75, InitialGuns: 0.25, MaxGuns: 0.5 } },
  { id: "sniper", name: "Sniper", hint: "The fastest bullets, fired slowly.", pace: 0,
    levels: { BulletSpeed: 1, BulletFireDelay: 0.6, BulletFireEnergy: 0.6, InitialGuns: 0.5, MaxGuns: 0.75, InitialBombs: 0, MaxBombs: 0.25 } },
  { id: "tank", name: "Tank", hint: "Lots of energy, slower to move.", pace: -0.2,
    levels: { InitialEnergy: 0.9, MaximumEnergy: 0.9, InitialRecharge: 0.5, MaximumRecharge: 0.6 } },
  { id: "scout", name: "Scout", hint: "Quick and nimble, little energy.", pace: 0.2,
    levels: { InitialEnergy: 0.3, MaximumEnergy: 0.4, InitialRecharge: 0.7, MaximumRecharge: 0.7 } },
  { id: "support", name: "Support", hint: "Repels, bursts, decoys and portals for the team.", pace: 0,
    levels: { InitialRepel: 0.6, InitialBurst: 0.5, InitialDecoy: 0.6, InitialPortal: 0.5 } },
];
export const PACES = [{ id: "slow", name: "Slow", level: 0.3 }, { id: "normal", name: "Normal", level: 0.5 }, { id: "fast", name: "Fast", level: 0.8 }];
export const ITEMS = [{ id: "none", name: "None", level: 0 }, { id: "few", name: "A few", level: 0.3 }, { id: "plenty", name: "Plenty", level: 0.8 }];
/** The settings a pace sets, and those items set. */
const PACE_KEYS = ["InitialSpeed", "MaximumSpeed", "InitialThrust", "MaximumThrust", "InitialRotation", "MaximumRotation"];
const ITEM_KEYS = ["InitialRepel", "InitialBurst", "InitialDecoy", "InitialThor", "InitialBrick", "InitialRocket", "InitialPortal"];

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** A value at `level` (0–1) of an int setting's range: always a whole number from min to max. */
export function valueAt(type, level) {
  const v = Math.round(type.min + clamp01(level) * (type.max - type.min));
  return String(Math.max(type.min, Math.min(type.max, v)));
}

/** The changes a ship's choices make: [{section, key, value, why}] for the int settings of that
    ship in `settings` that the choices shape. choice: { role, pace, items }, each an id or "". */
export function shipChanges(settings, ship, choice) {
  const role = ROLES.find((r) => r.id === choice.role);
  const pace = PACES.find((p) => p.id === choice.pace);
  const items = ITEMS.find((p) => p.id === choice.items);
  const out = [];
  for (const s of settings) {
    if (shipOf(s.section) !== ship || !s.type || s.type.type !== "int") continue;
    const key = String(s.key).toLowerCase();
    const has = (keys) => keys.find((k) => k.toLowerCase() === key);
    let level = null, why = [];
    if (role) {
      const k = Object.keys(role.levels).find((x) => x.toLowerCase() === key);
      if (k !== undefined) { level = role.levels[k]; why.push(role.name); }
    }
    if (has(PACE_KEYS) && (pace || (role && role.pace))) {
      level = clamp01((pace ? pace.level : 0.5) + (role ? role.pace : 0));
      why = [pace ? `${pace.name} pace` : "", role && role.pace ? role.name : ""].filter(Boolean);
    }
    if (has(ITEM_KEYS) && items) {
      level = Math.max(items.level, level ?? 0);
      why.push(`${items.name} items`);
    }
    if (level === null) continue;
    out.push({ section: s.section, key: s.key, value: valueAt(s.type, level), why: why.join(", ") });
  }
  return out;
}

/** The ships the zone lets owners shape with the wizard: [{ship, name}] with at least one int
    setting the wizard knows. */
export function wizardShips(settings) {
  const known = new Set([...ROLES.flatMap((r) => Object.keys(r.levels)), ...PACE_KEYS, ...ITEM_KEYS].map((k) => k.toLowerCase()));
  const ships = new Set();
  for (const s of settings) {
    const i = shipOf(s.section);
    if (i >= 0 && s.type && s.type.type === "int" && known.has(String(s.key).toLowerCase())) ships.add(i);
  }
  return [...ships].sort((a, b) => a - b).map((ship) => ({ ship, name: SHIPS[ship] }));
}

/** The wizard's box, a panel at the top of the Ships group, its ships side by side when there is
    room. ctx: { el, id, button, editor: { set(section, key, v) } }. */
export function shipWizard(settings, ctx) {
  const { el, id, button, editor } = ctx;
  const box = el("div", "sw");
  const ships = wizardShips(settings);
  box.append(el("p", "sw-title", "Ship wizard"));
  if (!ships.length) {
    box.append(el("p", "hint", "None of the ship settings this zone lists are ones the wizard shapes, so set them below."));
    return box;
  }
  box.append(el("p", "hint", "Pick a role, a pace and items for a ship, then Fill in. The wizard only fills the boxes below, within the zone's limits; change any value before you apply."));
  const list = el("div", "sw-rows");
  box.append(list);
  const select = (label, opts) => {
    const s = el("select", "input");
    s.id = id("sw");
    s.setAttribute("aria-label", label);
    for (const [v, words] of opts) { const o = el("option", "", words); o.value = v; s.append(o); }
    return s;
  };
  const rows = ships.map(({ ship, name }) => {
    const row = el("div", "sw-row");
    row.dataset.ship = name.toLowerCase();
    const role = select(`${name}: role`, [["", "Keep as it is"], ...ROLES.map((r) => [r.id, r.name])]);
    const pace = select(`${name}: pace`, [["", "Pace as it is"], ...PACES.map((p) => [p.id, `${p.name} pace`])]);
    const items = select(`${name}: items`, [["", "Items as they are"], ...ITEMS.map((p) => [p.id, `${p.name} items`])]);
    row.append(el("span", "sw-ship", name), role, pace, items);
    list.append(row);
    return { ship, name, role, pace, items };
  });
  const fill = button("Fill in the ship settings");
  const out = el("ul", "sw-out");
  out.setAttribute("role", "status");
  fill.addEventListener("click", () => {
    out.replaceChildren();
    let n = 0;
    for (const r of rows) {
      const changes = shipChanges(settings, r.ship, { role: r.role.value, pace: r.pace.value, items: r.items.value });
      for (const c of changes) {
        const s = settings.find((x) => x.section === c.section && x.key === c.key);
        const from = s && s.value != null && s.value !== "" ? s.value : "default";
        editor.set(c.section, c.key, c.value);
        out.append(el("li", "", `${r.name} ${c.key}: ${from} → ${c.value} (${c.why})`));
        n++;
      }
    }
    if (!n) out.append(el("li", "hint", "Choose a role, pace or items for a ship first."));
  });
  box.append(fill, out);
  return box;
}
