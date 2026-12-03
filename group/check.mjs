#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node group/check.mjs   Checks a group (group/group.json, or GROUP=<file>): every member practice passes the same
// check.mjs a single practice does, the group page sends and loads nothing, opens with the emergency line, shows each
// member only for the states that member is licensed in, makes no price or praise claim, and its agent layer matches
// the page. Then it builds site/group/ (GROUP_SITE_DIR=<dir> for another). Fix the cause; do not weaken the check.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGroup, buildGroup, STATES } from './build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const gfile = process.env.GROUP || path.join(here, 'group.json');
const base = process.env.GROUP ? path.dirname(gfile) : root;
const problems = [], notes = [];
const bad = (m) => problems.push(m);

let G;
try { G = JSON.parse(readFileSync(gfile, 'utf8')); } catch (e) { console.log('FAIL group.json does not parse: ' + e.message); process.exit(1); }
const g = G.group || {};
if (!g.name || !g.promise) bad('group.name and group.promise are required: what the group is, in one sentence a patient understands');
if (g.site && !/^https:\/\//.test(g.site)) bad('group.site must be an https address (or empty until you have one)');
if (!G.ownership) bad('ownership is required: say who owns each practice, its patients and its records');
if ((G.members || []).length < 2) bad('a group needs at least two members');
if (G.example !== false) notes.push('example is not false: this is the invented example. Replace every field, then set "example": false');

const RISKY = [
  [/\b(the )?best\b|\btop[- ]rated\b|#\s?1\b|\bnumber one\b|\bleading\b|\bworld[- ]class\b|\bpremier\b/i, 'praise with no source'],
  [/\bguarantee|\bcure[sd]?\b|\brisk[- ]free\b/i, 'a promised result'],
  [/\$\s?\d|\bper (visit|month)\b|\bfree\b|\bequity\b|\bstock\b|\bshares? (in|of)\b|\bvest(s|ing)?\b/i, 'a price, "free", or an ownership offer (an offer of equity is a securities question for counsel, never a page line)'],
];
const words = JSON.stringify({ group: g, ownership: G.ownership, not_here: G.not_here });
for (const [re, why] of RISKY) { const m = words.match(re); if (m) bad(`group.json says "${m[0]}": ${why}`); }

// Every member passes the single-practice check, in a scratch folder so site/ is untouched.
let members = [];
for (const m of G.members || []) {
  const f = path.resolve(base, m.practice || '');
  if (!m.practice || !existsSync(f)) { bad(`member "${m.practice}" is not a file`); continue; }
  const dir = mkdtempSync(path.join(tmpdir(), 'opg-'));
  try { execFileSync(process.execPath, [path.join(root, 'check.mjs')], { env: { ...process.env, PRACTICE: f, SITE_DIR: dir }, stdio: 'pipe' }); }
  catch (e) { bad(`member ${m.practice} fails check.mjs: ${String(e.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' / ')}`); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
if (!problems.length) {
  members = loadGroup(G, base);
  const npis = members.map((m) => m.P.practice.npi);
  const dup = npis.find((n, i) => npis.indexOf(n) !== i);
  if (dup && G.example === false) bad(`NPI ${dup} is listed twice: each member is one clinician or one practice`);
  for (const m of members) if (m.P.example !== false && G.example === false) bad(`member ${m.file} is still an invented example`);
  for (const m of members) if (!m.site && !m.tel) bad(`member ${m.file} has neither a site nor a phone: a person could not reach them`);
}

if (!problems.length) {
  const files = buildGroup(G, members);
  const html = files['index.html'];
  if (Buffer.byteLength(html) > 50 * 1024) bad('the group page is over 50 KB');
  if (/<(script|img|link|iframe|source|video|audio)\b[^>]*\b(src|href)=["']?https?:/i.test(html.replace(/<link rel="canonical"[^>]*>/g, ''))) bad('the group page loads something from another host');
  if (/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b|localStorage|sessionStorage|indexedDB|document\.cookie|location\.(hash|search)\s*=/.test(html)) bad('the group page can send or keep what a person chooses');
  if (!/href="tel:911"/.test(html.slice(0, html.indexOf('<h1')))) bad('the group page does not open with the emergency line');
  // Each member's card names only the states that member is licensed in, so the filter can never show someone
  // a clinician who may not see them.
  for (const m of members) {
    const c = (html.match(new RegExp(`<div class="card" id="m${m.i}" data-states="([^"]*)"`)) || [])[1];
    if (c === undefined) bad(`${m.file} has no card on the group page`);
    else if (c.split(' ').sort().join(' ') !== [...m.states].sort().join(' ')) bad(`${m.file}'s card is shown for ${c}, but the practice is licensed in ${m.states.join(' ')}`);
    for (const s of m.states) if (!STATES[s]) bad(`${m.file}: "${s}" is not a state code`);
  }
  const agent = JSON.parse(files['.well-known/agent.json']);
  for (const a of agent.actions) if (!files['llms.txt'].includes(a.url)) bad(`llms.txt does not name the agent.json action ${a.id}`);
  if (!/id="find"/.test(html)) bad('the find_clinician action points at #find, which is not on the page');
  if (!problems.length) {
    const OUT = process.env.GROUP_SITE_DIR || path.join(root, 'site', 'group');
    mkdirSync(path.join(OUT, '.well-known'), { recursive: true });
    for (const [name, body] of Object.entries(files)) writeFileSync(path.join(OUT, name), body);
  }
}

for (const n of notes) console.log('note ' + n);
for (const p of problems) console.log('FAIL ' + p);
console.log(problems.length ? `group check: ${problems.length} to fix` : `group check: pass, ${members.length} members${notes.length ? ` (${notes.length} note)` : ''}`);
process.exit(problems.length ? 1 : 0);
