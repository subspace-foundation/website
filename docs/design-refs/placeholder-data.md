# Placeholder data for Hub designs

The Pack Hub's back end (accounts, uploads, zone usage, moderation) doesn't exist yet. Concepts and
mock pages use this data so every design shows the same, realistic world. Real packs come from
`dist/packs/packs.json` after `python3 build.py`; everything else here is invented and marked as such
on any page that ships before the back end does.

## Real packs (from the pinned oss-client examples)
| pack_id | Name | Contains |
|---|---|---|
| `example.arena-clock` | Arena Clock | script (HUD panel) |
| `example.big-ship` | Big Ship | ship sheet |
| `example.chimes` | Chimes | script + sounds |
| `example.kill-streak` | Kill Streak | script + sounds |
| `example.voice-menu` | Voice Menu | script (menu, zone channel) |
| `example.zone-commands` | Zone Commands | script (HUD panel, command discovery) |
All are by "Open SubSpace contributors", GPL-2.0-or-later, API 1, version 1.0.0.

## Invented packs (for lists that need more than six)
| pack_id | Name | Author | One line | Kind | State |
|---|---|---|---|---|---|
| `nova.flag-timer` | Flag Timer | nova | Shows how long your team has held each flag. | HUD | Verified · API 1 |
| `orbit.killfeed-plus` | Killfeed Plus | orbit | Kill feed with weapon, bounty and streak. | HUD | Verified · API 1 |
| `kestrel.warbird-classic` | Warbird Classic HD | kestrel | A redrawn Warbird sheet at 2×. | ship art | Verified · API 1 |
| `tarn.ball-cam` | Ball Cam | tarn | Arrow to the ball in powerball arenas. | HUD | Needs update for API 2 |
| `quill.duel-ladder` | Duel Ladder | quill | !challenge, !accept and a ladder panel. | commands + HUD | Verified · API 1 |
| `ember.retro-sounds` | Retro Sounds | ember | The 1997 sound set, re-recorded. | sounds | Checks failed (WAV over limit) |
| `lumen.minimap-trails` | Minimap Trails | lumen | Short trails behind teammates on the radar. | HUD | Verified · API 1 |
| `harbor.welcome-panel` | Welcome Panel | harbor | A zone's rules and links on first join. | HUD | Verified · API 1 |

## Invented zones (as users of packs)
Never use real zone names in mocks. Player counts are "now / peak this week".
| Zone | Players | Uses |
|---|---|---|
| Nebula Run | 34 / 61 | arena-clock, kill-streak, killfeed-plus |
| Iron Reach | 18 / 40 | duel-ladder, zone-commands |
| Polaris Ball | 12 / 25 | ball-cam, chimes |
| Night Shift | 9 / 22 | kill-streak, voice-menu, minimap-trails |
| Long Haul | 4 / 11 | big-ship, welcome-panel |

## Versions (example: Kill Streak)
| Version | Date | API | Size | Notes |
|---|---|---|---|---|
| 1.0.0 | 2026-12-02 | 1 | real (packs.json) | First release |
| 0.9.2 | 2026-11-24 | 1 | 6.1 KB | Tone rises from the second kill |
| 0.9.0 | 2026-11-18 | 1 | 5.8 KB | !streak command |

## Check report (example rows)
The limits, budgets and sizes below are illustrative. Take the real values from
`subspace-extensions/spec/pack-format.md` and `LIMITS` in `static/create/manifest.js` before a page ships.

| Check | Passed example | Failed example |
|---|---|---|
| Manifest | 12 fields valid, API 1 | `version` "1.0" is not x.y.z |
| Files and hashes | 4 files, every SHA-256 matches | `sounds/hit.wav` is listed but missing |
| Content hash | `a4fb…21ba` | — |
| Scripts (LuaLS, API 1 stubs) | 0 errors, 0 warnings | `oss.hud_txt` is not part of API 1 (did you mean `oss.hud_text`?) |
| Headless run | loaded in 41 ms, 0 errors, within budget | `on_kill` ran over its 2 ms budget |
| Limits | 6.4 KB of 1 MB, types allowed | `sounds/loop.wav` is 1.4 MB, over the 512 KB sound limit |

## Authors (invented handles only)
nova, orbit, kestrel, tarn, quill, ember, lumen, harbor. No real people's names or avatars.
