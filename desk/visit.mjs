#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node desk/visit.mjs <summary.txt>   (or paste the summary on stdin)
//
// Turns the summary a patient made on /start (and read out or pasted at the visit) into a DRAFT visit note in
// desk/out/, which git ignores. The patient's answers go in word for word under Subjective; Objective, Assessment,
// Plan, the codes and the signature are left for the clinician. Nothing is sent anywhere: no network, no model call.
// A coding agent may help fill the note under AGENTS.md; the note stays a draft until the clinician signs it.
// Refuses: a summary that matches none of this practice's questions, and a person in a state the practice does not
// hold a license for (the visit should not happen; see the HHS licensure page).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
export const OUT = process.env.DESK_OUT || path.join(here, 'out');

const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };

/** The summary is "question\n  answer" pairs, as /start writes it. Returns {id: answer} for this practice's questions. */
export function readSummary(text, intake) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const answers = {};
  for (let i = 0; i < lines.length; i++) {
    const q = intake.find((x) => x.ask.trim() === lines[i].trim());
    if (!q) continue;
    const a = [];
    for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++) a.push(lines[j].trim());
    answers[q.id] = a.join(' ');
  }
  return answers;
}

const stateCode = (answer) => {
  const s = String(answer || '').trim();
  if (/^[A-Z]{2}$/.test(s)) return s;
  return Object.keys(STATE_NAMES).find((k) => STATE_NAMES[k].toLowerCase() === s.toLowerCase()) || null;
};

/** Builds the note. Returns {ok, problems, note, state}. Pure: reads nothing, writes nothing. */
export function draftNote(P, summaryText, now = new Date()) {
  const intake = P.intake || [];
  const answers = readSummary(summaryText, intake);
  const problems = [];
  if (!Object.keys(answers).length) problems.push('the summary matches none of this practice\'s intake questions; paste it as /start wrote it');
  const sq = intake.find((q) => q.kind === 'state');
  const st = sq ? stateCode(answers[sq.id]) : null;
  if (sq && !st) problems.push('the summary does not say which state the person is in');
  else if (st && !(P.where?.states || []).includes(st)) problems.push(`the person is in ${st}, and this practice holds a license only in ${(P.where.states || []).join(', ')}: do not hold the visit`);
  if (problems.length) return { ok: false, problems };
  const date = now.toISOString().slice(0, 10);
  const pos = (P.start || []).some((s) => s.mode === 'video') ? '10' : '02';
  const note = `# Visit note: DRAFT, not signed
Practice: ${P.practice.name} · ${P.practice.clinician_role} · NPI ${P.practice.npi}
Date of service: ${date} · Patient located in: ${STATE_NAMES[st] || st}

## Subjective (the person's own words, from their visit summary)
${intake.filter((q) => q.kind !== 'state' && q.id in answers).map((q) => `- ${q.ask}\n  ${answers[q.id] || '(no answer)'}`).join('\n')}

## Objective


## Assessment


## Plan


## Orders (one line each; node desk/order.mjs drafts them for your own lab account and e-prescribing service)
lab:
rx:

## Coding (fill in; a claim is built only from these lines)
diagnoses:
service:
place_of_service: ${pos}
date_of_service: ${date}
patient_last:
patient_first:
patient_dob:
patient_sex:
member_id:
payer_name:
payer_id:
signature_on_file:

## Signature (the clinician, after reading every line above)
signed_by:
signed_on:
`;
  return { ok: true, problems: [], note, state: st };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const P = JSON.parse(readFileSync(process.env.PRACTICE || path.join(root, 'practice.json'), 'utf8'));
  const text = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8');
  const r = draftNote(P, text);
  if (!r.ok) { for (const p of r.problems) console.log('REFUSED ' + p); process.exit(1); }
  mkdirSync(OUT, { recursive: true });
  const t = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const file = path.join(OUT, `visit-${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}${p2(t.getSeconds())}.md`);
  writeFileSync(file, r.note, { flag: 'wx' });
  console.log(`draft note: ${path.relative(root, file)} (git ignores desk/out/; it never leaves this computer unless you move it)`);
}
