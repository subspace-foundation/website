# Put a pack on your zone

You run a zone, and someone has given you a pack, or you've made one. This page puts it on an arena, so players get it as they enter. It's for the Open SubSpace server; [How a pack reaches players](how-packs-reach-players) explains what happens on the player's side.

## 1. Turn packs on

Packs travel on Open SubSpace's extensions, so the zone must load the `extension` module. The zone that comes with Open SubSpace loads it. Classic players never see any of this: nothing changes for them.

## 2. Put the zip in the zone's packs folder

The server reads packs from one folder, named in the zone's `global.conf` under `[Packs]` as `Directory` (`packs` unless you change it). Each zip is named after the pack's id and version, like `myzone.round-hud-1.2.0.zip`. Don't rename a pack to change its version: the name must match what the pack says inside.

## 3. List it in the arena's settings

Each arena's `arena.conf` lists its packs under `[Packs]`, as the pack's id and version:

- `Optional = myzone.round-hud 1.2.0` offers it. Players without it still play.
- `Required = myzone.round-hud 1.2.0` makes it a condition of entering that arena.

When the arena loads, the server checks every pack it lists. A required pack that fails its checks stops the arena loading, and the server log says why; an optional one is left out. The pack format has [the rules for listing packs](spec:pack-format#zone-declaration).

## Required or optional?

Make a pack optional unless the arena can't work without it. A player whose game lacks a required pack is held at the door while it downloads. If it doesn't arrive in time, they're sent to an arena that needs no packs, if one is running. Classic players never have packs, so a public arena should leave `Required` empty, so everyone can play.

A cosmetic pack, one that only changes how players look, is always optional, even if you list it as required.

## Keep it small

A pack an arena requires should be at most 2.5 MiB, so it downloads in a few seconds as a player enters. No pack may be over 4 MiB. The pack format's [archive checks](spec:pack-format#archive-checks) have the rest of its limits.

## A new version

Players' games keep every pack they've downloaded, by its exact contents. So when a pack changes, its version must change too. Put the new zip beside the old one, change the version in `[Packs]`, and players get the new one next time they enter.
