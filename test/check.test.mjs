// SPDX-License-Identifier: Apache-2.0
// node --test   Each case breaks practice.json one way and expects check.mjs to refuse it, naming why.
// If a case passes the check, the check has a hole: fix check.mjs, never the case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const base = () => JSON.parse(readFileSync(path.join(root, 'practice.json'), 'utf8'));
const run = (p) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'op-'));
  writeFileSync(path.join(dir, 'practice.json'), JSON.stringify(p));
  const r = spawnSync(process.execPath, [path.join(root, 'check.mjs')], { env: { ...process.env, PRACTICE: path.join(dir, 'practice.json'), SITE_DIR: path.join(dir, 'site') }, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr };
};

test('the example passes', () => { const r = run(base()); assert.equal(r.code, 0, r.out); });

// Every example in examples/ is a starting point a clinician copies, so each must pass the same check.
for (const f of readdirSync(path.join(root, 'examples')).filter((f) => f.endsWith('.json'))) {
  test(`examples/${f} passes`, () => { const r = run(JSON.parse(readFileSync(path.join(root, 'examples', f), 'utf8'))); assert.equal(r.code, 0, r.out); });
}

const CASES = [
  ['a bad NPI check digit', (p) => { p.practice.npi = '1841387625'; }, /check digit/],
  ['the example NPI on a real practice', (p) => { p.example = false; }, /CMS example/],
  ['the template address on a real practice', (p) => { p.example = false; }, /template's own address/],
  ['no state', (p) => { p.where.states = []; }, /where\.states/],
  ['intake that does not ask the state first', (p) => { p.intake = p.intake.slice(1); }, /first intake question/],
  ['a price', (p) => { p.start[0].how = 'A visit is $79.'; }, /price/],
  ['"free"', (p) => { p.start[0].label = 'A free video visit'; }, /price/],
  ['a superlative', (p) => { p.customer.need = 'The best home visits in Colorado'; }, /superlative/],
  ['a promised result', (p) => { p.customer.need = 'Guaranteed relief at home'; }, /promised result/],
  ['star ratings', (p) => { p.facts.push({ says: 'Rated 5 stars by families', source: 'https://example.org' }); }, /ratings/],
  ['a fact with no source', (p) => { p.facts.push({ says: 'Most visits take 20 minutes' }); }, /no https source/],
  ['no way to reach the practice', (p) => { p.contact = { phone: '', booking_url: '' }; }, /contact/],
  ['a choice with no options', (p) => { p.intake[1].options = []; }, /needs options/],
  ['a duplicate intake id', (p) => { p.intake[2].id = 'who'; }, /used twice/],
  ['an http site', (p) => { p.practice.site = 'http://example.org'; }, /https/],
  ['a visit link that could carry a patient detail', (p) => { p.contact.visit_url = 'https://video.example.org/room?patient=ada'; }, /no \? or #/],
  ['an http visit link', (p) => { p.contact.visit_url = 'http://video.example.org/room'; }, /visit_url must be an https/],
];
for (const [name, mutate, want] of CASES) {
  test(`refuses ${name}`, () => { const p = base(); mutate(p); const r = run(p); assert.equal(r.code, 1, `check passed: ${r.out}`); assert.match(r.out, want); });
}

test('intake text cannot inject a script, and a page naming a send is refused', () => {
  const p = base(); p.intake[2].ask = 'What changed? </script><script>fetch("https://x.example")</script>';
  const dir = mkdtempSync(path.join(tmpdir(), 'op-'));
  writeFileSync(path.join(dir, 'practice.json'), JSON.stringify(p));
  spawnSync(process.execPath, [path.join(root, 'build.mjs')], { env: { ...process.env, PRACTICE: path.join(dir, 'practice.json'), SITE_DIR: path.join(dir, 'site') } });
  const html = readFileSync(path.join(dir, 'site/start.html'), 'utf8');
  rmSync(dir, { recursive: true, force: true });
  assert.equal((html.match(/<script>/g) || []).length, 1, 'only the page\'s own script tag');
  assert.ok(!html.includes('</script><script>fetch'), 'the injected tag stays text');
  assert.equal(run(p).code, 1, 'the check still refuses a page that names fetch');
});

test('every practice site shows the Good Faith Estimate notice the rule requires on the website', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'op-'));
  writeFileSync(path.join(dir, 'practice.json'), JSON.stringify(base()));
  const r = spawnSync(process.execPath, [path.join(root, 'check.mjs')], { env: { ...process.env, PRACTICE: path.join(dir, 'practice.json'), SITE_DIR: path.join(dir, 'site') }, encoding: 'utf8' });
  const home = readFileSync(path.join(dir, 'site/index.html'), 'utf8');
  const llms = readFileSync(path.join(dir, 'site/llms.txt'), 'utf8');
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout);
  assert.match(home, /<h2 id="estimate">If you pay for care yourself<\/h2>[\s\S]*Good Faith Estimate[\s\S]*href="https:\/\/www\.cms\.gov\/medical-bill-rights\/help\/guides\/good-faith-estimate"/);
  assert.ok(home.indexOf('id="estimate"') < home.indexOf('id="facts"'), 'the notice sits above the fold of facts, not at the bottom');
  assert.match(llms, /#estimate\): ask for a Good Faith Estimate/);
});

test('a fixed waiting-room link becomes a join button, an agent action and an llms line', () => {
  const p = base(); p.contact.visit_url = 'https://video.example.org/example-practice';
  const dir = mkdtempSync(path.join(tmpdir(), 'op-'));
  writeFileSync(path.join(dir, 'practice.json'), JSON.stringify(p));
  const r = spawnSync(process.execPath, [path.join(root, 'check.mjs')], { env: { ...process.env, PRACTICE: path.join(dir, 'practice.json'), SITE_DIR: path.join(dir, 'site') }, encoding: 'utf8' });
  const start = readFileSync(path.join(dir, 'site/start.html'), 'utf8');
  const agent = JSON.parse(readFileSync(path.join(dir, 'site/.well-known/agent.json'), 'utf8'));
  const llms = readFileSync(path.join(dir, 'site/llms.txt'), 'utf8');
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout);
  assert.match(start, /id="join"[\s\S]*href="https:\/\/video\.example\.org\/example-practice">Join the video visit/);
  assert.ok(agent.actions.some((a) => a.id === 'join_visit' && a.phi_allowed === false));
  assert.match(llms, /Join the video visit/);
});
