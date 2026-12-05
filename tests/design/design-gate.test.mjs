// The site design workflow's Stop hook (.claude/hooks/design-gate.mjs) and prompt nudge.
// Ported from another Foundation project; the frontend here is templates/ and static/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, recordPath } from '../../.claude/hooks/design-gate.mjs';
import { looksFrontend } from '../../.claude/hooks/design-nudge.mjs';

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const g = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
  g('init', '-q', '-b', 't/1-x');
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base');
  const base = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    return { dir, base };
}
const write = (dir, f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
const lines = (n) => Array.from({ length: n }, (_, i) => `<p>${i}</p>`).join('\n');

const goodRecord = (shot) => `# Design review
Tier: substantial
Reviewer: design-reviewer
Rounds: 2
Final verdict: ship
Screenshots:
- ${shot}
Functional: clicked all
Responsive: 1440, 1280, 390
Accessibility: keyboard ok
Unresolved:
- none
`;

test('small edit to an existing file is not gated', () => {
  const { dir, base } = repo();
  write(dir, 'static/x.js', 'a\n');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x']);
  write(dir, 'static/x.js', 'a\nb\n');
  assert.equal(check(dir, base).substantial, false);
});

test('a new page or a big change needs a complete record', () => {
  const { dir, base } = repo();
  write(dir, 'templates/new.html', '<p>hi</p>');
  let r = check(dir, base);
  assert.equal(r.substantial, true);
  assert.match(r.problems[0], /no review record/);

  const shot = path.join(dir, '.design', 'final.png');
  write(dir, '.design/final.png', 'png');
  write(dir, path.relative(dir, recordPath(dir, 't/1-x')), goodRecord(shot));
  r = check(dir, base);
  assert.deepEqual(r.problems, []);
  // markdown emphasis and code spans in the record are fine
  write(dir, path.relative(dir, recordPath(dir, 't/1-x')), goodRecord('`' + shot + '`').replace('Final verdict: ship', 'Final verdict: **ship**'));
  assert.deepEqual(check(dir, base).problems, []);
});

test('design-demo concepts, the built dist/ and build code do not count', () => {
  const { dir, base } = repo();
  write(dir, 'design-demo/t/concept-a.html', lines(300));
  write(dir, 'static/design-demo/t/concept-b.html', lines(300));
  write(dir, 'build.py', lines(300));
  write(dir, 'dist/index.html', lines(300));
  assert.equal(check(dir, base).substantial, false);
});

test('missing reviewer, checks, stale screenshots and undisclosed deficiencies are caught', () => {
  const { dir, base } = repo();
  write(dir, 'static/big.css', lines(120));
  const shot = path.join(dir, '.design', 'old.png');
  write(dir, '.design/old.png', 'png');
  const old = Date.now() / 1000 - 3600;
  fs.utimesSync(shot, old, old);
  const rec = path.relative(dir, recordPath(dir, 't/1-x'));
  write(dir, rec, `Final verdict: revise\nScreenshots:\n- ${shot}\nUnresolved:\n- none\n`);
  const p = check(dir, base).problems.join('\n');
  assert.match(p, /Reviewer: design-reviewer/);
  assert.match(p, /Functional/);
  assert.match(p, /Accessibility/);
  assert.match(p, /older than the last frontend edit/);
  assert.match(p, /lists no deficiencies/);
});

test('Tier: minor needs a reason', () => {
  const { dir, base } = repo();
  write(dir, 'static/big.css', lines(120));
  const rec = path.relative(dir, recordPath(dir, 't/1-x'));
  write(dir, rec, 'Tier: minor\n');
  assert.match(check(dir, base).problems.join(), /no "Reason:"/);
  write(dir, rec, 'Tier: minor\nReason: moved code, no visual change\n');
  assert.deepEqual(check(dir, base).problems, []);
  write(dir, rec, 'Tier: out-of-scope\nReason: only the generated API data in static/create/\n');
  assert.deepEqual(check(dir, base).problems, []);
});

test('changes in templates/ and static/ both count, and add up', () => {
  const { dir, base } = repo();
  write(dir, 'templates/packs.html', lines(50));
  write(dir, 'static/site.css', lines(40));
  const r = check(dir, base);
  assert.equal(r.lines, 90);
  assert.equal(r.substantial, true);
  assert.deepEqual(r.files.sort(), ['static/site.css', 'templates/packs.html']);
});

test('the nudge fires on interface requests only', () => {
  assert.equal(looksFrontend('make the home page look better'), true);
  assert.equal(looksFrontend('the pack cards overflow on my phone'), true);
  assert.equal(looksFrontend('design the Pack Hub upload flow'), true);
  assert.equal(looksFrontend('add a Verified badge to each pack'), true);
  assert.equal(looksFrontend('bump the oss-client rev in sources.toml'), false);
  assert.equal(looksFrontend('the zip hash check in build.py rejects good packs'), false);
  assert.equal(looksFrontend('open an issue on github about the pack format'), false);
});
