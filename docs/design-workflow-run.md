# Design workflow: first run, Pack Hub and site revamp concepts (2026-12-05)

The new workflow's full path, run on the Pack Hub (Phase C pages, placeholder data) and a revamp of
home, the pack list and the pack creator. This round stops at the concept pick: the lead picks a
concept, then it is built into `templates/` and `static/` with review rounds. Nothing is deployed.

| Step | What happened |
|---|---|
| Inspect | Screenshots of the shipped home, Packs, Create and Docs pages at 1440×900 and 390×844. They read as a plain template: a three-up text grid on home, cards on Packs that print every paragraph and full hash, no live element, no audience routing. |
| Direction | `design-director` ranked what each page must show first (zone owner first on the Hub), listed what's wrong now, took references 1, 2, 5, 6 and 8 from `docs/design-refs/`, and wrote shared rules for all builders (data, badge states, the six-row check report, search, the upload simulation, canvas rules). |
| Concepts | Three, built in parallel as six pages each (home, Hub, pack page, publish, create, docs): **A "Radar Room"** (a live arena radar with packs labelled as they work; dense Hub rows with a filter column; a sticky trust card on the pack page; a cockpit-style check report), **B "Game View"** (the player's view with HUD callouts; a gallery of live previews), **C "Index"** (light paper pages with the game in black wells; a sortable table with expandable rows). |
| Concept review | A fresh `design-reviewer` took its own screenshots at 1440×900, 1280×720 and 390×844 on all 18 pages and ran the detector. **Pick: A.** B's browse page is the card grid DESIGN.md rules out and spends the density a zone owner needs; C's light ground works against the identity and its canvas labels collide. |
| Next | The lead picks. Then: build the pick with the reviewer's fixes and the parts it named from B and C, rounds 1–3, the review record. |

Screenshots (desktop, fold): home, Hub, pack page, create, publish (the failing-zip state), and the home
page on a phone, per concept, in `docs/screenshots/hub-concepts/<a|b|c>-*.jpg`. The concept pages are
kept in `docs/design-samples/hub-concepts/` (static HTML; open `concept-a/index.html` through a local
server, for example `python3 -m http.server -d docs/design-samples/hub-concepts`). They load fonts
from Google Fonts; the built site will self-host them.

## Reviewer's must-fixes for A (round 0)
- The Hub search placeholder runs into the "14 packs" count inside the field.
- Hub rows stack zones, size and date without labels → a real aligned grid with column heads
  (Version · API · Zones · Size · Updated).

## Taken from B and C into A if A is picked
- B: home HUD callouts as links to their pack pages; the "Add it to your zone" step box (as a
  placeholder for Phase E); zone usage sparklines; the pack running during publish.
- C: the expandable Hub row (inline preview, id, hash, Open, Download); the pack id beside the name;
  the creator's sticky status bar; a hash column in the version table.

## Product questions the director raised (not visual)
- What an author account is (email, or GitHub/Discord sign-in).
- Whether uploads must include a screenshot for the preview, or the Hub renders previews itself.
- Whether zones report which packs they use (the "used by" list needs it).
- Who receives "Report this pack".

## Workflow notes from this run
- When a session starts in the main checkout, the Playwright MCP can't save screenshots into a
  worktree; `impeccable shot` does (now in the skill and both agents).
- Three concept builders in parallel, each from the director's written brief, took about 17 minutes;
  the shared-rules section of the brief kept the data and components consistent across them.

# Round 1: concept A refined (2026-12-05)

The lead picked **A "Radar Room"**, then asked for: no pill buttons ("too AI"), a personalised Verified
badge, and Impeccable used as a design process rather than only as a detector. Their earlier site
preferences (solid buttons, site-style dropdowns and carets, no unexplained "active" green, no cliché
techy look, nothing bright or busy) were added to the brief. The brand changed during the round: the
Hub is the home page of the SubSpace Foundation's site, wordmark "Foundation", neutral and upstream
(room left for ASSS modules and a featured zone later, not designed). Concept pages only; nothing in
`templates/` or `static/` changed.

| Step | What it did | What it changed |
|---|---|---|
| `impeccable context` | Loaded PRODUCT.md and DESIGN.md. | Showed DESIGN.md still specified pill buttons and badges: the concept had followed it. |
| Critique (`reference/critique.md` + `critique-rubric.md`) | Two isolated assessments on a frozen copy: A, a design review scored with the rubric; B, the detector. | **27/40.** 32 findings, among them pills (P1), no how-to-add steps (P1), jargon for zone owners (P1), search count collision (P1), "API" never explained (P1), unlabelled row facts, cyan used as an "active" light, mono as a techy costume, a stripe of identical green badges, three date formats, five calls to action on the first screen. The detector found 11 source findings, all false positives, and **0** on the rendered pages: it has no rule for pills. |
| Polish (`reference/polish.md`) | Fixed the system first, then each page. | One corner family (3/4/6px tokens), `999px` only on switches. Solid keys with an inner edge and a pressed state; secondary keys filled, not outlined; the select is the same key with its caret in its own cell; disabled keys stay solid with the reason beside them. Cyan only for focus and link underlines; selection is raised surface and ink. Mono only for ids, versions, hashes and code. Dates unified. |
| Typeset (`reference/typeset.md`) | Role scale and measure. | 11px labels raised to 12px; the hero headline given a measure that breaks in two lines; row summaries clamp at two lines instead of cutting mid-word; versions always in mono. |
| Bolder (`reference/bolder.md`) | Considered for the Verified mark only. | The mark carries the pipeline's own meaning instead of a generic shield (below). Nothing else made louder. |
| Must-fixes and parts of B and C | From round 0. | Search shows only the `/` hint; the count moved to the list bar. The pack list is one grid with column heads (Pack · Checks · Version · API · Zones · Size · Updated) and an expandable detail per row (larger live preview, pack id, hash, licence, Open, Download). Pack id beside the name. "Add it to your zone" steps (placeholder for zone accounts). Zone usage bars. Hash column in versions. HUD callouts on the home radar were already links. Create already had a sticky status bar; its Build section now has its own Build key. |
| Brand | Neutral. | Wordmark "Foundation", titles "· Foundation", hero "Packs for every SubSpace zone.", nav "Packs". Home is the Hub front: radar hero, then search and the latest packs, then the audience routes. |

**The Verified mark.** Three variants were drawn side by side (`concept-a/badges.html`): A "Six
checks" (the six checks of the pipeline as six segments, like a game's segmented meter), B "Plot lock"
(a radar contact in brackets), C "Blip" (the radar ship in its ring). **A was picked**: it is the only
one that means exactly what Verified means (passed all six checks for this API, not a review of
quality), and the same glyph shows the other states: lit always means passed, a failed check keeps its
slot in red and is named in words ("Checks failed · Limits"). In lists it stays quiet (green
segments, muted words, no plate) so warnings and failures stand out.

**Review.**
- Round 1 (fresh `design-reviewer`): **revise.** Must-fix: the phone hero clipped its lede and CTA; the
  mark was too small and its warn state contradicted itself; the active nav underline was still cyan.
  Should-fix: a badge spilling into the Version column, two names for the same checks, a nested card
  on the pack page, faint usage bars, Create's empty Build section, phone row meta on two baselines.
  All fixed.
- Round 2 (fresh reviewer): **revise.** Must-fix: a failed pack still offered Download; Create's
  selected ship frame was cyan. Should-fix: the phone meta baseline, long ids wrapping names, the
  failed badge's dim passed cells, a warn state that lived in a tooltip, DESIGN.md out of step, two
  Build keys in different states. All fixed. Decided here (the reviewer asked): a pack whose latest
  version failed is **not offered to zones**; its details say why and link the check report.
- Round 3 (fresh reviewer, the last): **revise.** Must-fix: two layout collisions introduced in round 2
  (the warn and failed details squeezed the facts column; the long warn badge overlapped Version).
  Should-fix: "Verified only" left out the warn pack; the badges page still had old wording and a
  green "Picked"; the empty state's key said "Clear the search" when a filter was the cause; failed
  packs ranked first on equal matches. All fixed after the round and checked by the builder at 1440
  and 1280 with both rows open, **not re-reviewed** (the 3-round limit).

**Still open** (for the build into `templates/` and `static/`, after the name):
- Docs has nothing for zone owners yet ("Add a pack to your zone", "Which API does my zone run?").
- How a zone actually adds a pack today is not described; the step box is a placeholder for zone
  accounts.
- The sort menu's open list is the OS menu; the build needs a site-style menu.
- Fonts load from Google Fonts in the concept; the build self-hosts them.
- Product questions for the lead: whether "update for API N" shows before API N exists; who receives
  reports; what an author account is.

Screenshots: before `docs/screenshots/hub-concepts/a-*.jpg` (round 0), after `a1-*.jpg` (home, Hub,
pack page, the Verified variants, publish and its failed state, create, home on a phone).

# Round 2: concept A built into the site (2026-12-05)

The lead's word on the mark: ship the blip with the circle around it, say neither "verified" nor
"api 1", and let a hover explain that it is a verified pack. Then build it.

**The mark.** Variant C "Blip" is now the Verified mark: the glyph alone, green, with a site-styled
tip on hover and keyboard focus (CSS from `data-tip`, so it works under the CSP) and the same words as
its `aria-label`: "Verified pack: passed every check for the API it needs. Not a review of quality."
"Needs update for API 2" and "Checks failed · Limits" keep their words. The concept pages, the badge
sheet (`concept-a/badges.html`) and `DESIGN.md` are updated.

**The build.** `templates/`, `static/site.css` and a new `static/site.js` (one plain script; every
page works without it) now carry concept A, with real data only:
- Home is the Hub front under "Foundation": the radar hero (Arena Clock and Kill Streak, both real
  packs, linking to their pages; the invented "Flag Timer" tag is gone), then search and every pack,
  the three audience routes, and "How a pack gets listed" with the three checks the build really runs.
- `/packs/`: the list with search and sort over the rows in the page (no filters: six packs and no
  kind metadata). Columns: Version · API · Size; no Zones, Checks or Updated, which have no data yet.
- `/packs/<id>/`: one page per pack, made by `build.py`: a drawn sketch (labelled as one), About from
  the examples README, Checks (manifest, files with each SHA-256, the pack hash), and the facts with
  Copy and Download. Pack ids that would clash with the list's own files are refused.
- Create: restyled to the system; every id, class the scripts use and function kept.
- Docs and 404 in the same system. No Sign in, accounts, zones, upload or publish anywhere.
- CSP: `font-src 'self'` and `form-action 'self'` (the home search is a GET form to `/packs/`).

**Not shown yet: the Verified mark.** `build.py` checks what a client checks (manifest fields, every
file listed with the right SHA-256) and nothing more: no LuaLS, no headless run. Showing the mark
would claim checks that did not run, so it stays off until the build runs oss-pack's full pipeline.
A build test fails if any page shows it.

**Fonts.** With the lead's OK, Archivo, Inter Tight and JetBrains Mono are self-hosted in
`static/fonts/`: the latin, variable-weight woff2 from Fontsource (35, 45 and 40 KB), each with its OFL
licence text, loaded with `@font-face` (CSP `font-src 'self'`). A build test checks that every file
the stylesheet names is the site's own and present. The approved Archivo file has weight only, so the
display face is set at normal width, not the concept's 112%.

**Review** (a fresh `design-reviewer` each round, own screenshots at 1440×900, 1280×720 and 390×844):
- Round 1: **revise.** Must-fix: the list grid broke between 861 and 1360px (a stale rule hid the preview
  but kept its column); the 404 had no side margin; phone row facts ran together. Should-fix, all done:
  a framed preview stage with sketch text capped; Big Ship's doodle replaced by its real ship sheet,
  turning (copied from the hash-checked zip next to the pack's page); Build pack as the one ink key;
  empty-state padding; the summary's dead band; "Blank template"; no empty script picker; the Files
  panel no longer stretching; the moving hero tag out of the tab order; "Copied" in ink; the home
  search focus ring; no eyebrow on the 404.
- Round 2: **revise.** Must-fix: the phone menu flashed open on every load (the no-JS menu now comes
  from a `<noscript>` stylesheet, so the closed drawer is the default). Should-fix, done: after a build
  only Download is ink; a failed build focuses the first field with a message, and such fields get a
  red edge; no mid-word breaks in the phone file list; About capped at 68ch; a shorter stage for
  ship sheets drawn at most 3×; the success line in ink; the HUD card out of the tab order.
- Round 3: **revise.** Must-fix: the phone menu stayed open on scroll and floated without its header;
  the ship-sheet stage cropped its canvas. Both fixed (the menu closes on scroll and hangs from its
  header; the canvas fills the stage) and checked by the builder, not re-reviewed: the round limit.
  Also fixed: one streak label at a time on the hero, the no-JS menu wraps.
- Still open: the creator's `manifest.toml` disclosure triangle, focus after a build, plainer
  per-field error wording, Archivo's width axis (a new download), and the Verified mark (needs the full check pipeline).

# Round 3: the Wormhole band on home (2026-12-06)

The lead: no mascot; feature Wormhole on home as a zone built from packs, then "make it stronger. add
a wormhole logo. the wormhole gfx from the zone, animated."

- **Asset.** `tools/wormhole_sprite.py` turns oss-client's `over5.bm2` (a paletted PNG, 4×6 frames of
  80 px) into one strip with black transparent, plus a still frame. `static/art/wormhole.css` is the
  mark on its own (class `wormhole-mark`, one loop every 2.5 s like the client, reduced motion holds
  frame 1), so Wormhole's play page can reuse it.
- **Band.** The mark over a "SubSpace Wormhole" wordmark, then the facts: an open zone, browser or
  desktop client, runs SubSpace Foundation Server, the packs from Wormhole's live deploy record
  (linked where they have a page here), the desktop address with Copy, and a solid Play key.
- **Critique first** (Impeccable, two isolated assessments): fixes to wording, tap targets, the phone
  lockup and off-screen pausing. The lockup and Wormhole's cyan stayed: the lead asked for a logo.
- **Reviewer round 1** (fresh agent): **ship**. Its should-fixes were applied (phone address well,
  name kept on one line, tighter lockup, stylesheet linked instead of imported).
- Still open: the wordmark is in Archivo (Wormhole's condensed face is not one of the site's fonts);
  Lighting has no page here until the pinned source is raised; no live player count (CSP).
