# Find packs and bundles

You don't have to make everything yourself. This site lists packs and bundles ready for a zone, each checked before it's listed. This page explains the difference, and how to add a bundle to your zone or your arena from here.

## Packs and bundles

- A pack is what players download and see: a HUD, sounds, ship art. The [Packs](/packs/) page lists the packs on this site, with their size and what's inside. Each one's page has the zip, to put on your zone as [Put a pack on your zone](packs-on-your-zone) explains.
- A bundle is a server module and its pack together, signed, for anything that changes how the game plays: a game mode, kill streaks, a shop. The [Bundles](/bundles/) page lists them. A bundle's page says what it adds, what players get (a pack to download, or nothing), and who signed it.

## Add a bundle from its page

On a bundle's page, press **Add to my zone** (you need to be signed in, with your zone linked to this site; see below). The site checks each zone you're linked to, and each arena you own or help in, and says for each one:

- **Ready. It can run here.** Press **Add**.
- **Set it up**: the bundle has places to mark on the map first, such as a game mode's bases. This opens the arena's editor at that step.
- Or why it can't go there: the zone doesn't list it for owners, the arena already has as many bundles as the zone allows, and so on.

If you're on the zone's staff, there's also **Add to every arena in** your zone, which opens the zone's **Bundles** tab.

## On the zone's Bundles tab

On [My zones](/zones/), open your zone and its **Bundles** tab. **Installed** lists what's on the zone. **Add a bundle** lists every bundle on this site, as your zone sees it, with **Add** beside each one that can run there.

The zone fetches the bundle itself, checks it again, and installs only bundles signed by a key it trusts.

## Linking your zone

To manage a zone from this site, link it: on [My zones](/zones/), **Link a zone** gives a code to type in the zone. The zone needs the `zonelink` module: add it to `modules.conf`, and set `Site` under `[ZoneLink]` in `global.conf`. The zone's own `global.conf` explains each setting.

To add bundles from this site, the zone also needs the `features` module (remove the `;` in front of it in `modules.conf`), and `features` in `[ZoneLink]`'s `Scopes`. Without it, the site can only read: `Scopes` is `read` unless you change it. The zone reads these settings only when it starts, so `?reloadconf` doesn't apply them. Restart the zone after changing `modules.conf` or `[ZoneLink]`. Your zone stays in charge. It checks its own staff list on every request, and either side can unlink. The [arena owners' guide](/docs/arena-owners/) covers accounts and owning arenas.
