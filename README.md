# open-practice

Your virtual-care practice on the web, built toward the people you serve, owned by you. Apache-2.0.

For any licensed clinician: physician, nurse practitioner, physician assistant, physical or occupational therapist,
psychologist, counselor, dietitian, pharmacist. You describe who you serve and the one need you meet; the repo builds
a small, fast site where that person learns it is for them, prepares for a visit on their own phone, and reaches you.
An AI coding agent keeps improving it with you, under the rules in [AGENTS.md](AGENTS.md).

## Three steps
1. **Use this template** (the green button on GitHub), or clone it.
2. **Edit `practice.json`**: who you serve, their need in their own words, the states you are licensed in, how people
   reach you, the questions you want answered before a visit. Set `"example": false`.
3. **Push.** The included workflow runs the check and publishes to GitHub Pages (turn it on once: Settings › Pages ›
   Source: GitHub Actions). Any static host works too: the site is the `site/` folder.

Starting points for other kinds of practice are in [`examples/`](examples): a physical therapist for knee arthritis,
a dietitian for people new to type 2 diabetes, a counselor for family caregivers. Copy one over `practice.json`. All are
invented, and each passes the check.

Or open the repo in Claude Code (or another coding agent) and say:

> Read AGENTS.md. I am a [your role] in [your states]. I help [who] with [the need]. Make this practice mine.

## Check it
```bash
node check.mjs          # builds site/ and refuses what would hurt a patient or your license
node --test             # proves the check refuses each of those things
```
Node 18 or later. No install, no dependencies.

## What you get
- **The front door** (`/`): who it is for, the need, where you can see people, how to start, the facts with sources,
  and the emergency line first. schema.org MedicalBusiness data with your NPI, so search and AI answer engines read it.
- **Before your visit** (`/start`): your questions, answered in the person's browser. Anyone outside your states is
  turned away kindly before they start. Nothing is sent or stored; the person reads or pastes the summary at the visit.
- **Join the video visit** (optional): put your video service's fixed waiting-room link in `contact.visit_url`. The
  check refuses a link with a `?` or `#` part, so a link can never carry a patient detail. The video service sees your
  visits, so it must sign a business associate agreement with you (45 CFR 164.504(e)).
- **The agent layer**: `/llms.txt` and `/.well-known/agent.json` ([schema](https://solvinghealth.com/schemas/agent-manifest-v1)),
  so an AI assistant acting for a patient can find you and hand them the right page.
- **The check** that keeps it that way, and tests that prove the check works.

## After the visit: the desk
[`desk/`](desk) is the back office on your own computer, and it sends nothing. It turns the patient's summary into a
draft visit note, and a note you signed into a draft claim (ASC X12 837P, marked test). Notes stay in `desk/out/`,
which git ignores.

## A group: several clinicians, one front door
[`group/`](group) puts several open-practice sites behind one page. A person says which state they are in and sees only
the clinicians licensed there, then starts with one of them at that clinician's own site; going back means going back
to the same person. Each clinician keeps their own practice, patients, records and billing under their own NPI; the
group shares the front door and nothing else. List each member's `practice.json` in `group/group.json`, say what the
group does not take, and run `node group/check.mjs`: every member must pass the single-practice check, each one is
shown only for the states it is licensed in, and the page makes no price, praise or ownership offer (offering a stake
in a group is a securities question for counsel). [See the example group](https://blainomd.github.io/open-practice/group/).

## What it is not
Not an electronic health record, a clearinghouse, a video service, a payment system or a scheduler; it links to the ones you choose.
No diagnosis, triage or advice: you decide every clinical question at the visit. The site keeps no patient data, so
it needs no business associate agreement; anything you connect that receives health information does.

Part of [SolvingHealth](https://solvinghealth.com/build), open tools for clinicians who build their own practice.
