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
