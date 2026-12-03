#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node group/build.mjs   Builds a group's front door into site/group/ from group/group.json (GROUP=<file> for another,
// GROUP_SITE_DIR=<dir> for another output). A group is several clinicians, each with their own open-practice site,
// behind one page: a person says which state they are in and sees only the clinicians licensed there, then starts with
// one of them at that clinician's own practice. Each clinician keeps their own site, patients, records and billing.
// Static, under 50 KB, loads nothing from another host, sends nothing. Zero dependencies, Node 18+.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
export const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

/** group.json (+ the folder its member paths are relative to) → the members, each read from its own practice.json. */
export function loadGroup(G, base = root) {
  return (G.members || []).map((m, i) => {
    const P = JSON.parse(readFileSync(path.resolve(base, m.practice), 'utf8'));
    const site = String(P.practice.site || '').replace(/\/$/, '');
    const tel = String(P.contact?.phone || '').replace(/[^+\d]/g, '');
    return { i, file: m.practice, P, site, tel, states: P.where?.states || [] };
  });
}

/** Pure: group + members → {files}. */
export function buildGroup(G, members, { updated = new Date().toISOString().slice(0, 10) } = {}) {
  const g = G.group || {};
  const site = String(g.site || '').replace(/\/$/, '');
  const all = [...new Set(members.flatMap((m) => m.states))].sort();
  const card = (m) => {
    const P = m.P;
    const go = m.site ? `<a class="btn" href="${esc(m.site)}/start">Prepare for a visit with ${esc(P.practice.name)}</a>` : '';
    const call = m.tel ? ` <a class="btn alt" href="tel:${esc(m.tel)}">Call ${esc(P.contact.phone)}</a>` : '';
    return `<div class="card" id="m${m.i}" data-states="${esc(m.states.join(' '))}">
<b>${esc(P.practice.name)}</b> &middot; ${esc(P.practice.clinician_role)}<br>
For ${esc(P.customer.who.toLowerCase())}: ${esc(P.customer.need.charAt(0).toLowerCase() + P.customer.need.slice(1))}.<br>
<span class="muted">Licensed for visits with people in ${esc(m.states.map((s) => STATES[s] || s).join(', '))} &middot; NPI ${esc(P.practice.npi)} (<a href="https://npiregistry.cms.hhs.gov/provider-view/${esc(P.practice.npi)}">check it</a>)</span>
<p>${go}${call}</p></div>`;
  };
  const CSS = `*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1b1f23;background:#fbfaf7}
main{max-width:40rem;margin:0 auto;padding:1.25rem}h1{font-size:1.6rem;line-height:1.25;margin:.5rem 0}h2{font-size:1.15rem;margin:1.75rem 0 .5rem}
a{color:#0b5c55}.urgent{background:#fff1ec;border:1px solid #e9b8a6;padding:.6rem .8rem;border-radius:8px;font-size:.95rem}
.card{background:#fff;border:1px solid #e4e1d8;border-radius:10px;padding:.9rem 1rem;margin:.6rem 0}.btn{display:inline-block;background:#0b5c55;color:#fff;border:0;border-radius:8px;padding:.6rem 1rem;margin:.25rem 0;font:inherit;text-decoration:none}
.btn.alt{background:#fff;color:#0b5c55;border:1px solid #0b5c55}.muted{color:#5b6168;font-size:.92rem}label{display:block;font-weight:600;margin:1rem 0 .35rem}
select{width:100%;font:inherit;padding:.55rem;border:1px solid #c9c5ba;border-radius:8px;background:#fff}footer{margin:2.5rem 0 1rem;font-size:.85rem;color:#5b6168}`;
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'MedicalOrganization', name: g.name, ...(site ? { url: site + '/' } : {}),
    description: g.promise,
    areaServed: all.map((s) => ({ '@type': 'State', name: STATES[s] || s })),
    member: members.map((m) => ({
      '@type': 'MedicalBusiness', name: m.P.practice.name, description: m.P.customer.need, ...(m.site ? { url: m.site + '/' } : {}),
      identifier: { '@type': 'PropertyValue', propertyID: 'NPI', value: m.P.practice.npi },
      areaServed: m.states.map((s) => ({ '@type': 'State', name: STATES[s] || s })),
    })),
  };
  const index = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(g.name)}: find your clinician</title><meta name="description" content="${esc(g.promise)}">
${site ? `<link rel="canonical" href="${esc(site)}/">` : ''}
<style>${CSS}</style><script type="application/ld+json">${js(jsonld)}</script></head>
<body><main>
<p class="urgent" role="note"><b>An emergency is not a visit.</b> Call <a href="tel:911">911</a> for chest pain, trouble breathing, a stroke sign or a bad fall. For a mental health crisis call or text <a href="tel:988">988</a>.</p>
<p class="muted">${esc(g.name)} &middot; ${members.length} clinicians, each with their own practice</p>
<h1>${esc(g.promise)}</h1>
<section id="find">
<label for="st">Which state is the person who needs care in right now?</label>
<select id="st"><option value="">Choose a state</option>${all.map((s) => `<option value="${s}">${esc(STATES[s] || s)}</option>`).join('')}<option value="other">Another state</option></select>
<p class="muted">A clinician needs a license where the person is during the visit. Your choice stays on this page; nothing is sent.</p>
<p id="none" class="card" hidden>No clinician in this group holds a license there. Look up clinicians licensed in your state in the <a href="https://npiregistry.cms.hhs.gov/search">federal NPI registry</a>.</p>
<div id="list">
${members.map(card).join('\n')}
</div>
</section>
<h2 id="how">How the group works</h2>
<p>${esc(G.ownership)} When you go back, you go back to the same clinician.</p>
${(G.not_here || []).length ? `<h2 id="not-here">What the group does not take</h2>\n<ul>${G.not_here.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
<footer>${esc(g.name)}. This page sends nothing and keeps no record of your choice. Built with <a href="https://github.com/blainomd/open-practice">open-practice</a> (Apache-2.0).</footer>
<script>
const st=document.getElementById('st'),cards=[...document.querySelectorAll('#list .card')],none=document.getElementById('none');
st.addEventListener('change',()=>{const v=st.value;let n=0;
cards.forEach((c)=>{const ok=!v||c.dataset.states.split(' ').includes(v);c.hidden=!ok;if(ok)n++;});
none.hidden=!(v&&n===0);});
</script>
</main></body></html>
`;
  const agent = {
    schema: 'https://solvinghealth.com/schemas/agent-manifest-v1', name: g.name, url: site + '/', updated,
    summary: `${g.promise} ${members.length} clinicians, each with their own practice and NPI, for people in ${all.map((s) => STATES[s] || s).join(', ')}.`,
    publisher: { name: g.name, url: site + '/' },
    jobs_to_be_done: members.map((m) => m.P.customer.need),
    actions: [
      { id: 'find_clinician', label: 'Pick the state the person is in and see only the clinicians licensed there; runs in the browser', url: `${site}/#find`, method: 'GET', auth: 'none', uploads_data: false, phi_allowed: false, safe_to_hand_to_user: true },
      ...members.filter((m) => m.site).map((m) => ({ id: `prepare_with_${m.i}`, label: `Prepare for a visit with ${m.P.practice.name} (${m.P.practice.clinician_role}), for people in ${m.states.join(', ')}`, url: `${m.site}/start#prepare`, method: 'GET', auth: 'none', uploads_data: false, phi_allowed: false, safe_to_hand_to_user: true })),
    ],
    attestation_model: 'Each clinician decides every clinical question at the visit, under their own license and NPI. The group page gives no diagnosis or advice and routes only by the state the person is in.',
    llms_txt: `${site}/llms.txt`,
  };
  const llms = `# ${g.name}

> ${g.promise} ${G.ownership}

- [Find your clinician](${site}/#find): pick the state the person is in; only clinicians licensed there are shown
${members.map((m) => `- ${m.P.practice.name}, ${m.P.practice.clinician_role}, NPI ${m.P.practice.npi}, for people in ${m.states.join(', ')}: ${m.P.customer.need}.${m.site ? ` [Prepare for a visit](${m.site}/start#prepare)` : ''}${m.tel ? ` Phone ${m.P.contact.phone}.` : ''}`).join('\n')}
${(G.not_here || []).length ? `\nNot taken here: ${G.not_here.join('; ')}.\n` : ''}
An emergency is not a visit: 911, or 988 for a mental health crisis.
`;
  return { 'index.html': index, 'llms.txt': llms, '.well-known/agent.json': JSON.stringify(agent, null, 2) + '\n' };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const gfile = process.env.GROUP || path.join(here, 'group.json');
  const G = JSON.parse(readFileSync(gfile, 'utf8'));
  const OUT = process.env.GROUP_SITE_DIR || path.join(root, 'site', 'group');
  const files = buildGroup(G, loadGroup(G, process.env.GROUP ? path.dirname(gfile) : root));
  mkdirSync(path.join(OUT, '.well-known'), { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(OUT, name), body);
  console.log(`built ${OUT} (${Object.keys(files).length} files) from ${path.relative(root, gfile)}`);
}
