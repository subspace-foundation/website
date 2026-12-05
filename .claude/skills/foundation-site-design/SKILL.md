---
name: foundation-site-design
description: "Use for ANY Open SubSpace Foundation website request that changes what visitors see: the home page, the pack list, the Pack Hub (browse/search, pack pages, upload/publish, author and zone-owner screens), the pack creator, docs pages, the 404 page, navigation, header/footer, layout, typography, colour, styling, new pages in templates/ or static/. Runs design direction, rendered screenshots, independent review and refinement automatically. NOT for build.py logic, pack checks, sources.toml pins, the deploy files, or the creator's zip/manifest/WAV/Lua checking code (unless its on-screen output changes)."
---

# Foundation site design workflow

**Scope: the Foundation website's pages and UI.** In scope: every page the build writes from
`templates/` and `static/` (home, the pack list, the coming Pack Hub, the pack creator, docs, 404),
their navigation, header, footer, cards, forms, badges and the stylesheet. Out of scope: `build.py`'s
pack reading and checks, `sources.toml`, `deploy/`, the creator's file-format code (`static/create/
manifest.js`, `zip.js`, the WAV and Lua checks) except where what it shows on screen changes. If a
design task needs one of those changed, do it as a separate, plain change and say so.

You run this yourself, end to end. The lead should not have to name commands, pick agents, collect
references or ask for reviews. Stop for him only on a **product** decision (a fixed rule in
`PRODUCT.md`, removing a feature, anything paid, hosted or needing an account) or when the task itself
says to show him concepts first.

This sits *inside* the Foundation workflow (issue → `fdn claim` → `fdn start` worktree → tests → PR →
review → squash merge). Do the design work in the task's worktree. Never deploy, never merge without
the normal review.

## 0. Classify the change
- **Minor**: copy, one colour/spacing/size value, one control's state, a bug in an existing layout,
  under ~80 changed lines in `templates/` + `static/`, no new page or layout. → **Short path**.
- **Substantial**: a new page or template; a layout or hierarchy change; a restyle of a page or of
  the shared stylesheet; anything ≥ 80 changed lines in `templates/` + `static/`. → **Full path**.
When unsure, take the full path. The Stop hook (`.claude/hooks/design-gate.mjs`) measures the diff and
will not let a substantial change finish without the review record below.

## Tools (all already configured in this repo)
- **Playwright MCP** (`mcp__plugin_playwright_playwright__*`): `browser_resize`, `browser_navigate`,
  `browser_click`/`browser_type`/`browser_press_key`, `browser_take_screenshot`. Always give
  `browser_take_screenshot` an **absolute** `filename` inside your worktree, e.g.
  `<worktree>/.design/<task>/after-1440.png` (relative names land in the main checkout). Then `Read`
  the PNG: you must actually look at it. If the session was started in the main checkout, the MCP
  refuses to write outside it ("outside allowed roots"): use it to drive and inspect the page, and
  take the saved screenshots with Impeccable's `shot` instead (below). Never leave files in the main
  checkout.
- **Screenshots without the MCP**: `.claude/skills/impeccable/scripts/impeccable shot <url>
  --viewport 1440x900,1280x720,390x844 [--full] --out <worktree>/.design/<task>/<page>` writes
  `<W>x<H>[-full].png` per viewport. Use one `--out` folder per page: the names repeat.
- **Impeccable** (`.claude/skills/impeccable/`, Apache-2.0, telemetry off): run
  `.claude/skills/impeccable/scripts/impeccable context` once; read `reference/craft-floor.md` before
  any UI edit; use its playbooks by reading the matching `reference/<command>.md` (`critique`, `audit`,
  `layout`, `typeset`, `polish`, `adapt`, `harden`…).
  Detector: `.claude/skills/impeccable/scripts/impeccable detect http://localhost:<port>/<page>`.
  Its PostToolUse/Stop hooks also scan every UI file you edit.
  **Use Impeccable as a design process, not only as a detector.** A clean detector run says nothing
  about the lead's taste rules (pills, thin buttons, carets, "active" colour, a techy costume): no rule
  covers them. On every full-path task:
  - a new visual world or a new page's concepts: the director follows `reference/new-work.md` and
    `reference/new-work-world.md`, including `impeccable concept-seed` (no skipping the roll);
  - before refining: run `reference/critique.md` (its two isolated assessments, A with
    `reference/critique-rubric.md` and B the detector) on the current pages;
  - while refining: `reference/polish.md`, plus `typeset.md`, `bolder.md`, `layout.md` where they
    apply;
  - record in the PR (and `docs/design-workflow-run.md` for workflow runs) what each step changed.
- **Agents**: `design-director` (direction + concepts) and `design-reviewer` (independent critique of
  screenshots). Start them with the Agent tool; give them the URL(s), the worktree path, the task slug
  and the round number. The reviewer must be a fresh agent, never you and never the director.
- **Servers** (check a port is free first with `lsof -iTCP:<port> -sTCP:LISTEN`; stop what you
  started when done):
  - The site: `python3 build.py` (fetches the pinned pack sources; `--source ../oss-client` reads a
    local checkout instead), then `python3 -m http.server -d dist <port>` in the background. Pages:
    `/`, `/packs/`, `/create/`, `/docs/`, `/404.html`.
  - Concepts: standalone HTML in `design-demo/<task>/` (gitignored), served with
    `python3 -m http.server -d design-demo <port>` at `/<task>/concept-<x>.html`.
- **Placeholder data**: pages for features that don't exist yet (Hub accounts, uploads, zone usage)
  use realistic placeholder data from `docs/design-refs/placeholder-data.md`; never lorem ipsum, never
  invented real people.

## Short path (minor)
1. Screenshot the current state at 1440×900 and 390×844.
2. Read `DESIGN.md` for the tokens involved and `reference/craft-floor.md`; make the change.
3. Rebuild, screenshot again at the same sizes, Read both, compare. Run the detector on the page.
4. Check keyboard/focus if a control changed. Run the tests (`node --test 'tests/create/*.test.mjs'
   'tests/design/*.test.mjs'` and `python3 -m unittest discover -s tests`).
5. In the PR, include the before/after screenshots (copy to `docs/screenshots/` as JPG if it helps
   the lead) and one line on what you checked.
No director or reviewer needed unless the render shows a problem you can't settle.

## Full path (substantial)
1. **Inspect.** Read `PRODUCT.md`, `DESIGN.md`, the issue, and the page's template, CSS and JS.
   Build and serve the site and screenshot the current page at 1440×900, 1280×720 and 390×844. Read them.
2. **References + direction.** Start `design-director` with the task, URLs and screenshots. It reads
   `docs/design-refs/README.md`, picks references, writes `.design/<task>/direction.md`. For a new
   page or a new visual world it follows Impeccable's `reference/new-work.md` / `new-work-world.md`,
   including `concept-seed`, and records the seed in the direction.
3. **Concepts (when warranted).** For a new page or a structural change, ask the director for 2–3
   materially distinct concepts built as `design-demo/<task>/concept-*.html`. Skip concepts for a
   refinement of an existing layout; say so in the record.
4. **Evaluate concepts.** Screenshot each concept at 1440×900 and 390×844 yourself, then start one
   `design-reviewer` with all concept URLs to compare them. Pick the strongest on the job (not on
   novelty). Decide yourself unless the choice changes a product rule, or the task asks for the lead's
   pick (then show him the screenshots and wait).
5. **Implement** the chosen direction in `templates/` and `static/`, keeping every existing function,
   id and link working (the creator's scripts look elements up by id; `build.py` fills `$name`
   placeholders). Keep the site's rules: no external requests (fonts self-hosted), CSP-safe (no inline
   scripts or `style=` attributes the CSP would block), works without JavaScript except the creator.
   Update `DESIGN.md` if you add or change a token or component.
6. **Screenshot** the real page in every relevant state (empty, filled, focused, error, search with no
   results, long names) at 1440×900, 1280×720 and 390×844. Read them all. Fix what is obviously wrong
   before review.
7. **Independent critique.** Start a *new* `design-reviewer` with the URL(s), states to check and
   round number. It takes its own screenshots, scores with Impeccable's critique rubric and returns a
   verdict. Before the first round, also run Impeccable's critique (above) and polish what it finds.
8. **Refine.** Fix every must-fix and the should-fixes that are cheap. Re-screenshot.
   Repeat 7–8 **at most 3 rounds in total**. Stop early on `Verdict: ship`. After round 3, stop and
   list what is still open; don't loop.
9. **Validate.** Functional: click through every link and control on the page, build a pack in the
   creator if it was touched, run the tests. Responsive: 1920×1080, 1440×900, 1280×720, 390×844.
   Accessibility: keyboard only, visible focus, contrast (detector on the URL), text ≥ 12px,
   `prefers-reduced-motion` for every animation (live canvases included), labels on inputs, alt text.
   Performance: a live background must not peg a laptop (pause when off-screen or the tab is hidden).
10. **Record** (required by the Stop hook): write `.design/reviews/<branch with / as ->.md`:

```
# Design review: <page> (#<issue>)
Tier: substantial
Reviewer: design-reviewer
Rounds: <n>
Final verdict: ship            # or: revise (round limit) — then fill Unresolved
Screenshots:
- <absolute path to final PNG, taken after your last edit>
- ...
Concepts: <a/b/c and which was chosen, or "none: refinement">
Functional: <what you clicked, test results>
Responsive: <viewports checked and result>
Accessibility: <keyboard, focus, contrast/detector, motion>
Unresolved:
- <every known deficiency, or "none">
```
   The hook checks: the record exists, names the reviewer, has a final verdict, lists screenshots that
   exist and are newer than your last edit in `templates/` or `static/`, and has the
   Functional/Responsive/Accessibility lines. If a large diff is mechanical (a rename, moving code)
   write `Tier: minor` and `Reason: …` instead; if it is only out-of-scope code (generated data, the
   creator's format checks), write `Tier: out-of-scope` and `Reason: …`. The lead will see that reason
   in the PR.
11. **Present.** In the PR and in your report to the lead: what changed on screen (plain words), the
   final screenshots (copy 1–3 as JPG into `docs/screenshots/`), what the reviewer found and what you
   fixed, and every unresolved deficiency. Then continue the normal PR → review → merge workflow.

## What good looks like here (short)
A neutral, confident home for an open game platform: one live, game-native visual idea per page
(a real canvas, not a stock gradient), type with character, dense facts set precisely, and a clear
next step for each audience (zone owner, author, player). It must not look amateur or "AI-made", and
it must not look like any one zone's site. See `DESIGN.md` for values and taste rules and
`docs/design-refs/README.md` for why. Passing the detector is the floor, not the bar.
