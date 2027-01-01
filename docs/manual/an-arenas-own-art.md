# Give an arena its own art

An arena can look like nowhere else: its own ships, weapons and effects, its own images on the screen and the map. This page covers the three ways to do it from your arena's **Look** tab on [My arenas](/my-arenas/).

## Level files

Level files (`.lvz`) are the classic way to add images to an arena: a logo on the map, a banner on the screen. Every player's game reads them, classic players included.

Under **Level files**, **Add a level file (.lvz)** puts one on the arena. The part says how many your zone allows, and how big each may be. A file with the same name as one already there replaces it. Players get a new or removed level file when the arena restarts.

To make or change one, **Open the LVZ studio here**: **Publish** puts it on the arena.

## The arena's armory

**This arena's armory** replaces the game's own graphics for everyone in the arena: each ship, bullets, bombs, explosions, the flag and more. For each one, pick an image from your Armory or a file (**File…**). It must be exactly that graphic's size, which the part shows beside it. When you're done, press the button that puts `armory.lvz` on your arena.

The armory is a level file, `armory.lvz`, so every player sees it, classic players included. It reaches players when the arena restarts. **Reset to stock** removes it.

## A graphics pack

Under **Graphics**, an arena can have one pack of its own: art and sounds, and no scripts. It must be a cosmetic pack (its manifest says `cosmetic = true`), so players can turn it off. Choose the zip under **A pack (.zip)**, and press **Use this pack**.

Make one in the pack creator, or find art others made on the [Foundry](/foundry/).

## Which to use

- For everyone, classic players included: level files or the armory.
- For players of Open SubSpace's own game, with sounds or effects the classic game can't draw: a graphics pack.

What your arena may change is up to your zone: if a part is missing, the zone's staff haven't allowed it.
