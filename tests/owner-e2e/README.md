# The owner walkthrough

Unit tests passed while a HUD layout picked on the Hub never reached the game (oss-client#358):
each piece was right on its own, and the gap was between them. `walkthrough.sh` runs an arena
owner's whole path on a scratch stack on this machine, through the real pages, server and
client:

1. **stack**: site-service (with its central biller) behind Caddy on the Hub's origin, serving
   the Hub as built from this checkout. A zone from oss-server's test-zone kit, offering the same
   packs as the test zone. It is set up as the test-zone installer sets up a zone with owned arenas:
   billing_ssc, zonelink with `read, features, arenas`, arenaown, `[Arenas]` and
   `[Features] OwnerMay = listed` with the same lists. The zone links itself with a claim code.
2. **sign-up**: a new account, through the sign-up page (no email).
3. **bind**: My zones gives a bind code, and a headless client (`oss-bot`) logs in to the zone
   through the site's biller and types `?link <code>`.
4. **claim-arena**: the zone's Owned arenas tab, Start an arena.
5. **spawns**: the arena's Settings, the team spawn map: Team 0 and Team 1 dragged on the map,
   Save, Apply.
6. **catalogue**: the Features part loads the catalogue and offers the game mode wizard.
7. **wizard**: on one page, Capture the flag, the Big score HUD layout, and both bases dragged
   out as rectangles on the map.
8. **review** and **install**: the summary says what will be set, then Install.
9. **zone**: the arena's config has the module, both bases and both spawns as placed, and the CTF
   HUD's pack settings store has `feature.layout`.
10. **mode** and **ctf-hud**: two clients in ships enter. The ctf module greets them, and the CTF
    HUD draws.
11. **hud-version**: which CTF HUD the zone serves, and whether it reads `feature.layout`.
12. **hud**: for each layout, the owner op the Hub's picker uses sets it, and a client in the
    arena gets it. It runs a probe in place of the CTF HUD, with its pack id and so the zone's
    settings for it, which draws as many calls as the layout's place in the list, since oss-bot
    logs only how many calls a pack draws.

The browser half is `drive.mjs`, over `cdp.mjs`: headless Chrome driven through the DevTools
protocol with node's own `fetch` and `WebSocket`, so the site keeps no npm dependencies. Every
click, keystroke and drag goes through the page as a user's would. `zone_setup.py` writes the
zone's config, `hud_check.sh` the last step.

## Running it

It needs node 22+, Python 3.11+, Caddy, Chrome or Chromium, and the four programs built:

```sh
# oss-server and oss-client with oss-core beside them, at their pinned revisions;
# site-service with its siblings (see its README)
cargo build --release -p oss-server                  # in oss-server
cargo build --release -p oss-bot -p oss-pack         # in oss-client
cargo build --release                                # in site-service
# one folder holding oss-server, site-service, oss-bot and oss-pack
tests/owner-e2e/walkthrough.sh --bin DIR --oss-server ../oss-server --oss-client ../oss-client
```

It builds the Hub into the work folder (`--hub DIR` uses one already built), makes fresh accounts
with random passwords (in `<workdir>/secrets`, 0600), and stops the stack at the end (`--keep`
leaves it running). It takes about three minutes. Each step prints `ok` or `FAIL`, and a summary at
the end. A failed page step leaves `fail-<step>.png` and `.txt` (the page's text and console) in
the work folder. Every log is there too.

The zone fetches bundles from the public site, read only: oss-server fetches bundles over HTTPS
only, so a local Hub can't serve them. So the bundles are the published ones, not any built from
this checkout. If this checkout's catalogue lists a bundle the public site doesn't have yet (one
merged but not deployed), install fails with "subspacefoundation.com answered 404".
`--catalogue public` runs this checkout's pages with the catalogue the public site publishes.

## Known blockers

On a stack built from each repository's main, the run stops at the first blocker it meets and
names it. `--work-around` steps past these, on the scratch zone only:

| Work-around | What it does | Why |
|---|---|---|
| `features-module` | loads oss-server's `features` module | Neither the zone-link setup nor the test-zone installer loads it, and without it every install fails: "the features module is not loaded". |
| `example-modules` | moves the zone's `lua/ctf` and `lua/hold-base` aside | `oss-server --init-zone` writes the example modules, which take the module ids of the official bundles (`module_taken`). |
| `hud-pack` | `[Lua] HudPack = foundation.ctf-hud` in the owner's arena | The ctf module names no `hud` pack, so the zone sends the round to `foundation.round-hud` and the CTF HUD never draws. |

A site-service whose catalogue doesn't accept the zone's `owner_route_removed` stops the run at
**catalogue**. Use a site-service with the fix through `--bin`.
