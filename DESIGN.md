# Open SubSpace Foundation site — design system

The visual system for every page of the Foundation site. Read `PRODUCT.md` first (who it is for, fixed
rules). When you change a value in `static/site.css`, change it here in the same PR. References and the
reasoning behind them: `docs/design-refs/README.md`.

Status (2026-12-05): concept A "Radar Room" is built into the shipped site (`templates/`,
`static/site.css`, `static/site.js`): home = the Hub front under the wordmark "Foundation", the pack
list, a page per pack, Create, Docs and 404, all from real data. The tokens below are concept A's.
Fonts are self-hosted in `static/fonts/` (latin, variable weight, OFL). What the shipped
site does not show yet, and why, is under "Shipped today" at the end.

## The lead's taste (fixed; from the lead's review of zone-site sketches, 2026-12-04)
These come from what the lead rejected and what they liked. They are rules, not suggestions.
1. **Nothing that looks amateur or "screams AI".** Sketches were rejected for that. In practice: no
   stock purple/blue gradients, no three-up cards with an icon tile on top, no glassmorphism, no emoji
   as icons, no pill-badge confetti, no "Unlock / Empower / Seamless" copy, no centred paragraphs, no
   decorative blobs. If a section could be dropped into any SaaS template, redo it.
2. **Advanced, modern techniques that work together.** What was liked: a live canvas behind the hero
   (a starfield bending around a lens), a live radar band with ships moving, real type with character
   (an expanded grotesk display with a tight text face). Use real-time canvas or (self-hosted,
   muted, looping, no controls) video as the backdrop instead of gradients and cards. The techniques
   must serve one idea per page, not pile up.
3. **No side-by-side "us vs them" comparisons.** No feature checklists against other games, zones or
   tools. Say what it does; show it working.
4. **No links out to videos.** No "Watch on YouTube" buttons, no embedded players. Motion lives on the
   page, rendered live or as a short self-hosted loop.
5. **No pills** (the lead, 2026-12-05: "pill buttons are too AI"). Buttons, badges, tags, selects and
   inputs are squared with a small radius (see Space and shape). Only toggle switches and dots are round.
6. **Solid, substantial controls, never thin or amateur** (rules 6–9 are from the lead's earlier site
   reviews). A button is a solid key with real weight, an
   inner edge and a pressed state; no transparent hairline outlines standing in for buttons, no
   glaring white slabs.
7. **Site-style dropdowns and carets.** One caret everywhere (10×6, 1.5px stroke, muted), the select's
   caret in its own cell; no browser-default selects. Menus close on scroll and never float fixed.
8. **No unexplained "active" colour.** No green or cyan light that means "on" or "selected" without a
   word beside it. Selection is shown with the raised surface and ink; green is only for passed checks.
9. **No cliché techy look; nothing bright or busy.** No mono as decoration, no glowing edges, no
   status-light dots for atmosphere, no neon. Quiet chrome, one bright thing per view.

A clean Impeccable detector run says nothing about rules 1 and 5–9: it has no rule for pills, thin
buttons or a techy costume. Check them by eye on the render, every time.

A zone-site prototype the lead liked is the reference for *quality and technique*, not for look: don't reuse
its name, its wordmark treatment (Archivo Expanded at 125% width), its coral "live" red or its layout.
The Foundation is neutral and must not look like any zone's site.

## Direction: "the open sky the zones fly in"
The Foundation is the space every zone shares. The site's ground is deep space; its live elements are
the game's own visual language shown honestly: a radar plot, ships as blips, a starfield, pack effects
running. Over it, the Hub is an **instrument for choosing packs**: precise, dense where it needs to be,
quiet chrome.

Three rules carry the identity:
1. **One live thing per page, made from the game.** Home: a live sky/radar with real ship behaviour.
   Hub: the pack's own effect running in its card or page header. Creator: the ship sheet spinning,
   the sound's waveform. Never a decorative animation that isn't about the game or the pack.
2. **Facts set like instruments.** Versions, API ranges, hashes, sizes and counts are tabular, aligned,
   and readable at a glance. Trust (Verified, the check report, licence, hash) is a first-class part
   of every pack, never fine print.
3. **Quiet chrome, bright signal.** Brightness and saturation go to live content and to the one action
   per view. Panels, borders and nav stay low.

## Colour (*provisional*)
Dark is the primary theme (the game is played on a black field). A light theme for long reading
(docs, creator) is optional and decided with the concepts.

| Role | Value | Use |
|---|---|---|
| Space ground | `#06070B` | page background, behind live canvases |
| Surface | `#0C0F16` | panels, pack rows, inputs' wells |
| Raised | `#131826` | hover, selected filter, secondary buttons |
| Hairline | `#1C2232` | borders, dividers, table rules |
| Ink | `#EEF1F6` | primary text, the primary button's fill |
| Muted ink | `#9AA3B5` | labels, secondary text (≥ 7:1 on surface) |
| Signal (one accent) | chosen with the concept (*not* a zone's colour, e.g. that prototype's coral `#FF4D3A`) | links in body, focus ring, the live dot |
| Verified | a single green, e.g. `#5BD49A` | the Verified badge and passed checks only |
| Warning | `#F5B94A` | checks with warnings, "needs update for API x.y" |
| Error | `#FF6B5E` | failed checks, form errors |
| Ship colours | yellow `#FFD447`, blue `#6FC3FF` | inside live game renders only (ships, radar), not on UI |

Rules:
- Verified green means *passed the pipeline for API x.y* and nothing else; never use it for "popular",
  "featured" or decoration.
- One primary action per view (the ink key); everything else secondary.
- The signal colour (`#46E0EE`, chosen in concept A) is for the focus ring and link underlines only,
  never a "selected" or "live" state.
- No gradients as fills. Depth comes from the live layer under the content and from surface steps.
  A soft vignette or fade so text reads over a canvas is fine.

## Typography (*provisional*)
- **Display**: a grotesk with character, used large and tight (letter-spacing −0.02em, line-height
  ~0.95), weights 700–900. Candidates (all SIL OFL, self-hostable): Archivo at normal or semi-expanded
  width (not 125%), Schibsted Grotesk, Hanken Grotesk. The concepts each pick one; the chosen one is
  recorded here.
- **Text**: a tight, legible sans: Inter Tight or Hanken Grotesk, 16–17px/1.55, weight 400–500.
- **Mono** for ids, versions, hashes and code: JetBrains Mono or the system mono stack.
- **Numbers**: `font-variant-numeric: tabular-nums` everywhere a number can change or sits in a column.
- Never below 12px; 12px only for badges and table captions. Body line length 60–75ch.
- Fonts are self-hosted woff2 in `static/fonts/` with their OFL licence files; at most 2 families
  plus mono, subset to Latin. (Concept pages may load them from Google Fonts while exploring.)

## Space and shape
- Spacing steps: **4, 8, 12, 16, 24, 32, 48, 64, 96**. Section rhythm on long pages 64–112px.
- Radii, one corner family: `--r-s` **3px** (badges, tags, kbd, code, thumbnails), `--r` **4px**
  (buttons, inputs, selects, search, rows' controls, small boxes), `--r-l` **6px** (panels, the pack
  list, live stages, cards, the phone filter sheet). `999px` only on toggle switches; `50%` only on dots
  and radio marks. Nothing else is round.
- Elevation by surface step and hairlines. Controls get a little depth of their own: a lit top inner
  edge, a darker base edge and a short soft drop (offset, blurred; never a hard offset block shadow).
- Page width: full-bleed live sections; text content max ~1200px; reading columns ~70ch.

## Components (to design in the Hub concepts)
- **Header**: text wordmark **"Foundation"** (the Hub is the home page of the Foundation site; never
  "Open SubSpace" and never a zone's mark), nav (Packs, Create, Docs, GitHub as a quiet text link),
  "Sign in" for authors only, as a small secondary key. Leave room in the nav for "Modules" (ASSS
  modules, later); don't design it yet.
- **Home = the Hub front**: the live radar hero leads straight into the pack list (heading, a search
  that opens the browse page, the latest packs in the same columns), then the audience routes. No
  separate marketing page; room below the list for a later featured zone, not designed yet.
- **Pack list**: one grid for a head row and every row, so facts sit in real columns:
  preview · Pack (name, pack id in mono, two-line summary, kinds · author · licence) · Checks · Version
  · API · Zones · Size · Updated · details caret. Head row 36px, 12px uppercase muted labels; numbers
  tabular, right-aligned. The details caret opens an inline panel: a larger live preview, pack id,
  hash, licence, Open and Download. Below 1360px the preview column drops; on phones the row stacks
  (name, summary, badge, version and zones with their labels). Scannable in a list of 50.
- **Verified mark** (the lead's pick, 2026-12-05): the radar **blip in its range ring**, glyph only.
  No words beside it: never "Verified", never "API 1". Green (`--ok`), 16px in lists, 20px in a 32px
  hit area on the pack page, where it links to the check report. Hover and keyboard focus open a
  site-styled tip (CSS `::after` from `data-tip`, so it works under the CSP; not `title`):
  "Verified pack: passed every check for the API it needs. Not a review of quality." The same words are
  its `aria-label` (`role="img"`, `tabindex="0"` when it is not a link). In a list row the tip opens to
  the right so the list's clip never cuts it. It means exactly "passed every check for that API",
  never quality or popularity, and it is shown only where that is true: only when the site runs every
  check (manifest, files, content hash, scripts with LuaLS, a headless run, limits).
  **States that ask someone to act keep their words** on a plate (`--r-s` corners, a dark tint of
  their colour, a 1px edge): "Needs update for API 2" in amber with the blip; "Checks failed · Limits"
  in red with the six-cell report (passed cells green, the failed one red in its slot). A pack whose
  latest version failed is not offered to zones: its details show why and link the check report, with
  no Download (decided in round 2; revisit when moderation is designed). The candidates (six checks,
  plot lock, blip) and the states were drawn on concept A's badge sheet (local evidence, not in git).
- **Check report**: one row per check (manifest, hashes, LuaLS, headless run, limits), pass/warn/fail
  in words and colour, the message in plain language, expandable detail.
- **Version list**: version, date, API range, size, hash (copyable, truncated in the middle), notes.
- **Zones using it**: zone name and player count; names are equal, no zone gets special styling.
- **Search and filters**: one search field with instant results; filters for what the pack changes
  (HUD, sounds, ship art, chat/commands), API version, passed every check.
- **Upload drop zone and publish steps**: drop → checks run live (each row ticks in) → report → publish.
- **Primary button**: a solid ink key: fill `#DFE3EA`, dark text, 600 weight, 44px (36px small),
  `--r` corners, border lighter on top and darker below, inset top highlight, inset 2px base shade,
  a short soft drop; hover lighter, pressed darker with the inset reversed and a 1px sink.
- **Secondary button**: the same key in the panel colour (`#161C2A`, edges `#2E3752/#262E45/#1B2133`),
  not a transparent outline. **Disabled**: stays solid (`#232A3A`, text `#B7BECC`) and the reason is
  written next to it. **Link**: ink with underline offset 4px.
- **Select**: the secondary key with the caret in its own 32px cell behind a hairline divider.
- **Search field**: `--r` corners, icon left, only the `/` key hint inside; the result count lives in
  the list bar, never inside the field.
- **Code block** (creator, pack page source peek): surface well, mono 14px/1.7, a small syntax palette.

## Live visuals (rules for canvas and video)
- Canvas renders game-true content (stars, blips, radar sweep-free plots, pack effects), at the
  device pixel ratio, capped at 2× and ~60fps; pause when off-screen (IntersectionObserver) or the tab
  is hidden.
- `prefers-reduced-motion: reduce`: draw one still frame, no animation.
- Without JavaScript the page still reads: a still poster (CSS background or `<img>`) sits under the
  canvas.
- Video, if used: self-hosted, short, muted, `playsinline loop`, no controls, a poster frame, ≤ 2 MB.
- Text over a live layer gets a fade/vignette so contrast stays ≥ 4.5:1 at every frame.

## Interaction
- Keyboard first: `/` focuses search on the Hub; Enter opens; Esc clears. Tab order follows reading
  order. Focus always visible (2px outline in the signal colour, offset 2–3px).
- Motion for UI 120–220ms ease-out; no looping animation in chrome other than the one live element.
- Feedback for every action within a frame; checks report progress row by row.
- Touch targets ≥ 44px on phones.

## Responsive
- Desktop 1280–1920 is the main case for the Hub and creator; check 1440×900 and 1920×1080.
- 1280×720: nothing clips; live hero shrinks, text stays readable.
- Phone 390×844: home and pack pages must be good, browse usable; the creator may be desktop-first but
  must not overflow.

## Technical constraints that shape design
- **CSP** (`deploy/Caddyfile.snippet`): `default-src 'none'; script-src 'self'; style-src 'self';
  img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'` (the home search is a GET
  form to `/packs/`). So: no inline `<style>`, `style=""` or `<script>` (the build tests check); no
  `data:` images (SVGs live in `static/`); add `media-src 'self'` if video is used.
- **Every page works without the script.** Lists, links and downloads are in the HTML; `static/site.js`
  adds the radar, the previews, search and sort, and the phone menu (without it the menu shows inline).
- No external requests, no analytics, no third-party embeds.
- Static pages: anything dynamic (search) works on `packs.json` in the browser.

## Do / don't (quick check for reviewers)
- Do: name our builds as `PRODUCT.md` "Names" says: "SubSpace Foundation Client" / "Server" first
  on a page, then "Foundation Client" / "Server"; repo links keep their oss-* names.
- Do: feature Wormhole on home in one band, a guest that never becomes a second hero
  (`PRODUCT.md` "Featured zone, no mascot").
- Do: one live, game-made visual per page that the layout is built around.
- Do: make trust facts (Verified, API range, hash, licence) easy to find and read.
- Do: give each audience its next step in plain words.
- Don't: gradients, glass, icon tiles, emoji, generic card grids, stock illustrations, comparison
  tables, video links, any zone's branding, "Welcome to…" copy.

## Shipped today
Concept A's tokens and components, with only what the real data supports:
- **Pack rows**: preview · Pack (name, id, summary, contents · authors · licence) · Version · API ·
  Size. No Checks, Zones or Updated columns: zones, dates and version history do not exist yet.
- **Pack page**: the facts from the zip (version, API, sizes, contents, licence, SHA-256 and pack id
  with Copy, authors, source) and a Download key; a "Checks" section with the three checks the build
  runs (manifest, files and their SHA-256, the pack hash), saying it does not run the scripts.
- **No Verified mark yet.** `build.py` checks the manifest and every file's hash, the way a client
  does, and nothing else: no LuaLS, no headless run. The mark stays off until the build runs the full
  pipeline (oss-pack in CI); a build test fails if a page shows it.
- **Not shown** because nothing real stands behind them: zones using a pack, accounts, Sign in,
  upload/publish, "Add to my zone", version history.
- **Featured zone band** (home): a `--surface` panel split 4:8. Left, on `--ground`, Wormhole's mark:
  the in-game wormhole (`static/art/wormhole.png`, 24 frames of 80 px, one loop every 2.5 s with
  CSS `steps(24)`, scaled in whole pixels with `image-rendering: pixelated`; reduced motion holds
  frame 1) over the word "WORMHOLE" in Archivo 800 caps, nothing else (the lead dropped the
  "SUBSPACE" kicker, 2026-12-06). Right: the facts as a `.dl` and the primary key. The play page's
  condensed face is not one of the site's fonts, so the word uses Archivo. Game graphics are credited in the footer: "SubSpace and Continuum graphics belong to their
  authors."
- **The Wormhole logo is one reusable asset** in `static/art/`: `wormhole.png` (the strip),
  `wormhole-still.png` (frame 1, for an `<img>` or poster) and `wormhole.css`: `wormhole-logo` (the
  lockup: `wormhole-mark` over `wormhole-word`, or beside it with `.is-row`) and `wormhole-mark` on
  its own, sized with `--wormhole-size` in multiples of 80px (the word scales with it; optional
  `--wormhole-font`, `--wormhole-ink`), reduced motion holds frame 1. The stylesheet needs nothing
  from `site.css` and points only beside itself, so Wormhole's play page copies the three files and
  shows the same logo in its header in place of its ◆. `base.html` links it.
- **Fonts**: Archivo, Inter Tight and JetBrains Mono are self-hosted in `static/fonts/` with their OFL
  licences (the lead approved these three files: latin, variable weight only). Archivo's file has no
  width axis, so the display face renders at normal width; `font-stretch: 112%` waits for a width-axis
  file, which is a new download for the lead to approve.
