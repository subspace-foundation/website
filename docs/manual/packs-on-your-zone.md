# Put a pack on your zone

You run a zone, and someone has given you a pack, or you've made one. This page puts it on an arena, so players get it as they enter. It's for the Open SubSpace server; [How a pack reaches players](how-packs-reach-players) explains what happens on the player's side.

## 1. Turn packs on

Packs travel on Open SubSpace's extensions, so the zone must load the `extension` module. The zone that comes with Open SubSpace loads it. If yours doesn't, add `extension` to `modules.conf` and restart the zone: it reads `modules.conf` only when it starts. Classic players never see any of this: nothing changes for them.

## 2. Put the zip in the zone's packs folder

The server reads packs from one folder, named in the zone's `global.conf` under `[Packs]` as `Directory` (`packs` unless you change it). Each zip is named after the pack's id and version, like `myzone.round-hud-1.2.0.zip`. Don't rename a pack to change its version: the name must match what the pack says inside. The zone reads `Directory` only when it starts, so if you change it, restart the zone.

## 3. List it in global.conf

The `[Packs]` section of `global.conf` is the zone's catalog: the packs the zone offers at all. An arena can only use a pack the catalog lists. Add the pack's id and version there:

```ini
[Packs]
Optional = myzone.round-hud 1.2.0
```

`Optional` is enough here: each arena decides for itself whether it needs the pack.

## 4. List it in the arena's settings

Each arena's `arena.conf` lists the packs it uses, from the catalog, under its own `[Packs]`:

- `Optional = myzone.round-hud 1.2.0` offers it. Players without it still play.
- `Required = myzone.round-hud 1.2.0` makes it a condition of entering that arena.

The server checks every pack it lists. A required pack that fails its checks, or that `global.conf` doesn't list, can't be given to anyone, so every arena that requires it turns everyone away; the log says why. An optional one is left out, with a warning. The zone doesn't try a failed pack again: if you fix its zip under the same name, restart the zone. The pack format has [the rules for listing packs](spec:pack-format#zone-declaration).

These lists need no restart. The zone checks for changed settings files every 15 seconds or so, and a sysop can make it look at once by typing `?reloadconf` in the game.

## Required or optional?

Make a pack optional unless the arena can't work without it. A player whose game lacks a required pack is held at the door while it downloads. If it doesn't arrive in time, they're told why and sent to the first running arena they can enter, or disconnected if there's none. Classic players never have packs, so a public arena should leave `Required` empty, so everyone can play.

A cosmetic pack, one that only changes how players look, is always optional, even if you list it as required.

## Keep it small

A pack an arena requires should be at most 2.5 MiB, so it downloads in a few seconds as a player enters. No pack may be over 4 MiB. The pack format's [archive checks](spec:pack-format#archive-checks) have the rest of its limits.

## A new version

A pack is known by its exact contents, and players' games keep the packs they've downloaded (up to a size of their own), so a changed pack needs a new version. Put the new zip beside the old one, then replace the old version with the new one in both files: `global.conf` and each `arena.conf` that lists it. A pack can appear only once in each file's `[Packs]`, so don't list both versions. Once the zone has read the files again, players get the new one next time they enter.
