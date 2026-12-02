// SPDX-License-Identifier: Apache-2.0
// x12.mjs: the open claims kit (2026-12-01). Zero dependencies; runs in a browser, Node 18+, Deno or a worker.
//
//   import { build270, build837P, read835, checkClaim } from 'https://solvinghealth.com/sdk/x12.mjs';
//
// What it does, all on the machine that runs it:
//   build270(input)   an eligibility request, ASC X12 005010X279A1
//   build837P(input)  a professional claim, ASC X12 005010X222A1
//   read835(text)     a remittance advice (005010X221A1) read back into plain claims, lines and adjustments
//   checkClaim(input) the mistakes a clearinghouse would reject, found before anything leaves the machine
//
// What it never does: send, store or log anything. It opens no network connection. A file it builds is a DRAFT:
// the interchange is marked test (ISA15 = T) unless the caller passes usage: 'P'. The HIPAA transactions themselves
// go through the practice's own clearinghouse or payer connection (45 CFR 162.1102), under the physician's NPI,
// and the physician decides what to submit. Use invented patients until that connection and its agreements exist.
// Scope today: the subscriber is the patient (SBR02 = 18), one claim per file, professional (837P) only.

const pad = (v, n) => String(v ?? '').slice(0, n).padEnd(n, ' ');
const num = (v, n) => String(v ?? '').replace(/\D/g, '').slice(-n).padStart(n, '0');
const clean = (v) => String(v ?? '').replace(/[*~:^\r\n]/g, ' ').trim();
const money = (v) => String(Math.round(Number(v) * 100) / 100); // X12 decimal: no trailing zeros, at most two places
const ymd = (d) => String(d || '').replace(/\D/g, '').slice(0, 8);
const stamp = (now) => { const t = new Date(now || Date.now()); const p = (n) => String(n).padStart(2, '0');
  return { d8: `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}`, hm: `${p(t.getUTCHours())}${p(t.getUTCMinutes())}` }; };

// ── checks ──────────────────────────────────────────────────────────────────────────────────────────────
/** NPI check digit (Luhn over "80840" + the first nine digits, the CMS rule). */
export function validNpi(npi) {
  const s = String(npi || '');
  if (!/^\d{10}$/.test(s)) return false;
  const d = ('80840' + s.slice(0, 9)).split('').map(Number);
  let sum = 0;
  for (let i = d.length - 1, dbl = true; i >= 0; i--, dbl = !dbl) { let x = d[i]; if (dbl) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return (10 - (sum % 10)) % 10 === Number(s[9]);
}
/** ICD-10-CM code shape (letter, digit, alnum, then up to four more), with or without the dot. Shape only. */
export const validIcd10 = (c) => /^[A-TV-Z][0-9][0-9A-Z](\.?[0-9A-Z]{1,4})?$/i.test(String(c || ''));
/** CPT (five characters, four digits first) or HCPCS Level II (letter A–V and four digits). Shape only. */
export const validProcedure = (c) => /^([0-9]{4}[0-9A-Z]|[A-V][0-9]{4})$/i.test(String(c || ''));

/** Every problem a clearinghouse front-end edit would reject, as [{field, problem}]. Empty means none found. */
export function checkClaim(input = {}) {
  const out = []; const bad = (field, problem) => out.push({ field, problem });
  const { billing = {}, subscriber = {}, payer = {}, claim = {} } = input;
  const lines = claim.lines || [];
  if (!validNpi(billing.npi)) bad('billing.npi', 'not a valid NPI (10 digits and the CMS check digit)');
  if (!/^\d{9}$/.test(String(billing.tin || '').replace(/-/g, ''))) bad('billing.tin', 'tax id must be 9 digits');
  if (!billing.name) bad('billing.name', 'required');
  if (!billing.address || !billing.city || !/^[A-Z]{2}$/.test(billing.state || '') || !/^\d{9}$/.test(String(billing.zip || '').replace(/-/g, ''))) bad('billing.address', 'street, city, two-letter state and a 9-digit ZIP (the 837P billing provider needs ZIP+4)');
  if (!subscriber.last || !subscriber.first) bad('subscriber.name', 'last and first required');
  if (!subscriber.member_id) bad('subscriber.member_id', 'required');
  if (!/^\d{8}$/.test(ymd(subscriber.dob))) bad('subscriber.dob', 'date as YYYY-MM-DD');
  if (!['F', 'M', 'U'].includes(subscriber.sex || 'U')) bad('subscriber.sex', 'F, M or U');
  if (!payer.name || !payer.id) bad('payer', 'name and payer id required');
  if (!claim.id) bad('claim.id', 'your claim number is required (it comes back in the 835 as CLP01)');
  if (!/^\d{2}$/.test(String(claim.place_of_service || ''))) bad('claim.place_of_service', 'two-digit CMS place of service code, e.g. 11 office, 10 telehealth at home');
  const dx = claim.diagnoses || [];
  if (!dx.length) bad('claim.diagnoses', 'at least one ICD-10-CM code');
  if (dx.length > 12) bad('claim.diagnoses', 'at most 12 on one claim');
  dx.forEach((c, i) => { if (!validIcd10(c)) bad(`claim.diagnoses[${i}]`, `"${c}" is not ICD-10-CM shaped`); });
  if (!lines.length) bad('claim.lines', 'at least one service line');
  if (lines.length > 50) bad('claim.lines', 'at most 50 lines on one 837P claim');
  lines.forEach((l, i) => {
    if (!validProcedure(l.code)) bad(`claim.lines[${i}].code`, `"${l.code}" is not a CPT or HCPCS code shape`);
    if (!(Number(l.charge) > 0)) bad(`claim.lines[${i}].charge`, 'a charge above zero');
    if (!/^\d{8}$/.test(ymd(l.date))) bad(`claim.lines[${i}].date`, 'date of service as YYYY-MM-DD');
    const ptr = l.dx_pointers || [1];
    if (!ptr.length || ptr.length > 4 || ptr.some((p) => !(p >= 1 && p <= dx.length))) bad(`claim.lines[${i}].dx_pointers`, `one to four positions, each 1 to ${dx.length || 1}`);
    (l.modifiers || []).forEach((m) => { if (!/^[0-9A-Z]{2}$/i.test(m)) bad(`claim.lines[${i}].modifiers`, `"${m}" is not a two-character modifier`); });
  });
  if (input.provider_signature_on_file !== true && input.provider_signature_on_file !== false) bad('provider_signature_on_file', 'the physician states this (true or false); the kit never assumes it');
  return out;
}

// ── envelope ────────────────────────────────────────────────────────────────────────────────────────────
function envelope({ sender = {}, receiver = {}, control = 1, usage = 'T', now, gsCode, version, st, body }) {
  const { d8, hm } = stamp(now);
  const ctl = num(control, 9);
  const segs = [`ST*${st}*0001*${version}`, ...body];
  segs.push(`SE*${segs.length + 1}*0001`);
  const isa = ['ISA', '00', pad('', 10), '00', pad('', 10), 'ZZ', pad(sender.id || 'SENDER', 15), 'ZZ', pad(receiver.id || 'RECEIVER', 15),
    d8.slice(2), hm, '^', '00501', ctl, '0', usage === 'P' ? 'P' : 'T', ':'].join('*');
  return [isa, `GS*${gsCode}*${clean(sender.id || 'SENDER')}*${clean(receiver.id || 'RECEIVER')}*${d8}*${hm}*${Number(control)}*X*${version}`,
    ...segs, `GE*1*${Number(control)}`, `IEA*1*${ctl}`].join('~\n') + '~\n';
}
const nm1Entity = (code, who = {}, idQual, id) => who.last
  ? `NM1*${code}*1*${clean(who.last)}*${clean(who.first)}****${idQual}*${clean(id)}`
  : `NM1*${code}*2*${clean(who.name)}*****${idQual}*${clean(id)}`;

/** A 270 eligibility request. input: {sender, receiver, payer:{name,id}, provider:{name|last+first, npi}, subscriber:{last,first,member_id,dob}, service_type?='30', date?, trace?, control?, usage?, now?} */
export function build270(input = {}) {
  const { payer = {}, provider = {}, subscriber = {} } = input;
  const problems = [];
  if (!validNpi(provider.npi)) problems.push({ field: 'provider.npi', problem: 'not a valid NPI' });
  if (!payer.name || !payer.id) problems.push({ field: 'payer', problem: 'name and payer id required' });
  if (!subscriber.last || !subscriber.first || !subscriber.member_id) problems.push({ field: 'subscriber', problem: 'last, first and member_id required' });
  if (problems.length) return { ok: false, problems };
  const { d8 } = stamp(input.now);
  const body = [
    `BHT*0022*13*${clean(input.trace || 'ELIG' + d8)}*${d8}*${stamp(input.now).hm}`,
    'HL*1**20*1', nm1Entity('PR', payer, 'PI', payer.id),
    'HL*2*1*21*1', nm1Entity('1P', provider, 'XX', provider.npi),
    'HL*3*2*22*0', `TRN*1*${clean(input.trace || 'ELIG' + d8)}*9${num(provider.npi, 9)}`,
    `NM1*IL*1*${clean(subscriber.last)}*${clean(subscriber.first)}****MI*${clean(subscriber.member_id)}`,
    ...(subscriber.dob ? [`DMG*D8*${ymd(subscriber.dob)}`] : []),
    `DTP*291*D8*${ymd(input.date) || d8}`,
    `EQ*${clean(input.service_type || '30')}`,
  ];
  return { ok: true, draft: true, test: input.usage !== 'P', x12: envelope({ ...input, gsCode: 'HS', version: '005010X279A1', st: '270', body }) };
}

/** A professional claim (837P). Run checkClaim first; build837P refuses while it finds anything. */
export function build837P(input = {}) {
  const problems = checkClaim(input);
  if (problems.length) return { ok: false, problems };
  const { submitter = {}, receiver = {}, billing = {}, subscriber = {}, payer = {}, claim = {} } = input;
  const { d8, hm } = stamp(input.now);
  const total = claim.lines.reduce((s, l) => s + Math.round(Number(l.charge) * 100), 0) / 100;
  const dx = claim.diagnoses.map((c) => String(c).replace('.', '').toUpperCase());
  const body = [
    `BHT*0019*00*${clean(claim.id)}*${d8}*${hm}*CH`,
    `NM1*41*2*${clean(submitter.name || billing.name)}*****46*${clean(submitter.id || input.sender?.id || 'SENDER')}`,
    `PER*IC*${clean(submitter.contact || billing.name)}*TE*${num(submitter.phone || '0', 10)}`,
    `NM1*40*2*${clean(receiver.name || 'RECEIVER')}*****46*${clean(receiver.id || input.receiver?.id || 'RECEIVER')}`,
    'HL*1**20*1',
    nm1Entity('85', billing, 'XX', billing.npi),
    `N3*${clean(billing.address)}`, `N4*${clean(billing.city)}*${billing.state}*${String(billing.zip).replace(/-/g, '')}`,
    `REF*EI*${String(billing.tin).replace(/-/g, '')}`,
    'HL*2*1*22*0',
    `SBR*P*18*${clean(subscriber.group || '')}******${clean(payer.filing_code || 'CI')}`,
    `NM1*IL*1*${clean(subscriber.last)}*${clean(subscriber.first)}****MI*${clean(subscriber.member_id)}`,
    ...(subscriber.address ? [`N3*${clean(subscriber.address)}`, `N4*${clean(subscriber.city)}*${subscriber.state}*${String(subscriber.zip || '').replace(/-/g, '')}`] : []),
    `DMG*D8*${ymd(subscriber.dob)}*${subscriber.sex || 'U'}`,
    `NM1*PR*2*${clean(payer.name)}*****PI*${clean(payer.id)}`,
    `CLM*${clean(claim.id)}*${money(total)}***${claim.place_of_service}:B:${claim.frequency || '1'}*${input.provider_signature_on_file ? 'Y' : 'N'}*A*Y*Y`,
    'HI*' + dx.map((c, i) => `${i ? 'ABF' : 'ABK'}:${c}`).join('*'),
    ...claim.lines.flatMap((l, i) => [
      `LX*${i + 1}`,
      `SV1*HC:${[String(l.code).toUpperCase(), ...(l.modifiers || []).map((m) => m.toUpperCase())].join(':')}*${money(l.charge)}*UN*${l.units || 1}***${(l.dx_pointers || [1]).join(':')}`,
      `DTP*472*D8*${ymd(l.date)}`,
    ]),
  ];
  return { ok: true, draft: true, test: input.usage !== 'P', total: money(total),
    x12: envelope({ sender: input.sender || { id: submitter.id }, receiver: input.receiver || { id: receiver.id }, control: input.control, usage: input.usage, now: input.now, gsCode: 'HC', version: '005010X222A1', st: '837', body }) };
}

// ── reading ─────────────────────────────────────────────────────────────────────────────────────────────
/** Split an X12 interchange into segments, using the delimiters its own ISA declares. */
export function segments(text) {
  const t = String(text || '').replace(/^﻿/, '').trimStart();
  if (!t.startsWith('ISA') || t.length < 106) throw new Error('not an X12 interchange: it must start with a 106-character ISA segment');
  const el = t[3], comp = t[104], term = t[105];
  return { el, comp, segs: t.split(term).map((s) => s.replace(/^[\r\n]+/, '').trim()).filter(Boolean).map((s) => s.split(el)) };
}

const GROUP = { CO: 'contractual obligation (the practice writes it off)', PR: 'patient responsibility', OA: 'other adjustment', PI: 'payer-initiated reduction', CR: 'correction or reversal' };
const COMMON_CARC = { 1: 'deductible', 2: 'coinsurance', 3: 'copay', 45: 'charge exceeds the fee schedule or contracted amount' };
const STATUS = { 1: 'processed as primary', 2: 'processed as secondary', 3: 'processed as tertiary', 4: 'denied', 19: 'processed as primary, forwarded to another payer', 20: 'processed as secondary, forwarded', 21: 'processed as tertiary, forwarded', 22: 'reversal of a previous payment', 23: 'not our claim, forwarded' };
const cas = (s) => { const out = []; for (let i = 2; i + 1 < s.length; i += 3) if (s[i]) out.push({ group: s[1], group_means: GROUP[s[1]] || s[1], reason: s[i], reason_means: COMMON_CARC[s[i]] || null, amount: Number(s[i + 1]) }); return out; };

/** A remittance advice (835) read into {payer, payee, payment, claims:[{id, status, charged, paid, patient_owes, adjustments, lines}]}. */
export function read835(text) {
  const { comp, segs } = segments(text);
  const out = { payer: null, payee: null, payment: null, claims: [], provider_adjustments: [], reason_codes_url: 'https://x12.org/codes/claim-adjustment-reason-codes' };
  let claim = null, line = null, n1 = null;
  for (const s of segs) {
    const id = s[0];
    if (id === 'BPR') out.payment = { amount: Number(s[2]), method: s[4] || null, date: s[16] || null };
    else if (id === 'TRN' && out.payment) out.payment.trace = s[2];
    else if (id === 'N1') { n1 = s[1]; if (n1 === 'PR') out.payer = { name: s[2] }; if (n1 === 'PE') out.payee = { name: s[2], id: s[4] || null }; }
    else if (id === 'CLP') {
      claim = { id: s[1], status: s[2], status_means: STATUS[s[2]] || null, charged: Number(s[3]), paid: Number(s[4]), patient_owes: Number(s[5] || 0), payer_claim_id: s[7] || null, adjustments: [], lines: [] };
      line = null; out.claims.push(claim);
    } else if (id === 'SVC' && claim) {
      const proc = String(s[1] || '').split(comp);
      line = { code: proc[1] || null, modifiers: proc.slice(2).filter(Boolean), charged: Number(s[2]), paid: Number(s[3]), units: s[5] ? Number(s[5]) : null, date: null, adjustments: [] };
      claim.lines.push(line);
    } else if (id === 'DTM' && line && (s[1] === '472' || s[1] === '150')) line.date = s[2];
    else if (id === 'CAS') (line || claim || {}).adjustments?.push(...cas(s));
    else if (id === 'PLB') for (let i = 3; i + 1 < s.length; i += 2) out.provider_adjustments.push({ reason: String(s[i]).split(comp)[0], amount: Number(s[i + 1]) });
  }
  return out;
}
