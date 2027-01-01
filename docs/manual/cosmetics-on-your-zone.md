# Skins and name effects on your zone

Ship skins and name effects let players stand out without changing how the game plays. This page offers them on an Open SubSpace zone, and decides who may wear which.

## What players see

Everyone holding the pack sees skins on ships and effects round names. Classic players, and players without the pack, see the stock ships and plain names, and fly exactly as before. Players can always turn cosmetics off in their own game.

## 1. Get the packs

- Name effects: the Name Effects pack (`foundation.name-fx`) on the [Packs](/packs/) page draws six: flames, sparkles, smoke, electric arcs, frost, and stars in orbit.
- Skins: a skins pack holds ship art, one sheet for each skin. The [Ship Lab](/create/lab/) makes one, as [your first pack](first-pack) shows.

Put each pack on your zone as [Put a pack on your zone](packs-on-your-zone) explains: in the packs folder, in `global.conf`'s `[Packs]`, and in the `[Packs]` of each arena that should have it. List each as `Optional`. The Ship Lab's pack isn't marked cosmetic, so as `Required` it would turn away every player without it.

## 2. Turn on the modules

The zone's `modules.conf` has three lines for this, commented out: `grants`, `skins` and `nameeffects`. Remove the `;` in front of `grants`, and of `skins`, `nameeffects` or both. They need `persist`, `extension` and (for skins) `shipvisual`, which the zone that comes with Open SubSpace already loads.

## 3. List them in global.conf

In `global.conf`, `[Skins]` names the skins pack and each skin: which ships may wear it, and its name. The number after `Skin` is the skin's sheet id in the pack.

```ini
[Skins]
Pack = ships.blue-fleet
Skin1 = Warbird, Blue fleet
Free = 1
```

`[NameEffects]` names the effects pack and each effect. The number is the effect's id in the pack: Name Effects draws 1 flames, 2 sparkles, 3 smoke, 4 electric, 5 frost and 6 orbit.

```ini
[NameEffects]
Pack = foundation.name-fx
Effect1 = Flames
Effect2 = Sparkles
Free = 2
Staff = 1
```

The zone's own `global.conf` has both sections, with each setting explained and commented out.

## 4. Restart the zone

The zone reads these settings only when it starts, so `?reloadconf` doesn't apply them. Restart the zone after changing `modules.conf`, `[Skins]` or `[NameEffects]`.

## Who may wear what

Each skin or effect is for some of:

- anyone: list its id in `Free`;
- staff, players in one of the zone's staff groups: list it in `Staff`;
- a squad: name the squad and its ids in `[SkinSquads]` or `[NameEffectSquads]`, like `Vanguard = 1`;
- players the staff give it to. In the game, `?grant skin <name>:<skin>` gives one and `?revoke skin <name>:<skin>` takes it back (`name-effect` instead of `skin` for effects). `?grants <name>` lists what a player has.

A grant takes effect straight away. A change to `Free`, `Staff`, `[SkinSquads]` or `[NameEffectSquads]` needs a restart, like the rest of these settings.

## What players type

Players type `?skin` to list, wear and take off the skins they may, and `?nameeffect` for effects. Nothing else is needed: the zone tells every player's game who wears what.

The [ship visuals](spec:ship-visual) and [name effects](spec:name-effects) pages have the rules for the art.
