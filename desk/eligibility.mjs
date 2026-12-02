#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node desk/eligibility.mjs desk/out/visit-….md
//
// Builds a DRAFT eligibility request (ASC X12 270, marked test: ISA15 = T) from the patient lines of a visit note,
// so you can ask the person's plan whether the visit is covered before you hold it. No signature is needed: asking
// about coverage is not a clinical act. Nothing is sent; your clearinghouse carries it, and its 271 answer comes back
// there. Needs patient_last, patient_first, member_id, payer_name and payer_id (patient_dob helps the plan match).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build270 } from './x12.mjs';
import { readNote } from './claim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

/** note text + practice + billing → {ok, problems, x12?}. Pure. */
export function eligibilityFromNote(noteText, P, billing, { now } = {}) {
  const n = readNote(noteText);
  const r = build270({
    sender: { id: billing.submitter_id }, receiver: { id: billing.receiver_id }, now,
    payer: { name: n.one('payer_name'), id: n.one('payer_id') },
    provider: { name: billing.legal_name || P.practice.name, npi: P.practice.npi },
    subscriber: { last: n.one('patient_last'), first: n.one('patient_first'), member_id: n.one('member_id'), dob: n.one('patient_dob') },
    date: n.one('date_of_service'),
    service_type: '30',
  });
  if (!r.ok) return { ok: false, problems: r.problems.map((p) => `${p.field}: ${p.problem}`) };
  return { ok: true, problems: [], x12: r.x12 };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const file = process.argv[2];
  if (!file) { console.log('usage: node desk/eligibility.mjs desk/out/visit-….md'); process.exit(2); }
  const outDir = path.resolve(process.env.DESK_OUT || path.join(here, 'out'));
  if (!path.resolve(file).startsWith(outDir + path.sep)) { console.log('REFUSED read notes only from desk/out/, which git ignores'); process.exit(1); }
  const bfile = process.env.DESK_BILLING || path.join(here, 'billing.local.json');
  if (!existsSync(bfile)) { console.log('REFUSED no desk/billing.local.json: copy desk/billing.example.json and fill in your own'); process.exit(1); }
  const P = JSON.parse(readFileSync(process.env.PRACTICE || path.join(root, 'practice.json'), 'utf8'));
  const r = eligibilityFromNote(readFileSync(file, 'utf8'), P, JSON.parse(readFileSync(bfile, 'utf8')));
  if (!r.ok) { for (const p of r.problems) console.log('REFUSED ' + p); process.exit(1); }
  const out = file.replace(/\.md$/, '') + '.270.txt';
  writeFileSync(out, r.x12, { flag: 'wx' });
  console.log(`draft eligibility request (test, ISA15 = T): ${path.relative(root, out)}. Nothing was sent.`);
}
