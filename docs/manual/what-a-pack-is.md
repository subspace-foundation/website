# What a pack is

A pack is a small add-on that a zone gives its players. It changes what they see and hear while they fly: a kill feed in a corner, a banner when someone gets a triple kill, a new look for a Warbird, flames under a champion's name, music when a round starts.

## What's inside a pack

A pack is one zip file. Inside it are:

- **`manifest.toml`**, a short text file with the pack's name, its id (like `myzone.kill-feed`), its version and who made it;
- **pictures and sounds**, in `assets/` and `sounds/`;
- **scripts**, in `scripts/`, which tell the game what to draw and when. The one that runs first is usually `scripts/main.lua`.

A pack doesn't need scripts. A pack of pictures alone is fine: a ship pack, for example, is just the ship's art and a manifest that says what it is. The [pack format](spec:pack-format#archive-layout) has the full layout.

Packs are small. A pack can be up to 4 MiB zipped, with up to 256 files, but one that players must download as they enter an arena should stay under about 2.5 MiB, so it arrives in a few seconds.

## The language: Lua

Scripts are written in **Lua**, a small language made to be put inside games. Packs use the part of Lua that runs the same everywhere, so the same pack works in every client that supports packs.

You don't need to know Lua to make a pack. The Ship Lab and the pack creator on this site build packs for you, and [your first pack](first-pack) has no code at all. When you're curious, open a pack's scripts and read them: they're plain text.

## Who sees a pack

Packs need a client that understands them, such as the SubSpace Foundation Client. Players on the classic Continuum client don't get packs at all: they play exactly as before. So a pack can add to the game, but it is never needed to play it, unless a zone makes it required in one of its arenas, and the [next pages](how-packs-reach-players) say how that works.

## Packs and bundles

A pack runs on the player's computer. Some things need the zone's server too: a new game mode keeps score and decides who wins on the server, and its pack draws the score for players. A [bundle](/bundles/) is the two together, a server module and its pack, which a zone adds in one step.

Next: [what packs can and can't do](what-packs-can-do).
