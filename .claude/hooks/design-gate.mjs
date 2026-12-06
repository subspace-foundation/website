#!/usr/bin/env node
// Stop hook: a substantial frontend change can't be called done without a design review record.
// See .claude/skills/foundation-site-design/SKILL.md. Exports check() for tests/design/design-gate.test.mjs.
// Frontend = the site's templates/ and static/ (the built dist/ and concept pages in design-demo/ don't count).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LINES = Number(process.env.DESIGN_GATE_LINES || 80);
const MAX_BLOCKS = 2; // remind twice, then let the turn end with a visible warning (no endless loops)

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
export const FRONT_DIRS = ['templates/', 'static/'];
export const isFront = (f) => FRONT_DIRS.some((d) => f.startsWith(d)) && !f.includes('/design-demo/');

export function recordPath(repo, branch) {
  return path.join(repo, '.design', 'reviews', `${branch.replace(/[\/\\]/g, '-')}.md`);
}

// Returns { substantial, lines, files, record, problems[] }.
export function check(dir, base) {
  let repo;
  try { repo = git(dir, 'rev-parse', '--show-toplevel'); } catch { return { substantial: false, problems: [] }; }
  if (!base) {
    for (const ref of ['origin/main', 'main']) {
      try { base = git(repo, 'merge-base', 'HEAD', ref); break; } catch {}
    }
  }
  if (!base) return { substantial: false, problems: [] };
  const files = new Map(); // path -> changed lines
  let newPage = false;
  for (const line of git(repo, 'diff', '--numstat', base).split('\n').filter(Boolean)) {
    const [a, d, f] = line.split('\t');
    if (isFront(f)) files.set(f, (Number(a) || 0) + (Number(d) || 0));
  }
  for (const line of git(repo, 'diff', '--name-status', '--diff-filter=A', base).split('\n').filter(Boolean)) {
    const f = line.split('\t')[1];
    if (isFront(f) && f.endsWith('.html')) newPage = true;
  }
  for (const f of git(repo, 'ls-files', '--others', '--exclude-standard', '--', ...FRONT_DIRS).split('\n').filter(Boolean)) {
    if (!isFront(f)) continue;
    try { files.set(f, fs.readFileSync(path.join(repo, f), 'utf8').split('\n').length); } catch {}
    if (f.endsWith('.html')) newPage = true;
  }
  const lines = [...files.values()].reduce((s, n) => s + n, 0);
  const substantial = newPage || lines >= LINES;
  const out = { substantial, lines, files: [...files.keys()], problems: [] };
  if (!substantial) return out;

  let branch = 'HEAD';
  try { branch = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'); } catch {}
  const rec = recordPath(repo, branch);
  out.record = rec;
  const p = out.problems;
  if (!fs.existsSync(rec)) {
    p.push(`no review record at ${path.relative(repo, rec)}`);
    return out;
  }
  const text = fs.readFileSync(rec, 'utf8').replace(/[*_`]/g, ''); // tolerate markdown bold/code
  const tier = text.match(/^Tier:\s*(minor|out-of-scope)\b/mi);
  if (tier) {
    if (!/^Reason:\s*\S/mi.test(text)) p.push(`record says "Tier: ${tier[1]}" but gives no "Reason:"`);
    return out;
  }
  if (!/^Reviewer:\s*design-reviewer/mi.test(text)) p.push('record has no "Reviewer: design-reviewer" line (the independent review)');
  const verdict = text.match(/^Final verdict:\s*(\w+)/mi);
  if (!verdict) p.push('record has no "Final verdict:" line');
  else if (verdict[1].toLowerCase() !== 'ship' && !/^Unresolved:\s*\n\s*-\s*(?!none)\S/mi.test(text)) {
    p.push(`final verdict is "${verdict[1]}" but "Unresolved:" lists no deficiencies`);
  }
  for (const k of ['Functional', 'Responsive', 'Accessibility']) {
    if (!new RegExp(`^${k}:\\s*\\S`, 'mi').test(text)) p.push(`record has no "${k}:" line`);
  }
  const shots = [...text.matchAll(/(\S+\.png)\b/gi)].map((m) => path.resolve(repo, m[1]));
  const existing = shots.filter((s) => fs.existsSync(s));
  if (!existing.length) p.push('record lists no screenshot (.png) that exists on disk');
  else {
    const newestShot = Math.max(...existing.map((s) => fs.statSync(s).mtimeMs));
    const newestEdit = Math.max(0, ...out.files.map((f) => { try { return fs.statSync(path.join(repo, f)).mtimeMs; } catch { return 0; } }));
    if (newestShot + 2000 < newestEdit) p.push('screenshots are older than the last frontend edit: take them again on the final version');
  }
  return out;
}

async function main() {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
  const r = check(input.cwd || process.cwd());
  const counter = path.join(os.tmpdir(), `foundation-site-design-gate-${String(input.session_id || process.ppid).replace(/\W/g, '')}.json`);
  if (!r.substantial || !r.problems.length) { fs.rmSync(counter, { force: true }); return; } // reset once satisfied
  let n = 0;
  try { n = JSON.parse(fs.readFileSync(counter, 'utf8')).n || 0; } catch {}
  const why = `Substantial frontend change (${r.lines} lines in ${r.files.length} templates/ or static/ file(s)) without a complete design review:\n- ${r.problems.join('\n- ')}\nFollow the full path in .claude/skills/foundation-site-design/SKILL.md (screenshots, design-reviewer, record).`;
  if (n < MAX_BLOCKS) {
    fs.writeFileSync(counter, JSON.stringify({ n: n + 1 }));
    process.stdout.write(JSON.stringify({ decision: 'block', reason: why }));
  } else {
    process.stdout.write(JSON.stringify({ systemMessage: `Design gate still not satisfied after ${MAX_BLOCKS} reminders; stopping anyway. ${why}` }));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
