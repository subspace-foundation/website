# Foundation site — visual reference library

Principles taken from sites that solve problems this site has. We take **ideas**, not looks: no copied
layouts, art, logos or screenshots go into `templates/` or `static/`. Each entry says what to learn,
which page it applies to, and what not to borrow.

Deliberately **not** in this library: SaaS landing templates, "open-source project" hero kits,
Dribbble dashboards. They are the generic look PRODUCT.md and DESIGN.md rule out.

How to use it: the design director picks 2–4 entries relevant to the page before proposing concepts,
and names which principle each concept leans on. To add one, write an entry in the same shape; keep
any image you captured for your own review in `.design/refs/` (gitignored) unless its licence allows
redistribution.

---

## 1. Modrinth (Minecraft mods)
**Applies to:** Hub browse/search, pack page.
- Search is the page: results update as you type, filters on the side by category, game version and
  loader, sort by relevance/downloads/updated.
- A project page puts the summary, gallery, versions and compatibility in tabs under one header with
  the install action always visible.
**Take:** instant search over a list, version/compatibility as a filter and a column, a persistent
"add" action in the pack header.
**Don't take:** its green-on-grey look, ad slots, download counters as the main trust signal.

## 2. Factorio mod portal
**Applies to:** pack page, version list, compatibility.
- Every mod shows which game version it supports, plainly, and the version list is a dense table with
  dates and dependencies.
- The site carries the game's own visual language (industrial panels) so it feels part of the game.
**Take:** API range as a first-class fact; a dense, honest version table; the site belongs to the game.
**Don't take:** its bevelled panel skin.

## 3. Thunderstore (Valheim, Lethal Company…)
**Applies to:** browse, author flow.
- Per-game communities; mod cards with icon, name, author, downloads, last updated; a mod manager
  installs with one click.
**Take:** "add to my zone" as one action that hides the mechanics (pin by hash) from the zone owner.
**Don't take:** the dense icon-wall grid; neon category chips.

## 4. Steam Workshop
**Applies to:** pack page media, "used by".
- Media first: screenshots and short clips at the top of an item, then description.
**Take:** show the pack working before describing it (here: live, on the page, not a video link).
**Don't take:** ratings stars, awards, social clutter.

## 5. crates.io / docs.rs
**Applies to:** version list, check report, metadata sidebar.
- A quiet metadata column: version, licence, size, repository, owners, all aligned; a copyable
  install line.
**Take:** the metadata column and the copy affordance for ids and hashes.
**Don't take:** the text-heavy, template-like page layout.

## 6. Live-canvas heroes (a zone-site prototype the lead liked, and sites like Stripe's or Vercel's globe pages)
**Applies to:** home, Hub header.
- A real-time render behind the headline does the "this is alive" work that copy can't; type sits on
  a fade at the bottom-left.
**Take:** one live render built from the product's own content (the game: stars, blips, radar),
reduced-motion fallback, pause off-screen.
**Don't take:** that zone's name, wordmark, coral "live" colour or its layout; abstract
globes/particles that aren't about the game.

## 7. SubSpace / Continuum itself
**Applies to:** every live visual.
- Black field, starfield parallax, ships as small sprites, a radar in the corner, team names in yellow
  and blue, chat in fixed colours.
**Take:** the black field, the radar plot, ships as points; yellow/blue only for ships in renders.
**Don't take:** the game's copyrighted bitmap art, its 1990s fonts or grey bevels.

## 8. Dark-cockpit philosophy (aviation glass cockpits)
**Applies to:** the check report, upload/publish, status states.
- In normal operation the panel is dark and quiet; only abnormal states light up; colour has a fixed
  meaning.
**Take:** passed checks are quiet, warnings and failures draw the eye; Verified green means one thing.
**Don't take:** literal gauges or bezels.

---

Where to look for more: the sites above directly; [Godly](https://godly.website/) and
[Awwwards](https://www.awwwards.com/) for live-canvas technique (judge craft, ignore trends).
