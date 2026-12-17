"""Does each layout an owner picks reach a HUD pack, and does the HUD draw it?

  python3 layout_check.py <pack id> <layout>=<draw log> [<layout>=<draw log> ...]

Each draw log is what oss-bot --draw-log wrote while a bot sat in the arena with that layout set
(oss-client docs/testing.md, "Packs in a bot"). For each layout it checks:

- the zone gave the bot `feature.layout` = that layout (a settings line);
- the pack drew on the HUD;
- what it drew last differs from every other layout's, and holds something no other layout
  draws. Text is compared with its digits blanked, so a clock or a score that moved between two
  runs doesn't count as a difference, and positions are rounded to whole pixels.

It prints one line per layout, then "ok   <pack>: ..." or "FAIL <pack>: ...", and exits 1 on a
failure.
"""

import json
import re
import sys
from pathlib import Path


def read(path: Path):
    """The log's settings lines and the pack drawings, in order."""
    settings, drawings = [], []
    for line in path.read_text("utf-8").splitlines() if path.is_file() else []:
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if "settings" in o:
            settings.append(o["settings"])
        elif "ops" in o:
            drawings.append(o)
    return settings, drawings


OLD_BOT = ("an oss-bot built before oss-client#516 offers pack script API 1, so the zone serves it "
           "none of the API 2 packs, its HUDs among them: build --bin from oss-client main")


def loaded(pack: str, path: Path) -> bool:
    """Whether oss-bot's log beside `path` (<run>.log for <run>.jsonl) says it loaded `pack`."""
    log = path.with_suffix(".log")
    if not log.exists():
        return True  # nothing to tell by: say only that it never drew
    return re.search(rf"pack {re.escape(pack)} [0-9.]+ ready", log.read_text("utf-8", "replace")) is not None


def refused(pack: str, path: Path) -> str:
    """Why oss-bot's log beside `path` says `pack` is inactive (refused, failed its checks), or ""."""
    log = path.with_suffix(".log")
    if not log.exists():
        return ""
    m = re.search(rf"pack {re.escape(pack)} (?:[0-9.]+ is )?inactive: ([^\n]*)", log.read_text("utf-8", "replace"))
    return m.group(1).strip() if m else ""


def shape(op: dict) -> tuple:
    """An op without what changes from moment to moment: digits blanked, positions rounded."""
    out = []
    for k in sorted(op):
        v = op[k]
        if isinstance(v, str):
            v = re.sub(r"[0-9]", "#", v)
        elif isinstance(v, float):
            v = round(v)
        elif isinstance(v, list):
            v = json.dumps(v, sort_keys=True)
        out.append((k, v))
    return tuple(out)


def check(pack: str, runs: list[tuple[str, Path]]) -> tuple[bool, list[str]]:
    lines, drawn, ok = [], {}, True
    for layout, path in runs:
        settings, drawings = read(path)
        got = [s.get("entries", {}).get("feature.layout") for s in settings]
        hud = [d for d in drawings if d.get("pack") == pack and d.get("layer") == "hud" and d.get("ops")]
        if layout not in got:
            lines.append(f"     layout {layout}: the zone gave feature.layout {got[-1] if got else None!r} ({path})")
            ok = False
        elif not hud and refused(pack, path):
            lines.append(f"     layout {layout}: oss-bot was refused {pack}: {refused(pack, path)} "
                         f"({path.with_suffix('.log')})")
            ok = False
        elif not hud and not loaded(pack, path):
            lines.append(f"     layout {layout}: oss-bot never loaded {pack} ({path.with_suffix('.log')}). "
                         f"Known: {OLD_BOT}")
            ok = False
        elif not hud:
            lines.append(f"     layout {layout}: {pack} never drew on the HUD ({path})")
            ok = False
        else:
            drawn[layout] = {shape(op) for op in hud[-1]["ops"]}
            lines.append(f"     layout {layout}: the zone gave it, and {pack} drew {len(hud[-1]['ops'])} call(s)")
    for layout, shapes in drawn.items():
        others = [s for l, s in drawn.items() if l != layout]
        if any(shapes == o for o in others):
            same = [l for l, s in drawn.items() if l != layout and s == shapes]
            lines.append(f"     layout {layout}: draws the same as {', '.join(same)}")
            ok = False
        elif not shapes - set().union(*others):
            lines.append(f"     layout {layout}: draws nothing the other layouts don't")
            ok = False
    if ok:
        lines.append(f"ok   {pack}: each of {', '.join(l for l, _ in runs)} reaches it and draws its own HUD")
    else:
        lines.append(f"FAIL {pack}: not every layout reaches it or draws its own HUD")
    return ok, lines


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) < 3 or not all("=" in a for a in argv[1:]):
        raise SystemExit(__doc__.split("\n\n")[1])
    runs = [(a.split("=", 1)[0], Path(a.split("=", 1)[1])) for a in argv[1:]]
    ok, lines = check(argv[0], runs)
    print("\n".join(lines))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
