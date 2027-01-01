# Skins and name effects on your zone

Ship skins and name effects let players stand out without changing how the game plays. This page offers them on an Open SubSpace zone, and decides who may wear which.

## What players see

Everyone holding the pack sees skins on ships and effects round names. Classic players, and players without the pack, see the stock ships and plain names, and fly exactly as before. Players can always turn cosmetics off in their own game.

## 1. Get the pack

A skins pack holds the ship art; a name effects pack holds the effects. Make one in the pack creator, or use one from the [Packs](/packs/) page. Offer it on your arenas as `Optional` under `[Packs]`, as [Put a pack on your zone](packs-on-your-zone) explains: a cosmetic pack is always optional anyway.

## 2. Turn on the modules

In the zone's `modules.conf`, load `skins` for skins and `nameeffects` for name effects. Both need the `persist`, `grants` and `extension` modules loaded before them; skins need `shipvisual` too. The zone that comes with Open SubSpace has these lines, commented out: remove the `;` to load them.

## 3. List them in global.conf

In `global.conf`, `[Skins]` names the pack (`Pack = `) and lists each skin: which ships may wear it and its name, like `Skin1 = Warbird, Ember`. `[NameEffects]` names its pack and each effect, like `Effect1 = Flames`. The pack creator writes these lines for you: each skin and name effect there ends with **For the zone** and a **Copy** button.

## Who may wear what

Each skin or effect is for one of:

- anyone (`Free =`);
- staff: players in one of the zone's staff groups (`Staff =`);
- a squad: members of a squad you name, in `[SkinSquads]` or `[NameEffectSquads]`;
- earned: players the staff give it to. In the game, `?grant skin <name>:<skin>` gives one and `?revoke skin <name>:<skin>` takes it back (`name-effect` instead of `skin` for effects). `?grants <name>` lists what a player has.

## What players type

Players type `?skin` to list, wear and take off the skins they may, and `?nameeffect` for effects. Nothing else is needed: the zone tells every player's game who wears what.

The [ship visuals](spec:ship-visual) and [name effects](spec:name-effects) pages have the rules for the art.
