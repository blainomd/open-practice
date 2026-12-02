#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node desk/order.mjs desk/out/visit-….md
//
// Turns the Orders lines of a SIGNED visit note into one DRAFT order sheet: lab tests (LOINC codes, with the
// diagnoses that make them necessary) and prescriptions (RxNorm codes, with your directions), for you to enter in your
// own lab account and your own e-prescribing service. It sends nothing. A lab order goes to a CLIA-certified lab
// under your NPI (42 CFR 493); a prescription goes only through a certified e-prescribing network, and a controlled
// substance needs EPCS (21 CFR 1311). The desk checks the shape of each code (and the LOINC check digit), never
// whether the order is right: that is your decision.
// A practice whose role cannot order tests or prescribe (a community health worker, doula, aide, health coach or peer
// supporter), or that sets practice.orders to "co-sign", gets an ORDER REQUEST instead: a draft for the patient's own
// physician, or another clinician licensed to order, to sign, change or decline under their own NPI. Nothing on the
// sheet is an order until that clinician signs it.
//   lab: 4548-4 Hemoglobin A1c
//   rx:  860975 metformin 500 MG Oral Tablet | 1 tablet by mouth twice daily with meals | 60 | 2 refills
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readNote } from './claim.mjs';
import { validIcd10 } from './x12.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

/** LOINC codes end in a mod-10 check digit (the Luhn rule over the digits before the dash). */
export function validLoinc(code) {
  const m = /^(\d{1,7})-(\d)$/.exec(String(code || ''));
  if (!m) return false;
  let sum = 0;
  [...m[1]].reverse().forEach((ch, i) => { let d = Number(ch); if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } sum += d; });
  return (10 - (sum % 10)) % 10 === Number(m[2]);
}

// Roles that hold no license to order tests or prescribe, in any state. Others depend on state law: set
// practice.orders to "co-sign" if yours cannot order on its own.
const NO_ORDERS = /community health worker|doula|aide|health coach|peer (support|specialist)|navigator/i;
export const ordersMode = (P) => (P.practice?.orders === 'co-sign' || NO_ORDERS.test(P.practice?.clinician_role || '') ? 'co-sign' : 'self');

/** note text + practice → {ok, problems, sheet?, mode}. Pure. */
export function ordersFromNote(noteText, P, { now = new Date() } = {}) {
  const n = readNote(noteText);
  const problems = [];
  if (P.practice?.orders !== undefined && !['self', 'co-sign'].includes(P.practice.orders)) problems.push('practice.orders is "self" or "co-sign"');
  const mode = ordersMode(P);
  if (!n.one('signed_by') || !/^\d{4}-\d{2}-\d{2}$/.test(n.one('signed_on'))) problems.push('the note is not signed: fill signed_by and signed_on after reading it; no order is drafted from an unsigned note');
  const labs = n.all('lab').map((l) => { const [code, ...name] = l.split(/\s+/); return { code, name: name.join(' ') }; });
  const rxs = n.all('rx').map((l) => { const [head, sig = '', qty = '', refills = ''] = l.split('|').map((x) => x.trim()); const [rxcui, ...name] = head.split(/\s+/); return { rxcui, name: name.join(' '), sig, qty, refills }; });
  if (!labs.length && !rxs.length) problems.push('the note has no lab: or rx: lines');
  const dx = n.one('diagnoses').split(/[\s,]+/).filter(Boolean);
  labs.forEach((l, i) => { if (!validLoinc(l.code)) problems.push(`lab ${i + 1}: "${l.code}" is not a LOINC code (digits, a dash, the check digit)`); if (!l.name) problems.push(`lab ${i + 1}: add the test's name after the code`); });
  if (labs.length && !dx.length) problems.push('a lab order needs the diagnoses that make it necessary: fill the diagnoses line');
  dx.forEach((c) => { if (!validIcd10(c)) problems.push(`diagnosis "${c}" is not ICD-10-CM shaped`); });
  rxs.forEach((r, i) => {
    if (!/^\d{1,8}$/.test(r.rxcui)) problems.push(`rx ${i + 1}: "${r.rxcui}" is not an RxNorm code (RXCUI, digits only)`);
    if (!r.sig) problems.push(`rx ${i + 1}: directions are required (after the first |)`);
    if (!/^\d+(\.\d+)?$/.test(r.qty)) problems.push(`rx ${i + 1}: a quantity is required (after the second |)`);
  });
  if (problems.length) return { ok: false, problems, mode };
  const who = [n.one('patient_first'), n.one('patient_last')].filter(Boolean).join(' ') || '(patient name)';
  const top = mode === 'self'
    ? ['ORDER SHEET: DRAFT. Not sent. Enter it in your own lab account and e-prescribing service.',
      `Ordering clinician: ${n.one('signed_by')} · ${P.practice.clinician_role} · NPI ${P.practice.npi} · note signed ${n.one('signed_on')}`]
    : ['ORDER REQUEST: DRAFT. Not an order. For the patient\'s own physician, or another clinician licensed to order, to sign, change or decline under their own NPI.',
      `Requested by: ${n.one('signed_by')} · ${P.practice.clinician_role} · NPI ${P.practice.npi} · note signed ${n.one('signed_on')}`,
      'Ordering clinician (fills this in): name ______________ · NPI __________ · signed / changed / declined (circle one) · date ________',
      'How a draft for another clinician\'s signature works: https://clinicalswipe.com/plan-of-care (a demo of sign, change or decline).'];
  const sheet = [
    ...top,
    `Patient: ${who} · born ${n.one('patient_dob') || '(date of birth)'} · plan ${n.one('payer_name') || '(none given)'} ${n.one('member_id')}`.trim(),
    `Drafted: ${now.toISOString().slice(0, 10)}`,
    '',
    ...(labs.length ? ['LAB TESTS (to a CLIA-certified lab)', ...labs.map((l) => `- ${l.name} · LOINC ${l.code}`), `  Diagnoses: ${dx.join(', ')}`, ''] : []),
    ...(rxs.length ? ['PRESCRIPTIONS (through your certified e-prescribing service only)', ...rxs.map((r) => `- ${r.name || 'RXCUI ' + r.rxcui} · RxNorm ${r.rxcui}\n  Directions: ${r.sig}\n  Quantity: ${r.qty}${r.refills ? ` · Refills: ${r.refills}` : ''}`), ''] : []),
    'Labs certified for moderate and high complexity tests, by ZIP (send only a ZIP, nothing about the patient): https://solvinghealth.com/api/v1/labs/clia?zip=',
    'LOINC codes from words: https://solvinghealth.com/api/v1/labs/search?q=',
  ].join('\n');
  return { ok: true, problems: [], sheet, labs: labs.length, rxs: rxs.length, mode };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const file = process.argv[2];
  if (!file) { console.log('usage: node desk/order.mjs desk/out/visit-….md'); process.exit(2); }
  const outDir = path.resolve(process.env.DESK_OUT || path.join(here, 'out'));
  if (!path.resolve(file).startsWith(outDir + path.sep)) { console.log('REFUSED read notes only from desk/out/, which git ignores'); process.exit(1); }
  const P = JSON.parse(readFileSync(process.env.PRACTICE || path.join(root, 'practice.json'), 'utf8'));
  const r = ordersFromNote(readFileSync(file, 'utf8'), P);
  if (!r.ok) { for (const p of r.problems) console.log('REFUSED ' + p); process.exit(1); }
  const out = file.replace(/\.md$/, '') + '.orders.txt';
  writeFileSync(out, r.sheet + '\n', { flag: 'wx' });
  console.log(`draft order ${r.mode === 'self' ? 'sheet' : 'request for another clinician to sign'} (${r.labs} lab, ${r.rxs} prescription): ${path.relative(root, out)}. Nothing was sent.`);
}
