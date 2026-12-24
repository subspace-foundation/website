# How a pack reaches players

A zone lists the packs each arena uses, and each player's game, if it supports packs, fetches them as the player enters. This page follows a pack from the zone's folder to a player's screen.

## The zone lists the pack

A zone keeps its pack zips in a folder of its own, each named after the pack's id and version, like `myzone.kill-feed-1.0.0.zip`. Each arena's settings say which packs it uses:

```ini
[Packs]
Required = myzone.round-hud 1.2.0
Optional = myzone.kill-feed 1.0.0, ships.blue-fleet 1.0.0
```

Each entry is a pack's id and its exact version. The [zone declaration](spec:pack-format#zone-declaration) has the rules, and the server checks every listed pack when it loads the arena.

## The player's game fetches it

When a player enters the zone, their game learns which packs the arena uses. It downloads the ones it doesn't have yet, checks each one, and keeps it:

- **Each pack is checked.** The game checks that the download is exactly the pack the zone listed, byte for byte, and that it follows the pack format, before it loads anything.
- **Each pack is downloaded once.** The game keeps packs it has, so the next visit, and any other zone that uses the same pack, needs no download.
- **A new version is a new download.** Change anything in a pack and it becomes a different pack, so always raise its version when you change it.

The [download and cache](spec:pack-format#download-and-cache) rules have the details.

## Required or optional

- An **optional** pack is extra. A player who doesn't have it, or turns it off, still plays.
- A **required** pack is needed to enter that arena. Players whose game doesn't hold it, classic players among them, are sent to another arena with a message saying why. A public arena should leave `Required` empty, so everyone can play.

A pack that only changes how players look, such as ship skins or name effects, can say so in its manifest: it is then a **cosmetic** pack, and always optional, even when a zone lists it as required. Players have a "Show cosmetics" switch, so they can always see the plain game.

## When something goes wrong

If a pack doesn't arrive, or fails its checks, the game leaves it out: the player keeps flying and is told which pack failed and why. If the pack was required, the player isn't let into that arena: the zone sends them to another arena that admits them, with a message saying why, and disconnects them, with that message, when no running arena does. The [pack format](spec:pack-format#compatibility) has the rule.

## Signed packs

A publisher can sign a pack, so players and zones can tell a pack from someone they trust apart from one anyone could have made. The signature is a small file kept beside the zip, so signing never changes the pack. The [bundles](/bundles/) on this site are signed too. The [signatures](spec:pack-format#signatures) section says how.

## Packs players add themselves

Players can also add packs of their own, to change their own game: a waypoint marker, a different HUD. These are [personal packs](spec:pack-format#personal-packs). A zone decides whether they run there, and the default is no.

Next: [your first pack in 10 minutes](first-pack).
