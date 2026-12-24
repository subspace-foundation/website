# Changes

## 0.2.2

- The README says "bundle" where it said "feature" (website#368). The module is 0.2.2, changed
  only in its version (oss-server#551); the pack is 0.2.1's.

## 0.2.1

- The HUD's layout: the Hold Base HUD 1.1.1 (oss-client#357 and #362) offers classic, minimal and
  big-score, and the zone, or an arena's owner, picks one; unset, it is classic.
- The Hold Base HUD draws in an arena that installs the bundle: the module (0.2.1) names its HUD
  pack in its manifest, `hud = "foundation.hold-base-hud"`, so the round's state, banners and
  marker reach it rather than `foundation.round-hud` (oss-server#264).
- 0.2.0 was never signed or published; 0.2.1 takes its place, since a bundle's version is its
  module's.

## 0.1.0

- First release in the catalogue: the Hold the base module (lua-server-api 0.8, owner regions with 0.9)
  with its HUD pack, and owner settings (feature-bundle 0.4.0).
