#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node build.mjs   Builds the practice's site into site/ from practice.json. Zero dependencies, Node 18+.
// Every page is static, under 50 KB, loads nothing from another host and sends nothing anywhere.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const P = JSON.parse(readFileSync(process.env.PRACTICE || new URL('practice.json', root), 'utf8'));
const OUT = process.env.SITE_DIR ? new URL('file://' + process.env.SITE_DIR.replace(/\/?$/, '/')) : new URL('site/', root);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON inside an inline <script>: escape < so no value can close the script tag.
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const site = String(P.practice.site || '').replace(/\/$/, '');
const tel = String(P.contact?.phone || '').replace(/[^+\d]/g, '');
const places = [...(P.where.cities || []), ...(P.where.states || [])];
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
const stateNames = (P.where.states || []).map((s) => STATES[s] || s);

const CSS = `*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1b1f23;background:#fbfaf7}
main{max-width:40rem;margin:0 auto;padding:1.25rem}h1{font-size:1.6rem;line-height:1.25;margin:.5rem 0}h2{font-size:1.15rem;margin:1.75rem 0 .5rem}
a{color:#0b5c55}.urgent{background:#fff1ec;border:1px solid #e9b8a6;padding:.6rem .8rem;border-radius:8px;font-size:.95rem}
.card{background:#fff;border:1px solid #e4e1d8;border-radius:10px;padding:.9rem 1rem;margin:.6rem 0}.btn{display:inline-block;background:#0b5c55;color:#fff;border:0;border-radius:8px;padding:.7rem 1.1rem;font:inherit;text-decoration:none;cursor:pointer}
.muted{color:#5b6168;font-size:.92rem}label{display:block;font-weight:600;margin:1rem 0 .35rem}select,textarea,input{width:100%;font:inherit;padding:.55rem;border:1px solid #c9c5ba;border-radius:8px;background:#fff}
pre{white-space:pre-wrap;background:#fff;border:1px solid #e4e1d8;border-radius:8px;padding:.8rem}footer{margin:2.5rem 0 1rem;font-size:.85rem;color:#5b6168}`;

const URGENT = `<p class="urgent" role="note"><b>An emergency is not a visit.</b> Call <a href="tel:911">911</a> for chest pain, trouble breathing, a stroke sign or a bad fall. For a mental health crisis call or text <a href="tel:988">988</a>.</p>`;
const page = (title, desc, body, extraHead = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${site ? `<link rel="canonical" href="${esc(site)}${title.startsWith('Before') ? '/start' : '/'}">` : ''}
<style>${CSS}</style>${extraHead}</head>
<body><main>
${body}
<footer>${esc(P.practice.name)} &middot; ${esc(P.practice.clinician_role)} &middot; NPI ${esc(P.practice.npi)} (<a href="https://npiregistry.cms.hhs.gov/provider-view/${esc(P.practice.npi)}">check it in the federal registry</a>)<br>
This site sends nothing you type anywhere and keeps no record of it. Built with <a href="https://github.com/blainomd/open-practice">open-practice</a> (Apache-2.0).</footer>
</main></body></html>
`;

const contactHtml = () => [
  tel ? `<a class="btn" href="tel:${esc(tel)}">Call ${esc(P.contact.phone)}</a>` : '',
  P.contact?.booking_url ? ` <a class="btn" href="${esc(P.contact.booking_url)}">Book a time</a>` : '',
].join('');

const jsonld = {
  '@context': 'https://schema.org', '@type': 'MedicalBusiness', name: P.practice.name,
  ...(site ? { url: site + '/' } : {}),
  description: `${P.customer.need}. For ${P.customer.who.toLowerCase()}.`,
  identifier: { '@type': 'PropertyValue', propertyID: 'NPI', value: P.practice.npi },
  areaServed: [...(P.where.cities || []).map((c) => ({ '@type': 'City', name: c })), ...stateNames.map((s) => ({ '@type': 'State', name: s }))],
  availableService: (P.start || []).map((s) => ({ '@type': 'MedicalProcedure', name: s.label })),
  ...(tel ? { telephone: tel } : {}),
};

const index = page(
  `${P.practice.name}: ${P.customer.need}`,
  `${P.customer.need}. For ${P.customer.who.toLowerCase()} in ${places.join(', ')}.`,
  `${URGENT}
<p class="muted">${esc(P.practice.name)} &middot; ${esc(P.practice.clinician_role)}</p>
<h1>For ${esc(P.customer.who.toLowerCase())}: ${esc(P.customer.need.charAt(0).toLowerCase() + P.customer.need.slice(1))}.</h1>
<p>Visits happen by video or phone, for people in ${esc(stateNames.join(', '))}${(P.where.cities || []).length ? ` (${esc(P.where.cities.join(', '))} and nearby)` : ''}. The person who needs care must be in ${stateNames.length === 1 ? 'that state' : 'one of those states'} during the visit.</p>
<p><a class="btn" href="start">Before your visit: ${P.intake.length} short questions</a></p>
<p class="muted">The answers stay on your phone. You read them out or paste them at the visit.</p>
<h2 id="how">How to start</h2>
${(P.start || []).map((s) => `<div class="card"><b>${esc(s.label)}</b><br>${esc(s.how)}</div>`).join('\n')}
<p>${contactHtml()}</p>
<h2 id="estimate">If you pay for care yourself</h2>
<p>If you have no insurance, or will not use it for this care, you can ask ${esc(P.practice.name)} for a Good Faith Estimate of the expected charges, when you schedule or whenever you ask about cost. It comes in writing and lists each expected service with its code. If the bill is substantially more than the estimate, you can dispute it. <a href="https://www.cms.gov/medical-bill-rights/help/guides/good-faith-estimate">Your right to a Good Faith Estimate (CMS)</a></p>
<p class="muted">To see what Medicare allows for a code where you live, as a reference: <a href="https://solvinghealth.com/before-you-pay">solvinghealth.com/before-you-pay</a>.</p>
<h2 id="sounds-like">It sounds like this</h2>
<ul>${(P.customer.words_they_use || []).map((w) => `<li>&ldquo;${esc(w)}&rdquo;</li>`).join('')}</ul>
<h2 id="facts">Facts, with where each came from</h2>
<ul>${(P.facts || []).map((f) => `<li>${esc(f.says)} <a href="${esc(f.source)}">Source</a></li>`).join('')}</ul>`,
  `<script type="application/ld+json">${js(jsonld)}</script>`,
);

const field = (q) => {
  const id = 'q-' + q.id;
  if (q.kind === 'state') return `<label for="${id}">${esc(q.ask)}</label><select id="${id}" name="${esc(q.id)}" required><option value="">Choose a state</option>${Object.entries(STATES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`;
  if (q.kind === 'choice') return `<label for="${id}">${esc(q.ask)}</label><select id="${id}" name="${esc(q.id)}" required><option value="">Choose one</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`;
  return `<label for="${id}">${esc(q.ask)}</label><textarea id="${id}" name="${esc(q.id)}" rows="3" required maxlength="600"></textarea>`;
};
const away = (P.next_for_the_visitor || [])[0];
const start = page(
  `Before your visit with ${P.practice.name}`,
  `${P.intake.length} questions to answer before a visit. The answers stay on your device.`,
  `${URGENT}
<h1 id="prepare">Before your visit</h1>
<p>Answer these, then read them out or paste them at the visit. Nothing you type leaves this page: it is not sent, saved or logged.</p>
<form id="f" novalidate>
${P.intake.map(field).join('\n')}
<p><button class="btn" type="submit">Make my visit summary</button></p>
<p id="err" class="urgent" role="alert" hidden></p>
</form>
<section id="out" hidden>
<h2>Your visit summary</h2>
<pre id="sum"></pre>
<p><button class="btn" type="button" id="copy">Copy it</button> <button class="btn" type="button" onclick="print()">Print it</button></p>
<h2>Now start the visit</h2>
${(P.start || []).map((s) => `<div class="card"><b>${esc(s.label)}</b><br>${esc(s.how)}</div>`).join('\n')}
<p>${contactHtml()}</p>
${P.contact?.visit_url ? `<h2 id="join">At your visit time</h2>\n<p><a class="btn" href="${esc(P.contact.visit_url)}">Join the video visit</a></p>\n<p class="muted">This is the practice's own waiting room. Nothing about you is in the link; you give your first name when you arrive.</p>` : ''}
</section>
<section id="elsewhere" hidden>
<h2>This practice can't see someone in that state</h2>
<p>A clinician needs a license where the person is during the visit, and this practice holds one for ${esc(stateNames.join(', '))} only.</p>
${away ? `<p><a class="btn" href="${esc(away.go)}">${esc(away.label)}</a></p>` : ''}
</section>
<script>
const STATES_OK=${js(P.where.states || [])};const Q=${js(P.intake.map((q) => ({ id: q.id, ask: q.ask })))};
const f=document.getElementById('f'),err=document.getElementById('err');
f.addEventListener('submit',(e)=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));
const missing=Q.filter((q)=>!String(v[q.id]||'').trim());
if(missing.length){err.textContent='Please answer: '+missing.map((q)=>q.ask).join(' / ');err.hidden=false;document.getElementById('q-'+missing[0].id).focus();return;}
err.hidden=true;
if(v.state&&!STATES_OK.includes(v.state)){document.getElementById('elsewhere').hidden=false;document.getElementById('out').hidden=true;return;}
document.getElementById('elsewhere').hidden=true;
const shown=(q)=>{const el=document.getElementById('q-'+q.id);return el.selectedOptions?el.selectedOptions[0].text:String(v[q.id]).trim();};
document.getElementById('sum').textContent=Q.map((q)=>q.ask+'\\n  '+shown(q)).join('\\n');
const o=document.getElementById('out');o.hidden=false;o.scrollIntoView();});
document.getElementById('copy').addEventListener('click',()=>{navigator.clipboard&&navigator.clipboard.writeText(document.getElementById('sum').textContent);});
</script>`,
);

const actions = [
  { id: 'prepare_visit', label: `Answer ${P.intake.length} questions before a visit and get a summary to read out; runs in the browser`, url: `${site}/start#prepare`, method: 'GET', auth: 'none', uploads_data: false, phi_allowed: false, safe_to_hand_to_user: true },
  ...(P.contact?.visit_url ? [{ id: 'join_visit', label: 'Join the practice\'s video waiting room at the visit time; the link carries nothing about the person', url: `${site}/start#join`, method: 'GET', auth: 'none', uploads_data: false, phi_allowed: false, safe_to_hand_to_user: true }] : []),
  { id: 'how_to_start', label: 'The ways to begin a visit and how to reach the practice', url: `${site}/#how`, method: 'GET', auth: 'none', uploads_data: false, safe_to_hand_to_user: true },
];
const agent = {
  schema: 'https://solvinghealth.com/schemas/agent-manifest-v1', name: P.practice.name, url: site + '/', updated: new Date().toISOString().slice(0, 10),
  summary: `${P.practice.clinician_role} (NPI ${P.practice.npi}). ${P.customer.need}. For ${P.customer.who.toLowerCase()} in ${stateNames.join(', ')}. Visits by ${(P.start || []).map((s) => s.mode).join(' or ')}.`,
  publisher: { name: P.practice.name, url: site + '/' },
  audience: [P.customer.who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')],
  jobs_to_be_done: [P.customer.need, ...(P.customer.words_they_use || [])],
  actions,
  attestation_model: 'The clinician decides every clinical question at the visit, under their own license and NPI. This site gives no diagnosis or advice, and an AI agent must not present anything here as the clinician\'s answer.',
  llms_txt: `${site}/llms.txt`,
};
const llms = `# ${P.practice.name}

> ${P.customer.need}. For ${P.customer.who.toLowerCase()}. ${P.practice.clinician_role}, NPI ${P.practice.npi}. Visits by ${(P.start || []).map((s) => s.mode).join(' or ')} for people in ${stateNames.join(', ')} during the visit.

- [How to start](${site}/#how): ${(P.start || []).map((s) => s.label.toLowerCase()).join('; ')}${tel ? `; phone ${P.contact.phone}` : ''}
- [Before your visit](${site}/start#prepare): ${P.intake.length} questions, answered in the browser; nothing is sent or stored
- [If you pay for care yourself](${site}/#estimate): ask for a Good Faith Estimate (45 CFR 149.610)
${P.contact?.visit_url ? `- [Join the video visit](${site}/start#join): the practice's own waiting room; the link carries nothing about the person\n` : ''}- [Agent manifest](${site}/.well-known/agent.json)

An emergency is not a visit: 911, or 988 for a mental health crisis.
`;

mkdirSync(new URL('.well-known/', OUT), { recursive: true });
const files = {
  'index.html': index, 'start.html': start, 'llms.txt': llms, '.well-known/agent.json': JSON.stringify(agent, null, 2) + '\n',
  'robots.txt': `User-agent: *\nAllow: /\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ''}`,
  'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/start'].map((p) => `<url><loc>${esc(site + p)}</loc></url>`).join('')}</urlset>\n`,
  '.nojekyll': '',
};
for (const [name, body] of Object.entries(files)) writeFileSync(new URL(name, OUT), body);
console.log(`built ${OUT.pathname} (${Object.keys(files).length} files) from practice.json`);
