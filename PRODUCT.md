# Open SubSpace Foundation site — product

Read by every design session (the `foundation-site-design` skill, the `design-director` and
`design-reviewer` agents, and Impeccable). How the site is built is in `README.md`; this file is about
who the site is for and what it has to do. The project lead owns the direction: anything marked "the lead's call"
is fixed.

## Platform
web

Static HTML and CSS written by `build.py` (Python standard library) from `templates/` and `static/`.
JavaScript only where a page needs it (the pack creator; later the Hub's search and upload). No
framework, no npm dependencies, no build step beyond `build.py`. Served as files by Caddy on a
subdomain with a strict CSP (`deploy/Caddyfile.snippet`).

## What it is
The website of the SubSpace Foundation and its **Open SubSpace** project: a vanilla, open-source base
for the classic multiplayer space shooter SubSpace / Continuum that anyone can run, where a zone adds
features as **packs** (Lua scripts, sounds and ship art a zone sends its players), **modules** and
**plugins** instead of forking the game. Classic clients and servers keep working.

Today it has: home, the pack list (generated from pinned sources, every zip checked the way a client
checks it), docs links, and a pack creator that builds a pack zip in the browser.

Next, and the reason for this design work: the **Pack Hub** (the lead, 2026-12-05). The Hub is **the
front door for zone owners**. Hosts in other games use a website and an admin panel (Modrinth,
CurseForge, the Factorio mod portal, Steam Workshop, Thunderstore), not Git. On the Hub, zone owners
browse, add, configure and fork packs, then switch them on from their zone's admin panel. Pack authors
publish by web upload or the web editor, or by connecting a GitHub repo through the Foundation's
GitHub App. Both paths run **the same checks** and earn the same **Verified** badge.

## Names (the lead, 2026-12-06)
- Our builds are **SubSpace Foundation Client** (native and browser) and **SubSpace Foundation Server**.
  Use the full name first on a page; "Foundation Client" and "Foundation Server" after that. Never
  just "the client" when our build is meant.
- The repositories keep their names (`oss-client`, `oss-server`, `oss-core`), so links and the footer
  use those.
- Packs, the browser build and the extension handshake exist only in the Foundation builds and in our
  module for SubspaceServer, not in upstream oss-client/oss-server or stock SubspaceServer.
- Download and "host a zone" pages (later) say it plainly: for packs, a zone needs SubSpace Foundation
  Server, or SubspaceServer with our module, and players need SubSpace Foundation Client. Classic
  clients still play, without packs.

## Featured zone, no mascot (the lead, 2026-12-06)
- The site has no mascot. Home features **Wormhole** in one band ("A zone built from packs") as a
  living example of a zone built from packs: a featured guest, not a second hero.
- The band carries Wormhole's logo (the game's own wormhole, turning, over the word "Wormhole"; no
  "SubSpace" kicker, the lead 2026-12-06), a solid "Play Wormhole" key, and facts only: an open zone (pick a name and play in the
  browser), runs SubSpace Foundation Server, the address for desktop clients, and the packs it
  serves, from its live deploy record. Packs with a page here link to it; the rest are plain text.
- No video, no comparisons, and Wormhole's look stays inside the band.
- Its URL, port and pack list live in one place in `build.py` (`WORMHOLE_URL`, `WORMHOLE_PORT`,
  `WORMHOLE_PACKS`); it moves to its own domain later.

## Who uses it
| Who | Comes for | GitHub? |
|---|---|---|
| **Zone owners** (the main audience of the Hub) | Find packs worth offering, judge if one is safe and current, add it to their zone pinned to a version, configure it without code, fork it. Often veterans of the SubSpace scene, not developers. | No, never assumed |
| **Pack authors** | Make a pack (creator or their own editor), check it, publish it, see who uses it, ship new versions. | Optional |
| **Players** | Mostly nothing: a zone's packs download when they join. Some arrive from a link to see what a pack does. | No |
| **Contributors and server developers** | What Open SubSpace is, the spec, the repos. | Yes |
| **The lead and moderators** (later) | Reports, takedowns, rate limits. | — |

## Pages and their mode
| Page | Template | Mode | What matters most |
|---|---|---|---|
| Home | `templates/home.html` | Persuade + route | In seconds: what Open SubSpace is, that it is alive and real, and the next step for *you* (zone owner → Hub, author → creator/docs, contributor → repos). |
| Pack list → **Hub browse/search** | `templates/packs.html` | Browse | Scan many packs fast; search and filter (what it changes, API version, Verified); judge a pack from its card. |
| **Pack page** (Hub) | new | Read + decide | What it does (screenshots), is it safe (Verified for API x.y, checks report, licence, hash), is it current (versions, API range), who uses it (zones), how to add it. |
| **Upload / publish** (Hub) | new | Operate | Drop a zip or come from the creator, watch the checks run, read a plain report, publish a version. |
| Pack creator | `templates/create.html` | Operate, dense | Build a valid pack without leaving the page; every check explains itself in plain words. |
| Docs | `templates/docs.html` | Read / route | The right guide in one click. |

## The checks and the badge (from the plan)
One pipeline, used by the Hub upload, the GitHub App and authors' own machines (`oss-pack check`):
- the manifest is valid, with the API version it needs and every file with its SHA-256;
- the canonical content hash;
- scripts pass LuaLS against the stubs for the API version they declare;
- it loads in the headless runner (`oss-pack run`) without errors and within sandbox limits;
- size and file-type limits.
The result is a report and, if everything passes, **Verified for API x.y**. The design must make the
badge mean exactly that and no more: it is not an endorsement or a review of quality.

## Phase C scope (what the Hub design covers now)
Browse, search and pack pages (description, screenshots or clips, versions, the API range, which zones
use it, the badge); download a zip; upload a zip that runs through the pipeline; author accounts;
moderation from day one (report, take down, upload rate limits, a size cap). The back end does not
exist yet: design with placeholder data (`docs/design-refs/placeholder-data.md`). Later phases the
design should leave room for, without building: D (link a GitHub repo, releases publish automatically,
source links), E (**Add to my zone**, configure a pack's declared settings as a form, **Fork** into
the web editor with credit), F (flag packs that need updating for a new API).

## Fixed constraints (the lead's calls)
- **Neutral org site** (2026-12-04): no Dare code, CSS, branding or accounts, and no zone's branding
  (not Dare's, not any other zone's). Zones are listed as users of packs, equally. Sites only link to each
  other.
- **Own subdomain first** (e.g. hub.subspacefoundation.com); the Foundation takes the root later with
  redirects. Deploy only on the lead's word.
- **Zone owners never need GitHub** (2026-12-05). GitHub appears as an optional path for authors,
  never as a requirement or the main call to action.
- **Same checks, same badge** for upload and GitHub paths.
- **No external requests**: fonts, images and scripts are served from the site itself; the CSP stays
  strict. No tracking or analytics.
- **No accounts, uploads or anything hosted** until the lead decides what an author account is (email
  or GitHub/Discord sign-in) and who moderates. Design those screens; don't build their back end.
- Plain words. Short labels, one-line help. Write for zone owners and authors, not engineers.

## Tone
Confident, precise and alive: the home of a fast, skill-based space game that its community kept
running for 25 years, now opened up. Not a corporate foundation, not a startup, not a retro fan page.
Excitement comes from the game itself shown live (ships, radar, the packs doing their thing); the
words stay calm and exact.

## Anti-goals
- Anything that looks **amateur** or **"screams AI"** (the lead, 2026-12-04): purple/blue stock gradients,
  generic three-up card grids with icon tiles, glassmorphism, emoji icons, "Unlock the power of…" copy,
  centred everything, fake testimonial blocks.
- Side-by-side **"us vs them"** feature comparisons or checkmark tables (the lead, 2026-12-04).
- **Links out to videos** (the lead, 2026-12-04). Motion is shown on the page itself, live.
- A GitHub README in a web page: walls of repo links as the main content.
- Any zone's look, or a look that would make a zone owner think the Hub belongs to one zone.
- Retro cosplay: pixel fonts, CRT scanlines, fake terminals.

## Success looks like
- A zone owner who has never used GitHub finds a pack, understands what it does and whether it is safe
  for their API version, and knows how to add it, in under a minute.
- An author goes from a zip (or the creator) to a published, Verified version without reading docs,
  and understands every failed check from its message.
- Someone who knows SubSpace lands on the home page and feels the game is alive and in good hands.
- Nothing on the site looks like a template.
