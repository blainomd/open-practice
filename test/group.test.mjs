// SPDX-License-Identifier: Apache-2.0
// The group: several clinicians behind one front door. Each case breaks group.json one way and expects group/check.mjs
// to refuse it. Invented clinicians only. If a refusal case passes, the check has a hole: fix the check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadGroup, buildGroup } from '../group/build.mjs';

const root = new URL('../', import.meta.url).pathname;
const base = () => JSON.parse(readFileSync(path.join(root, 'group/group.json'), 'utf8'));
// Runs the check on a copy of the group, its members copied beside it, so a case can break one member.
const run = (G, editMember) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'opg-test-'));
  for (const m of G.members || []) {
    const src = path.join(root, m.practice);
    if (!existsSync(src)) continue;
    mkdirSync(path.dirname(path.join(dir, m.practice)), { recursive: true });
    copyFileSync(src, path.join(dir, m.practice));
  }
  if (editMember) editMember(dir);
  writeFileSync(path.join(dir, 'group.json'), JSON.stringify(G));
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [path.join(root, 'group/check.mjs')], { env: { ...process.env, GROUP: path.join(dir, 'group.json'), GROUP_SITE_DIR: out }, encoding: 'utf8' });
  const built = existsSync(path.join(out, 'index.html')) ? readFileSync(path.join(out, 'index.html'), 'utf8') : null;
  rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr, built };
};

test('the example group passes and builds its page, llms.txt and agent.json', () => {
  const r = run(base());
  assert.equal(r.code, 0, r.out);
  assert.match(r.built, /href="tel:911"/);
  assert.match(r.built, /id="find"/);
});

test('each member is shown only for the states that member is licensed in', () => {
  const G = base();
  const members = loadGroup(G, root);
  const html = buildGroup(G, members)['index.html'];
  for (const m of members) assert.match(html, new RegExp(`id="m${m.i}" data-states="${m.states.join(' ')}"`), m.file);
  assert.ok(members.some((m) => m.states.includes('UT')) && /<option value="UT">Utah<\/option>/.test(html), 'a state a member holds appears in the picker');
  assert.ok(!/<option value="TX">/.test(html), 'a state no member holds is not offered as if someone could see the person there');
});

const CASES = [
  ['a group of one', (G) => { G.members = G.members.slice(0, 1); }, /at least two members/],
  ['no ownership line', (G) => { delete G.ownership; }, /ownership is required/],
  ['a price', (G) => { G.group.promise = 'Visits for $40'; }, /a price/],
  ['an equity offer', (G) => { G.ownership = 'Every clinician holds equity in the group.'; }, /ownership offer/],
  ['praise', (G) => { G.group.promise = 'The best clinicians online.'; }, /praise/],
  ['a member file that is not there', (G) => { G.members.push({ practice: 'examples/nobody.json' }); }, /is not a file/],
  ['a real group listing one NPI twice', (G) => { G.example = false; }, /listed twice|still an invented example/],
  ['an http site', (G) => { G.group.site = 'http://example.org'; }, /https/],
];
for (const [what, edit, want] of CASES) {
  test(`refuses ${what}`, () => {
    const G = base(); edit(G);
    const r = run(G);
    assert.notEqual(r.code, 0, `${what} passed:\n${r.out}`);
    assert.match(r.out, want);
  });
}

test('refuses a member that fails the single-practice check', () => {
  const G = base();
  const r = run(G, (dir) => {
    const f = path.join(dir, G.members[1].practice);
    const P = JSON.parse(readFileSync(f, 'utf8')); P.practice.npi = '1234567890';
    writeFileSync(f, JSON.stringify(P));
  });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /fails check\.mjs.*check digit/);
});

test('the group page carries no part of the desk and sends nothing', () => {
  const G = base();
  const files = buildGroup(G, loadGroup(G, root));
  const all = Object.values(files).join('\n');
  assert.ok(!/desk\/|signed_by|837P/.test(all));
  assert.ok(!/\bfetch\(|localStorage|sessionStorage|document\.cookie/.test(all));
});
