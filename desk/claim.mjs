#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node desk/claim.mjs desk/out/visit-….md
//
// Builds a DRAFT professional claim (ASC X12 837P, marked test: ISA15 = T) from a SIGNED visit note, with the open
// claims kit in desk/x12.mjs. It refuses an unsigned note, and it refuses while any line the kit checks is wrong
// (NPI check digit, ICD-10-CM and CPT/HCPCS shape, dates, charges, the signature indicator). It sends nothing: you
// submit through your own clearinghouse or payer connection, under your NPI, when you decide to.
// Your billing details (tax id, address with ZIP+4, clearinghouse ids) live in desk/billing.local.json, which git
// ignores; copy desk/billing.example.json to start.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build837P } from './x12.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

/** Reads the "key: value" lines of the note's Coding and Signature sections. A key may repeat (service:). */
export function readNote(text) {
  const kv = {};
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    (kv[m[1]] ||= []).push(m[2].trim());
  }
  const one = (k) => (kv[k] || []).find(Boolean) || '';
  return { one, all: (k) => (kv[k] || []).filter(Boolean) };
}

/** note text + practice + billing → {ok, problems, x12?}. Pure. */
export function claimFromNote(noteText, P, billing, { now, claimId } = {}) {
  const n = readNote(noteText);
  const problems = [];
  if (!n.one('signed_by') || !/^\d{4}-\d{2}-\d{2}$/.test(n.one('signed_on'))) problems.push('the note is not signed: fill signed_by and signed_on (YYYY-MM-DD) after reading it; no claim is built from an unsigned note');
  const sof = n.one('signature_on_file').toLowerCase();
  if (!['yes', 'no'].includes(sof)) problems.push('signature_on_file must be yes or no: you state it, the kit never assumes it');
  if (problems.length) return { ok: false, problems };
  const diagnoses = n.one('diagnoses').split(/[\s,]+/).filter(Boolean);
  const date = n.one('date_of_service');
  const lines = n.all('service').map((s) => {
    const [code, charge, ...rest] = s.split(/\s+/);
    const mods = rest.filter((x) => /^[0-9A-Z]{2}$/i.test(x));
    return { code, charge: Number(charge), date, dx_pointers: diagnoses.slice(0, 4).map((_, i) => i + 1), modifiers: mods };
  });
  const input = {
    sender: { id: billing.submitter_id }, receiver: { id: billing.receiver_id, name: billing.receiver_name },
    submitter: { name: P.practice.name, id: billing.submitter_id, contact: billing.contact, phone: billing.phone || P.contact?.phone },
    billing: { name: billing.legal_name || P.practice.name, npi: P.practice.npi, tin: billing.tin, address: billing.address, city: billing.city, state: billing.state, zip: billing.zip },
    subscriber: { last: n.one('patient_last'), first: n.one('patient_first'), member_id: n.one('member_id'), dob: n.one('patient_dob'), sex: n.one('patient_sex').toUpperCase() || 'U' },
    payer: { name: n.one('payer_name'), id: n.one('payer_id') },
    claim: { id: claimId || 'V' + date.replace(/\D/g, ''), place_of_service: n.one('place_of_service'), diagnoses, lines },
    provider_signature_on_file: sof === 'yes', now,
  };
  const r = build837P(input);
  if (!r.ok) return { ok: false, problems: r.problems.map((p) => `${p.field}: ${p.problem}`) };
  return { ok: true, problems: [], x12: r.x12, total: r.total };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const file = process.argv[2];
  if (!file) { console.log('usage: node desk/claim.mjs desk/out/visit-….md'); process.exit(2); }
  const outDir = path.resolve(process.env.DESK_OUT || path.join(here, 'out'));
  if (!path.resolve(file).startsWith(outDir + path.sep)) { console.log('REFUSED read notes only from desk/out/, which git ignores'); process.exit(1); }
  const bfile = process.env.DESK_BILLING || path.join(here, 'billing.local.json');
  if (!existsSync(bfile)) { console.log('REFUSED no desk/billing.local.json: copy desk/billing.example.json and fill in your own'); process.exit(1); }
  const P = JSON.parse(readFileSync(process.env.PRACTICE || path.join(root, 'practice.json'), 'utf8'));
  const r = claimFromNote(readFileSync(file, 'utf8'), P, JSON.parse(readFileSync(bfile, 'utf8')));
  if (!r.ok) { for (const p of r.problems) console.log('REFUSED ' + p); process.exit(1); }
  const out = file.replace(/\.md$/, '') + '.837p.txt';
  writeFileSync(out, r.x12, { flag: 'wx' });
  console.log(`draft claim (test, ISA15 = T, total ${r.total}): ${path.relative(root, out)}. Nothing was sent.`);
}
