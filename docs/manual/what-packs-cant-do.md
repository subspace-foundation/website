# What packs can't do to your players

Before you put someone else's pack on your zone, you'll want to know what it could do. This page sets out the protections every player's game keeps, whatever the pack, and the few choices that are yours.

## What the game guarantees

- A pack only sees what the player sees. It can read what's on the player's screen and radar, and nothing the game hides. [What packs can and can't do](what-packs-can-do) has the full list.
- A pack runs in a sandbox. Its scripts can't reach the player's files, the network or other programs. The game limits how much time, memory and sound each pack uses, and stops a pack that goes past them, without stopping the game. The [Lua sandbox](spec:lua-sandbox) page has the limits.
- A pack is checked before it runs. The game checks that it's exactly the pack your zone listed, byte for byte, and that it follows the pack format. One that fails is left out, and the player is told why.
- A pack talks only to its own zone. It can send and receive messages through the zone that gave it, and nowhere else.

## Signed bundles

Bundles, which add modules to your server, are signed by their publisher. Your zone installs only bundles signed by a key it trusts, and checks each one itself when it fetches it. Packs can be signed too: the [signatures](spec:pack-format#signatures) section says how.

## Cosmetics

Players can always turn cosmetic packs off, so they can see the plain game. A cosmetic pack is always optional, even if you list it as required.

## Personal packs

Players can add packs of their own to their own game, such as a HUD they prefer. Your zone decides whether those run there, and the default is no. In `global.conf`, `PersonalPacks` under `[Extensions]` decides:

- `0`: no personal packs (the default);
- `hud_style`: only HUD styles, which restyle the player's own HUD and nothing else;
- `all`: every personal pack that passes the game's checks.

The zone reads `PersonalPacks` only when it starts, so `?reloadconf` doesn't apply it: restart the zone after changing it.

A personal pack never talks to your zone, and your zone never learns which ones a player has. The [personal packs](spec:pack-format#personal-packs) section has the rules.
