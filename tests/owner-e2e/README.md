# The owner walkthrough

Unit tests passed while a HUD layout picked on the Hub never reached the game (oss-client#358):
each piece was right on its own, and the gap was between them. `walkthrough.sh` runs an arena
owner's whole path on a scratch stack on this machine, through the real pages, server and
client:

1. **stack**: site-service (with its central biller) behind Caddy on the Hub's origin, serving
   the Hub as built from this checkout. A zone from oss-server's test-zone kit, offering the same
   packs as the test zone. It is set up as the test-zone installer sets up a zone with owned arenas:
   billing_ssc, zonelink with `read, features, arenas`, arenaown, `features` before `lua`, `[Arenas]` and
   `[Features] OwnerMay = listed` with the same lists. The zone links itself with a claim code.
2. **sign-up**: a new account, through the sign-up page (no email).
3. **bind**: My zones gives a bind code, and a headless client (`oss-bot`) logs in to the zone
   through the site's biller and types `?link <code>`.
4. **claim-arena**: the zone's Arena requests tab on My zones, Start an arena.
5. **spawns**: the arena's All settings tab on My arenas, the team spawn map: Team 0 and Team 1 dragged on the map,
   Save, Apply.
6. **catalogue**: the arena's Game mode tab on My arenas loads the catalogue and offers the game mode wizard.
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
    logs only how many calls a pack draws. Then the real game client, oss-client, enters the
    arena as a player does and must log `feature.layout` = that layout, with a screenshot kept
    beside the logs. oss-bot alone passed while every player saw Classic (oss-client#374).
13. **look-add**, **look**, **look-zone** and **look-client** (`--bundles local` only): the owner
    changes a bundle's look in the Look editor, and the zone's store and the real client get it.
    See below.

The browser half is `drive.mjs`, over `cdp.mjs`: headless Chrome driven through the DevTools
protocol with node's own `fetch` and `WebSocket`, so the site keeps no npm dependencies. Every
click, keystroke and drag goes through the page as a user's would. `zone_setup.py` writes the
zone's config, `hud_check.sh` the hud step; `local_bundles.py`, `layout_check.py`, `look_fixture.py`
and `look_check.sh` (with `look-fixture/`) are the `--bundles local` parts.

## Running it

It needs node 22+, Python 3.11+, Caddy, Chrome or Chromium, and the five programs built (oss-client needs a display: the hud step runs the real game client):

```sh
# oss-server and oss-client with oss-core beside them, at their pinned revisions;
# site-service with its siblings (see its README)
cargo build --release -p oss-server                  # in oss-server
cargo build --release -p oss-bot -p oss-pack -p oss-client   # in oss-client
cargo build --release                                # in site-service
# one folder holding oss-server, site-service, oss-bot, oss-pack and oss-client
tests/owner-e2e/walkthrough.sh --bin DIR --oss-server ../oss-server --oss-client ../oss-client
```

It builds the Hub into the work folder (`--hub DIR` uses one already built), makes fresh accounts
with random passwords (in `<workdir>/secrets`, 0600), and stops the stack at the end (`--keep`
leaves it running). It takes about three minutes. Each step prints `ok` or `FAIL`, and a summary at
the end. A failed page step leaves `fail-<step>.png` and `.txt` (the page's text and console) in
the work folder. Every log is there too.

By default (`--bundles public`) the zone fetches bundles from the public site, read only, so the
bundles are the published ones, not any built from this checkout. If this checkout's catalogue
lists a bundle the public site doesn't have yet (one merged but not deployed), install fails with
"subspacefoundation.com answered 404". `--catalogue public` runs this checkout's pages with the
catalogue the public site publishes.

## The bundles this checkout builds: `--bundles local`

`--bundles local` tests the bundles this checkout builds, the unsigned candidates too, before
anyone signs them:

1. It builds the Hub `--unsigned`, so the candidates are published with the rest.
2. It makes a scratch key for the run (`oss-pack feature keygen`, in `<workdir>/secrets`), signs
   every bundle in the Hub with it (`local_bundles.py`), and points each features.json entry's
   `url`, `signature` and `publisher_key` at the local Hub and that key. Then it deletes the secret
   half: nothing more is signed with it.
3. The zone gets `[Features] Sources` = the local Hub (a loopback `http://` source, oss-server
   docs/zone-link.md) and `Keys` = the scratch key alone, so it installs these bundles and nothing
   anyone else signed. The Foundation's key is never read or listed.
4. The **hud** step runs the real HUDs, not a probe. It installs Capture the flag (from the
   wizard), then Escort and Hold the base in its place, each with settings drawn on the same map.
   For each HUD layout it sets the layout with the owner op the Hub's picker uses, a bot enters
   with `oss-bot --draw-log`, and `layout_check.py` reads the log: the zone gave the bot
   `feature.layout` = that layout, the HUD drew, and what it drew differs from every other layout's
   and holds something only that layout draws (digits blanked, so a moving clock counts for nothing).
   The real client then enters for the same layout, as in the default run.
5. The **look** steps check the Look editor (website#208) against the real zone and client. No
   published bundle lets owners set a look yet, so `look_fixture.py` adds one to the work folder's
   Hub only: `example.look-race`, built from `look-fixture/`, whose pack has a per-team colour and a
   banner variant (`classic`, `neon`) and whose `[owner]` lets owners set both. It is signed with
   the scratch key like the rest, and `zone_setup.py --owner-extra` puts it on `OwnerList`.
   - **look-add**: the owner adds Look race from the arena's Game mode tab, through the wizard.
   - **look**: its Look editor; Team 1's colour typed, the Neon banner picked, Save…, the review
     lists both, Apply.
   - **look-zone**: the arena's pack settings store for `example.look-hud` has `look.team_colors`
     and `look.banner` as applied (`look_check.sh`).
   - **look-client**: the real client enters. The fixture pack prints what `oss.look()` resolves
     and which banner file `oss.variant_path` picks (the client itself names `look.` keys without
     their values), and the line must show the applied colours and banner.

   `look_fixture.py` builds the bundle with `oss-pack feature build`, which checks the `look.` keys
   in `[owner]` against the pack (feature-bundle 0.8.0), and `local_bundles.py` signs it with
   `oss-pack feature sign` like every other bundle. The zone checks it again when the owner adds
   it, so `--bin` needs an oss-pack built after oss-client#506.

A scratch key is safe to make and throw away: only this run's zone trusts it, and the zone is made
afresh for each run.

```sh
tests/owner-e2e/walkthrough.sh --bin DIR --oss-server ../oss-server --oss-client ../oss-client --bundles local
```

## Known blockers

On a stack built from each repository's main, the run stops at the first blocker it meets and
names it. `--work-around` steps past these, on the scratch zone only:

| Work-around | What it does | Why |
|---|---|---|
| `features-module` | nothing now | `zone_setup.py` loads the `features` module before `lua`, as the test-zone installer does since dare-zone#115. Kept so older command lines still run. |
| `example-modules` | moves the zone's `lua/ctf` and `lua/hold-base` aside | `oss-server --init-zone` writes the example modules, which take the module ids of the official bundles (`module_taken`). |
| `hud-pack` | nothing now | Capture the flag brings its HUD pack, `foundation.ctf-hud`, which the zone serves in the arena. The HUD never reached a client before oss-client#516, because oss-bot and oss-client offered pack script API 1, so the zone served neither of them the API 2 HUD packs. Kept so older command lines still run. |

A site-service whose catalogue doesn't accept the zone's `owner_route_removed` stops the run at
**catalogue**. Use a site-service with the fix through `--bin`.

With `--bundles local`, a site-service that lists only `https://` bundle urls leaves every entry
out (the local Hub serves `http://localhost`), so the run stops at **catalogue** and says so in a
**catalogue-urls** line. Use a site-service that takes loopback `http://` urls, as oss-server does
(draft S2), through `--bin`.
