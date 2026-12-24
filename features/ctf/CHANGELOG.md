# Changes

## 0.2.3

- The README says "bundle" where it said "feature" (website#368). The module is 0.2.3, changed
  only in its version (oss-server#551); the pack is 0.2.2's.

## 0.2.2

- The CTF HUD draws in an arena that installs the bundle: the module (0.2.2) names its HUD pack in
  its manifest, `hud = "foundation.ctf-hud"`, so the round's state, banners and markers reach it.
  Before, with no HUD pack configured for the arena, they went to `foundation.round-hud`, which the
  bundle doesn't ship, and the CTF HUD drew nothing (oss-server#264). The pack is 0.2.1's.

## 0.2.1

- The HUD draws the layout picked in the Hub: the CTF HUD 1.1.2 reads the pack choice as the zone
  stores it, `feature.layout` (oss-client#358). The CTF HUD 1.1.1 read `layout`, so it always drew
  classic. The module is 0.2.1, unchanged
  but for its version (oss-server#253).

## 0.2.0

- The HUD's layout: the CTF HUD pack 1.1.1 offers classic, minimal and big-score, and the zone, or
  an arena's owner, picks one with the pack choice `layout` (feature-bundle 0.5.0). Unset, it is
  classic, the HUD as 0.1.0 drew it.
- A carried flag's row no longer runs into the flag's label: the rows are wider, the label is short
  while the flag is carried, and a long carrier's name is cut with `..`.
- The module's win banner names the winning team's frequency, so the HUD colours it as that team.

## 0.1.0

- First release in the catalogue: the Capture the flag module (lua-server-api 0.8, owner regions with 0.9)
  with its HUD pack, and owner settings (feature-bundle 0.4.0).
