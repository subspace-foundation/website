# Design tools: what is installed, how it runs, what it costs

The site's design workflow (`.claude/skills/foundation-site-design/SKILL.md`) uses the pieces below.
It was ported from another Foundation project's design workflow, with the scope and paths changed to this
site. All of it runs locally and is free: no accounts, no paid services. Nothing here deploys or
hosts anything.

## Installed and on

| Piece | Where | What it does | Cost / account |
|---|---|---|---|
| **Impeccable** 4.13.2 (Apache-2.0, [pbakaus/impeccable](https://github.com/pbakaus/impeccable)) | `.claude/skills/impeccable/` (with its `LICENSE` and `NOTICE`), 5 `impeccable-*` agents in `.claude/agents/`; the engine binary is downloaded on first use to `~/.impeccable/bin/` and checked against `scripts/engine-checksums.txt` | Design playbooks (critique, audit, layout, typeset, polish, adapt…), an anti-slop detector, `shot` for screenshots | Free, no account. Telemetry **off** (`.impeccable/config.json`; also set it in `~/.impeccable/config.json` on a new machine), which also skips its online "catalog worlds". |
| Impeccable hooks | `.claude/settings.json` (SessionStart, PostToolUse on Edit/Write, Stop) | Scans every UI file an agent edits and hands findings back | Local only |
| **Playwright MCP** | the `playwright@claude-plugins-official` plugin, enabled for this repo in `.claude/settings.json` (the same plugin the Foundation's other projects use) | Real Chromium: navigate, click, type, resize, screenshot rendered pages | Free, local. Screenshots must use absolute paths inside your worktree; relative ones land in `<repo>/.playwright-mcp/` (gitignored). |
| `design-director` agent | `.claude/agents/design-director.md` | Direction, references, 2–3 distinct concepts | Uses the session's model |
| `design-reviewer` agent | `.claude/agents/design-reviewer.md` | Independent critique from its own screenshots; can't edit files | Uses the session's model |
| `foundation-site-design` skill | `.claude/skills/foundation-site-design/SKILL.md` | The orchestration: short path / full path, max 3 review rounds | — |
| Prompt nudge | `.claude/hooks/design-nudge.mjs` (UserPromptSubmit) | Reminds the session to use the skill when a request sounds like site UI work | Local |
| Design gate | `.claude/hooks/design-gate.mjs` (Stop), tested in `tests/design/design-gate.test.mjs` (run in CI) | A substantial change in `templates/` + `static/` (≥ 80 lines or a new template) can't finish without `.design/reviews/<branch>.md`: reviewer, verdict, fresh screenshots, functional/responsive/accessibility lines. Reminds twice, then lets the turn end with a visible warning so it can't loop forever (the count resets once the record is complete). It is a strong nudge, not a lock: it checks the session's working folder (the task worktree), and `Tier: minor` / `Tier: out-of-scope` are self-declared with a reason that shows in the PR. | Local |
| Product and design brief | `PRODUCT.md`, `DESIGN.md`, `docs/design-refs/` | Who the site is for, the lead's taste rules, tokens, references, placeholder data for the Hub | — |

Local evidence (screenshots, concepts, review records) lives in `.design/` and `design-demo/`, both
gitignored. Screenshots and concept pages never go into git: attach the 1–3 worth showing to the PR
or the report to the lead instead.

Serving while designing: `python3 build.py && python3 -m http.server -d dist <port>` for the site,
`python3 -m http.server -d design-demo <port>` for concepts.

### Update or remove
- Update Impeccable: `npx impeccable update` in the repo root, review the diff, update the version in
  `NOTICE` and here, commit.
- Turn the gate off for one run: `claude --settings '{"disableAllHooks": true}'` (turns off all hooks,
  including Foundation's; use sparingly). Lower/raise its threshold with `DESIGN_GATE_LINES`.
- Remove Impeccable: delete `.claude/skills/impeccable`, the `impeccable-*` agents and its hook entries.

## Not added
- **Google Stitch MCP**: needs the lead's Google account and API key, and sends the brief to Google
  Not needed: concepts are built as real HTML.
- **Figma MCP**: nobody here designs in Figma.
- **Visual-regression screenshots in CI**: worth it once the revamp settles; the live canvases change
  every frame, so they'd need a reduced-motion still mode first.
