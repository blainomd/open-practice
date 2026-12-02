// SPDX-License-Identifier: Apache-2.0
// The desk: a patient's visit summary becomes a draft note on the clinician's machine, and only a signed, coded note
// becomes a draft claim. Invented people only. If a refusal case passes, the desk has a hole: fix the desk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { draftNote, readSummary } from '../desk/visit.mjs';
import { claimFromNote } from '../desk/claim.mjs';
import { eligibilityFromNote } from '../desk/eligibility.mjs';
import { ordersFromNote, validLoinc, ordersMode } from '../desk/order.mjs';

const root = new URL('../', import.meta.url).pathname;
const P = JSON.parse(readFileSync(path.join(root, 'practice.json'), 'utf8'));
const billing = JSON.parse(readFileSync(path.join(root, 'desk/billing.example.json'), 'utf8'));
const NOW = new Date('2026-12-02T17:00:00Z');
// What /start writes: each question, then its answer indented, the state as its full name.
const summary = (state = 'Colorado') => [
  'Which state is the person who needs care in right now?', '  ' + state,
  'Who is this visit for?', '  A parent',
  'What changed, in your own words?', '  Mom is more confused today and did not know my name this morning',
  'Since when?', '  Today',
  'Do they have a regular doctor who knows about this?', '  Not sure',
].join('\n');
const sign = (note, over = {}) => {
  const v = { diagnoses: 'R41.0', service: '99213 120', patient_last: 'Testperson', patient_first: 'Ada', patient_dob: '1940-02-03',
    patient_sex: 'F', member_id: 'W000000001', payer_name: 'Example Health Plan', payer_id: '00000', signature_on_file: 'yes',
    signed_by: 'Example Clinician, FNP', signed_on: '2026-12-02', ...over };
  return note.replace(/^([a-z_]+):[ \t]*$/gm, (m, k) => (k in v ? `${k}: ${v[k]}` : m));
};

test('a summary becomes a draft note with the person\'s words and nothing signed', () => {
  const r = draftNote(P, summary(), NOW);
  assert.equal(r.ok, true, r.problems?.join('; '));
  assert.match(r.note, /^# Visit note: DRAFT, not signed/);
  assert.ok(r.note.includes('Mom is more confused today and did not know my name this morning'));
  assert.match(r.note, /^signed_by:\s*$/m);
  assert.match(r.note, /^place_of_service: 10$/m, 'a video practice drafts place of service 10');
});

test('refuses a person in a state the practice holds no license for', () => {
  const r = draftNote(P, summary('Texas'), NOW);
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /license only in CO/);
});

test('refuses text that is not this practice\'s summary', () => {
  assert.equal(draftNote(P, 'hello\nworld', NOW).ok, false);
  assert.deepEqual(readSummary('hello', P.intake), {});
});

for (const [what, over] of [['no signer', { signed_by: '' }], ['no signing date', { signed_on: '' }], ['neither', { signed_by: '', signed_on: '' }]]) {
  test(`no claim from an unsigned note (${what})`, () => {
    const r = claimFromNote(sign(draftNote(P, summary(), NOW).note, over), P, billing, { now: NOW });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(' '), /not signed/);
  });
}

test('no claim until the clinician states the signature indicator', () => {
  const r = claimFromNote(sign(draftNote(P, summary(), NOW).note, { signature_on_file: '' }), P, billing, { now: NOW });
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /signature_on_file/);
});

test('a signed, coded note becomes a test 837P draft', () => {
  const r = claimFromNote(sign(draftNote(P, summary(), NOW).note), P, billing, { now: NOW });
  assert.equal(r.ok, true, r.problems?.join('; '));
  assert.match(r.x12, /^ISA\*.*\*T\*:~/m, 'ISA15 = T: a draft, never production');
  assert.match(r.x12, /HI\*ABK:R410~/);
  assert.match(r.x12, /SV1\*HC:99213\*120\*UN\*1/);
  assert.match(r.x12, /CLM\*V20261202\*120\*\*\*10:B:1\*Y/);
});

test('a wrong code is refused by name', () => {
  const r = claimFromNote(sign(draftNote(P, summary(), NOW).note, { diagnoses: '41.0', service: '9921 0' }), P, billing, { now: NOW });
  assert.equal(r.ok, false);
  const all = r.problems.join(' ');
  assert.match(all, /diagnoses\[0\]/);
  assert.match(all, /lines\[0\]\.code/);
  assert.match(all, /lines\[0\]\.charge/);
});

test('git ignores the notes and the billing file', () => {
  for (const f of ['desk/out/visit-1.md', 'desk/billing.local.json']) {
    const r = spawnSync('git', ['check-ignore', '-q', f], { cwd: root });
    assert.equal(r.status, 0, `${f} is not ignored by git`);
  }
});

test('the desk opens no network connection', () => {
  for (const f of readdirSync(path.join(root, 'desk')).filter((f) => f.endsWith('.mjs'))) {
    const src = readFileSync(path.join(root, 'desk', f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\bfetch\(|node:(https?|net|tls|dgram)|XMLHttpRequest|WebSocket|child_process/.test(src), `${f} can reach the network or run programs`);
  }
});

test('the visit command writes its draft only into the desk folder', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'desk-'));
  const r = spawnSync(process.execPath, [path.join(root, 'desk/visit.mjs')], { input: summary(), env: { ...process.env, DESK_OUT: dir }, encoding: 'utf8' });
  const files = readdirSync(dir);
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(files.length, 1);
  assert.match(files[0], /^visit-\d{8}-\d{6}\.md$/);
});

test('the published site carries no part of the desk', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'op-'));
  spawnSync(process.execPath, [path.join(root, 'build.mjs')], { env: { ...process.env, SITE_DIR: dir } });
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const all = walk(dir).map((f) => readFileSync(f, 'utf8')).join('\n');
  rmSync(dir, { recursive: true, force: true });
  assert.ok(!/desk\/|signed_by|837P/.test(all), 'a desk file or term reached the public site');
});

test('an eligibility request is drafted from the patient lines, test-marked, with no signature needed', () => {
  const note = sign(draftNote(P, summary(), NOW).note, { signed_by: '', signed_on: '' });
  const r = eligibilityFromNote(note, P, billing, { now: NOW });
  assert.equal(r.ok, true, r.problems?.join('; '));
  assert.match(r.x12, /^ISA\*.*\*T\*:~/m);
  assert.match(r.x12, /^ST\*270\*/m);
  assert.match(r.x12, /NM1\*IL\*1\*Testperson\*Ada\*\*\*\*MI\*W000000001~/);
  assert.match(r.x12, /^EQ\*30~/m);
});

test('no eligibility request without the plan and member id', () => {
  const r = eligibilityFromNote(sign(draftNote(P, summary(), NOW).note, { member_id: '', payer_id: '' }), P, billing, { now: NOW });
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /payer/);
  assert.match(r.problems.join(' '), /subscriber/);
});

test('LOINC check digits', () => {
  for (const c of ['4548-4', '2345-7', '2160-0', '718-7']) assert.ok(validLoinc(c), c);
  for (const c of ['4548-5', '45484', 'A548-4', '']) assert.ok(!validLoinc(c), c);
});

const ordered = (over = {}) => sign(draftNote(P, summary(), NOW).note, over)
  .replace(/^lab:\s*$/m, 'lab: 4548-4 Hemoglobin A1c\nlab: 2345-7 Glucose')
  .replace(/^rx:\s*$/m, 'rx: 860975 metformin 500 MG Oral Tablet | 1 tablet by mouth twice daily with meals | 60 | 2');

test('a signed note with orders becomes one draft order sheet', () => {
  const r = ordersFromNote(ordered({ diagnoses: 'E11.9' }), P, { now: NOW });
  assert.equal(r.ok, true, r.problems?.join('; '));
  assert.equal(r.labs, 2); assert.equal(r.rxs, 1);
  assert.match(r.sheet, /^ORDER SHEET: DRAFT\. Not sent\./);
  assert.match(r.sheet, /Hemoglobin A1c · LOINC 4548-4/);
  assert.match(r.sheet, /RxNorm 860975\n  Directions: 1 tablet by mouth twice daily with meals\n  Quantity: 60 · Refills: 2/);
  assert.match(r.sheet, /NPI 1234567893/);
});

for (const [what, over, edit, want] of [
  ['an unsigned note', { signed_by: '' }, (t) => t, /not signed/],
  ['a LOINC code with a wrong check digit', {}, (t) => t.replace('4548-4', '4548-5'), /not a LOINC code/],
  ['a lab with no diagnosis', { diagnoses: '' }, (t) => t, /diagnoses that make it necessary/],
  ['a prescription with no directions', {}, (t) => t.replace(/\| 1 tablet[^|]*\|/, '| |'), /directions are required/],
  ['a prescription with no quantity', {}, (t) => t.replace('| 60 |', '| |'), /quantity is required/],
  ['a note with no orders', {}, (t) => t.replace(/^lab: .*$/gm, 'lab:').replace(/^rx: .*$/m, 'rx:'), /no lab: or rx: lines/],
]) {
  test(`no order sheet from ${what}`, () => {
    const r = ordersFromNote(edit(ordered({ diagnoses: 'E11.9', ...over })), P, { now: NOW });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(' '), want);
  });
}

test('a role that cannot order gets an order request for another clinician to sign, never an order sheet', () => {
  for (const role of ['Community health worker', 'Birth doula', 'Home health aide', 'Health coach']) {
    const Q = { ...P, practice: { ...P.practice, clinician_role: role } };
    assert.equal(ordersMode(Q), 'co-sign', role);
    const r = ordersFromNote(ordered({ diagnoses: 'E11.9' }), Q, { now: NOW });
    assert.equal(r.ok, true, r.problems?.join('; '));
    assert.match(r.sheet, /^ORDER REQUEST: DRAFT\. Not an order\./);
    assert.ok(!/^ORDER SHEET|Ordering clinician: Example/m.test(r.sheet), role);
  }
});

test('a practice can choose co-sign; any other value is refused', () => {
  assert.equal(ordersMode({ practice: { clinician_role: 'Family nurse practitioner', orders: 'co-sign' } }), 'co-sign');
  assert.equal(ordersMode(P), 'self');
  const r = ordersFromNote(ordered({ diagnoses: 'E11.9' }), { ...P, practice: { ...P.practice, orders: 'yes' } }, { now: NOW });
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /practice\.orders/);
});
