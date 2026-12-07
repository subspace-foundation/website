"""Read oss-pack's LuaLS stubs (client.lua, sandbox.lua) into the pack creator's API list.

Each stub function becomes one entry: its group, name, signature, the text to insert, and its
doc comment. Hooks (global `on_*` functions) insert a skeleton to fill in; functions insert a
call. The stubs are the editor-completion files the client's API is checked against, so the
creator's panel says exactly what an editor with LuaLS would.
"""

from __future__ import annotations

import re
from pathlib import Path

FUNC = re.compile(r"^function\s+([A-Za-z_][A-Za-z0-9_.]*)\s*\(([^)]*)\)\s*end\s*$")
PARAM = re.compile(r"^---@param\s+([A-Za-z_][A-Za-z0-9_]*)(\??)\s+(\S+)(?:\s+(.*))?$")
RETURN = re.compile(r"^---@return\s+(\S+)(?:\s+(.*))?$")
VERSION = re.compile(r"^--\s+([a-z-]+ \d+\.\d+\.\d+)\s*$")

# Draw is the type of the `g` / `ui` passed to the drawing hooks; scripts call `ui.text(...)`.
DRAW_PREFIX = "Draw."


def parse(text: str) -> dict:
    """{'version': 'lua-client-api 0.6.0' or None, 'entries': [...]} for one stub file."""
    version = None
    entries = []
    doc: list[str] = []
    params: list[dict] = []
    returns: list[str] = []
    for raw in text.splitlines():
        line = raw.rstrip()
        if version is None and (m := VERSION.match(line)):
            version = m.group(1)
            continue
        if m := PARAM.match(line):
            params.append({"name": m.group(1), "optional": bool(m.group(2)), "type": m.group(3),
                           "doc": (m.group(4) or "").strip()})
            continue
        if m := RETURN.match(line):
            returns.append(m.group(1) + (f" {m.group(2).strip()}" if m.group(2) else ""))
            continue
        if line.startswith("---@"):
            # class, field, alias and the like: not part of a function's docs
            doc, params, returns = [], [], []
            continue
        if line.startswith("---"):
            doc.append(line[3:].strip())
            continue
        if m := FUNC.match(line):
            name, args = m.group(1), [a.strip() for a in m.group(2).split(",") if a.strip()]
            entries.append(entry(name, args, " ".join(d for d in doc if d), params, returns))
        doc, params, returns = [], [], []
    return {"version": version, "entries": entries}


def entry(name: str, args: list[str], doc: str, params: list[dict], returns: list[str]) -> dict:
    sig_args = []
    for a in args:
        p = next((p for p in params if p["name"] == a), None)
        sig_args.append(f"{a}{'?' if p and p['optional'] else ''}: {p['type']}" if p else a)
    ret = f" -> {', '.join(returns)}" if returns else ""
    if "." not in name and name.startswith("on_"):
        group, shown = "Hooks", name
        insert = f"function {name}({', '.join(args)})\n  \nend\n"
    elif name.startswith(DRAW_PREFIX):
        group, shown = "Drawing", "ui." + name[len(DRAW_PREFIX):]
        insert = f"{shown}({', '.join(args)})"
    else:
        group, shown = name.split(".")[0] if "." in name else "Globals", name
        insert = f"{name}({', '.join(args)})"
    return {
        "group": group,
        "name": shown,
        "signature": f"{shown}({', '.join(sig_args)}){ret}",
        "insert": insert,
        "doc": doc,
        "params": [p for p in params if p["doc"]],
    }


OPTION_ROW = re.compile(r"^\|\s*`([a-z_]+)`\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$")
LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")


def spec_options(spec_text: str) -> list[dict]:
    """The drawing options from the client API spec's "More options" table, for the pack
    designer's help: [{'name', 'on', 'values'}], with markdown links reduced to their text."""
    out = []
    inside = False
    for line in spec_text.splitlines():
        if line.startswith("### "):
            inside = line.strip() == "### More options"
            continue
        if inside and (m := OPTION_ROW.match(line)):
            out.append({"name": m.group(1), "on": LINK.sub(r"\1", m.group(2)),
                        "values": LINK.sub(r"\1", m.group(3))})
    return out


def build_api(luals_dir: Path) -> dict:
    """The creator's api.json from a luals folder holding client.lua and sandbox.lua, plus the
    drawing options from spec/lua-client-api.md when the folder has it."""
    out = {"versions": [], "entries": [], "options": []}
    spec = luals_dir / "spec" / "lua-client-api.md"
    if spec.exists():
        out["options"] = spec_options(spec.read_text("utf-8"))
    for fname in ("client.lua", "sandbox.lua"):
        f = luals_dir / fname
        if not f.exists():
            raise FileNotFoundError(f"{f} is missing")
        parsed = parse(f.read_text("utf-8"))
        if parsed["version"]:
            out["versions"].append(parsed["version"])
        out["entries"].extend(parsed["entries"])
    names = {e["name"] for e in out["entries"]}
    # If the stubs' format changed under this parser, fail the build rather than show a thin list.
    for must in ("on_load", "on_tick", "oss.send", "ui.text", "timer.after"):
        if must not in names:
            raise ValueError(f"{must} not found in {luals_dir}; has the stub format changed?")
    return out
