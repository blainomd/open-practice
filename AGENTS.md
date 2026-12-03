<!-- SPDX-License-Identifier: Apache-2.0 -->
# AGENTS.md: how an AI agent builds this practice with the clinician

This repo is one clinician's virtual-care practice on the web. The clinician describes who they serve and the one need
they meet in `practice.json`; `node build.mjs` turns that into the site in `site/`; `node check.mjs` refuses anything
that would hurt the people served or the clinician's license. Whoever builds here (the clinician, or an agent such as
Claude Code, Codex, Cursor or Gemini) follows these rules. Change them only on the clinician's word.

## The loop: build toward the customer
Every session, before writing code:
1. Read `practice.json` → `customer.who`, `customer.need`, `customer.words_they_use`. That person is the only user.
2. Open `site/index.html` and `site/start.html` as that person on a phone. Ask: can they tell in ten seconds that this
   is for them, and can they finish the job (prepare for a visit, then start one) without leaving?
3. Pick the ONE change that most shortens that path. Prefer removing a step over adding a page.
4. Make it, preferably in `practice.json` (the words) and only then in `build.mjs` (the shape).
5. Run `node check.mjs && node --test`. Both must pass. Then commit; a push publishes the site.
6. Tell the clinician in one line what changed for the customer, not what changed in the code.

Ask the clinician only for what only they know: who they serve, the words those people use, the states they are
licensed in, how they want to be reached, and every clinical statement. Decide everything else.

## The rules
1. **No patient data in this repo, ever:** not in code, tests, fixtures, logs, commits or issues. Test with invented
   people only. Never put a name, a date of birth, an answer or a record in a URL. The one exception is `desk/out/`
   (and `desk/billing.local.json`), which git ignores: notes there stay on the clinician's computer. Never commit,
   move or upload them, never read them unless the clinician asks in that session, and never quote them elsewhere.
2. **A patient page sends nothing and keeps nothing:** no fetch, no form post, no storage, no cookie, nothing loaded
   from another host, 50 KB or less. What the person types stays on their device until they read it out or paste it
   at the visit. Connecting a page to a server that receives health information needs a vendor that signs a business
   associate agreement (45 CFR 164.504(e)) and the clinician's decision; do not add one on your own.
3. **The clinician decides every clinical question.** The site gives no diagnosis, triage result or advice. AI may
   draft words; the clinician reads and approves them before they ship. Never call a draft reviewed or approved.
4. **Every fact names its source** (an https link to the primary text), or it is not on the site.
5. **No price, no "free", no superlatives, no reviews or star ratings, no promised results** until the clinician
   decides and can defend each one. A price appears only when something is actually for sale.
6. **The first intake question is where the person is.** A telehealth visit needs a license in the state where the
   patient is during the visit; the site turns away anyone outside `where.states` and shows them where to go instead.
7. **The emergency line opens every page:** 911, and 988 for a mental health crisis.
8. **Do not weaken `check.mjs` to make a change pass.** Fix the change.
9. **The home page tells a self-pay patient they may ask for a Good Faith Estimate** (`#estimate`). Federal rule
   45 CFR 149.610(b)(1)(iii)(A) requires the notice on the practice's website; `check.mjs` refuses a site without it.

## The desk (after the visit)
`desk/` turns the patient's `/start` summary into a draft visit note, and turns a note the clinician signed into a draft
claim, a draft eligibility request and a draft order sheet; see [desk/README.md](desk/README.md). An agent may help
draft Objective, Assessment and Plan from the clinician's own words. It never fills `signed_by` or `signed_on`, never
picks a code, test or drug the clinician did not name, and never sends a claim or an order. A role that holds no
license to order gets an order request for another clinician to sign; never word it as an order. `node --test` proves
the desk refuses an unsigned note and opens no network connection.

## A group (several clinicians)
`group/group.json` lists member practices; `node group/check.mjs` checks each member with `check.mjs`, then builds
`site/group/`. An agent never shows a member for a state that member is not licensed in, never routes by symptom or
urgency (only by where the person is), and never writes an offer of pay, equity or shares on the page.

## What the clinician keeps (this repo provides none of it)
Their license in each state, malpractice cover (ask the carrier in writing about telehealth and any AI drafts), a
business associate agreement with any vendor that touches patient data, the video or phone service they use for
visits, and their own billing. Free, open tools for the back office: https://solvinghealth.com/developers (a claims
kit, drug and lab code lookups, NPI and coverage data).
