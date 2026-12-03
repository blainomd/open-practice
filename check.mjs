#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node check.mjs   Builds site/ from practice.json, then fails on anything that would hurt the people this practice
// serves or the clinician's license: a page that sends or loads something, a price, praise with no source, a fact with
// no source, a bad NPI, an intake that does not first ask where the person is, a page over 50 KB, or an agent layer
// that does not match the pages. Fix the cause; do not weaken the check. Zero dependencies, Node 18+.
// PRACTICE=<file> checks another practice.json (the tests use it).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const practiceFile = process.env.PRACTICE || path.join(here, 'practice.json');
const OUT = process.env.SITE_DIR || path.join(here, 'site');
const problems = [], warnings = [];
const bad = (m) => problems.push(m), warn = (m) => warnings.push(m);

let P;
try { P = JSON.parse(readFileSync(practiceFile, 'utf8')); } catch (e) { console.log('FAIL practice.json does not parse: ' + e.message); process.exit(1); }

// 1. practice.json says what a visitor and an agent need, in the visitor's terms.
export function validNpi(npi) {
  const s = String(npi || ''); if (!/^\d{10}$/.test(s)) return false;
  const d = ('80840' + s.slice(0, 9)).split('').map(Number); let sum = 0;
  for (let i = d.length - 1, dbl = true; i >= 0; i--, dbl = !dbl) { let x = d[i]; if (dbl) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return (10 - (sum % 10)) % 10 === Number(s[9]);
}
const pr = P.practice || {}, cu = P.customer || {}, wh = P.where || {};
if (!pr.name || !pr.clinician_role) bad('practice.name and practice.clinician_role are required');
if (!validNpi(pr.npi)) bad(`practice.npi "${pr.npi}" fails the NPI check digit`);
if (pr.npi === '1234567893' && P.example === false) bad('practice.npi is still the CMS example number; use your own');
if (/blainomd\.github\.io\/open-practice/.test(pr.site || '') && P.example === false) bad('practice.site is still the template\'s own address; use yours, or leave it empty until you have one');
if (P.example !== false) warn('example is not false: this is the invented example. Replace every field, then set "example": false');
if (pr.site && !/^https:\/\//.test(pr.site)) bad('practice.site must be an https address (or empty until you have one)');
if (!cu.who || !cu.need) bad('customer.who and customer.need are required: who you serve, and the one need you meet, in their words');
if (!(wh.states || []).length) bad('where.states needs at least one two-letter state: a telehealth visit needs a license where the patient is');
for (const s of wh.states || []) if (!/^[A-Z]{2}$/.test(s)) bad(`where.states: "${s}" is not a two-letter code`);
if (!(P.start || []).length) bad('start needs at least one way to begin a visit');
if (!P.contact?.phone && !P.contact?.booking_url) bad('contact needs a phone or a booking_url: a visitor must be able to reach you');
if (P.contact?.visit_url) {
  // A fixed waiting-room link from the clinician's own video service: the same for every visitor, so it can carry no
  // patient detail. A query or fragment could (a name, a date of birth, an appointment that identifies someone).
  let u = null; try { u = new URL(P.contact.visit_url); } catch {}
  if (!u || u.protocol !== 'https:') bad('contact.visit_url must be an https address');
  else if (u.search || u.hash) bad('contact.visit_url must be a fixed waiting-room link with no ? or # part: a link can never carry a patient detail');
}
if (P.contact?.booking_url && /[?#].*=/.test(P.contact.booking_url)) warn('contact.booking_url carries a query or fragment: make sure it never carries a patient detail');
const intake = P.intake || [];
if (!intake.length) bad('intake needs at least one question');
if (intake[0]?.kind !== 'state') bad('the first intake question must ask which state the person is in (kind "state"), so no one starts a visit you cannot legally take');
if (intake.length > 8) warn(`intake has ${intake.length} questions; each one is a reason to leave. Keep the ones you read at the visit`);
const ids = new Set();
for (const q of intake) {
  if (!/^[a-z][a-z0-9_]*$/.test(q.id || '')) bad(`intake id "${q.id}" must be lowercase letters, digits or _`);
  if (ids.has(q.id)) bad(`intake id "${q.id}" is used twice`); ids.add(q.id);
  if (!['state', 'choice', 'text'].includes(q.kind)) bad(`intake "${q.id}": kind must be state, choice or text`);
  if (q.kind === 'choice' && !(q.options || []).length) bad(`intake "${q.id}": a choice needs options`);
  if (/\b(KOOS|HOOS|PROMIS|Oswestry|NDI|QuickDASH|PHQ-?9|GAD-?7|SF-?36|EQ-?5D)\b/i.test(JSON.stringify(q))) warn(`intake "${q.id}" names a published questionnaire; check its license before copying any wording, or write your own`);
}
for (const f of P.facts || []) if (!/^https:\/\//.test(f.source || '')) bad(`fact "${String(f.says).slice(0, 50)}" has no https source`);

// 2. Words a state board or the FTC can treat as an unsupported claim, and prices.
const RISKY = [
  [/\b(the )?best\b|\btop[- ]rated\b|#\s?1\b|\bnumber one\b/i, 'a superlative with no source'],
  [/\bleading\b|\bworld[- ]class\b|\brenowned\b|\bpremier\b/i, 'praise with no source'],
  [/\bguarantee|\bpain[- ]free\b|\brisk[- ]free\b|\bcure[sd]?\b/i, 'a promised result'],
  [/\b\d(\.\d)? stars?\b|\b5-star\b|\breviews? from\b/i, 'ratings or reviews (they belong on the site that collected them; 16 CFR 465)'],
  [/\$\s?\d|\bUSD\b|\bper (visit|month)\b|\bfree\b/i, 'a price, or "free" (decide and state a price only when something is actually for sale)'],
];
const words = JSON.stringify({ practice: pr, customer: cu, start: P.start, intake, facts: P.facts });
for (const [re, why] of RISKY) { const m = words.match(re); if (m) bad(`practice.json says "${m[0]}": ${why}`); }

// 3. Build, then read what was built.
if (!problems.length) {
  try { execFileSync(process.execPath, [path.join(here, 'build.mjs')], { env: { ...process.env, PRACTICE: practiceFile }, stdio: 'pipe' }); }
  catch (e) { bad('build.mjs failed: ' + String(e.stderr || e.message).split('\n')[0]); }
}
if (!problems.length) {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const built = walk(OUT);
  for (const f of built.filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8'), rel = path.relative(OUT, f);
    if (statSync(f).size > 50 * 1024) bad(`${rel} is over 50 KB`);
    if (/<(script|img|link|iframe|source|video|audio)\b[^>]*\b(src|href)=["']?https?:/i.test(html.replace(/<link rel="canonical"[^>]*>/g, ''))) bad(`${rel} loads something from another host`);
    if (/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b|localStorage|sessionStorage|indexedDB|document\.cookie/.test(html)) bad(`${rel} can send or keep what a person types`);
    if (/<form\b[^>]*\baction=/i.test(html)) bad(`${rel} has a form that posts somewhere`);
    if (!/href="tel:911"/.test(html)) bad(`${rel} does not open with the emergency line`);
  }
  // 45 CFR 149.610(b)(1)(iii)(A): the availability of a Good Faith Estimate for uninsured or self-pay people must be
  // prominently displayed on the practice's website. https://www.ecfr.gov/current/title-45/section-149.610
  const home = existsSync(path.join(OUT, 'index.html')) ? readFileSync(path.join(OUT, 'index.html'), 'utf8') : '';
  if (!/<h2 id="estimate">[^<]*<\/h2>\s*<p>[^]*?Good Faith Estimate[^]*?href="https:\/\/www\.cms\.gov\//.test(home)) bad('index.html does not tell a self-pay patient they may ask for a Good Faith Estimate, which the website must show (45 CFR 149.610(b)(1)(iii)(A))');
  const agent = JSON.parse(readFileSync(path.join(OUT, '.well-known/agent.json'), 'utf8'));
  const llms = readFileSync(path.join(OUT, 'llms.txt'), 'utf8');
  for (const a of agent.actions) {
    if (!llms.includes(a.url)) bad(`llms.txt does not name the agent.json action ${a.id}`);
    const [file, anchor] = a.url.replace(String(pr.site || ''), '').replace(/^\//, '').split('#');
    const page = path.join(OUT, (file || 'index') + (file && file.includes('.') ? '' : '.html'));
    if (!existsSync(page)) bad(`agent.json action ${a.id} points at a page that was not built`);
    else if (anchor && !readFileSync(page, 'utf8').includes(`id="${anchor}"`)) bad(`agent.json action ${a.id} points at #${anchor}, which is not on the page`);
  }
}

for (const w of warnings) console.log('note ' + w);
for (const p of problems) console.log('FAIL ' + p);
console.log(problems.length ? `check: ${problems.length} to fix` : `check: pass${warnings.length ? ` (${warnings.length} note${warnings.length > 1 ? 's' : ''})` : ''}`);
process.exit(problems.length ? 1 : 0);
