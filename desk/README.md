# The desk: your back office, on your own computer

The site in `site/` is what a patient sees, and it keeps nothing. The desk is what you, the clinician, use after the
visit. It runs on your computer and opens no network connection. The notes it writes go in `desk/out/`, which git
ignores, so they are never pushed or published.

| Back-office job | Here | How |
|---|---|---|
| Intake | Built | The patient answers on `/start` and reads or pastes the summary at the visit. |
| Visit note | Built (draft) | `node desk/visit.mjs summary.txt` writes a note with the patient's words under Subjective. You write the rest and sign it. |
| Claim | Built (draft, test) | `node desk/claim.mjs desk/out/visit-….md` builds an ASC X12 837P from a **signed** note, marked test (ISA15 = T). You submit it through your own clearinghouse. |
| Eligibility | Built (draft, test) | `node desk/eligibility.mjs desk/out/visit-….md` builds an ASC X12 270 from the patient lines, before the visit if you like. No signature needed. Your clearinghouse carries it and its 271 answer. |
| Lab tests, prescriptions | Built (draft) | `node desk/order.mjs desk/out/visit-….md` turns the `lab:` and `rx:` lines of a **signed** note into one order sheet for your own lab account and e-prescribing service. It checks the LOINC check digit and that each lab has a diagnosis. A role that cannot order (or `practice.orders: "co-sign"`) gets an order request for the patient's own physician to sign, change or decline. |
| Finding a lab | Linked | [Labs certified for moderate and high complexity tests by ZIP](https://solvinghealth.com/api/v1/labs/clia?zip=80303), from the CMS quarterly file. Send only a ZIP. |
| Remittance | In the kit | `desk/x12.mjs` also reads an 835 remittance ([kit docs](https://solvinghealth.com/developers)). |
| Scheduling | Yours | Put your own booking link in `contact.booking_url`, and your video waiting room in `contact.visit_url`. |
| Prior authorization, inbox, panel over time | Not built | These need a record that persists, and a vendor that signs a business associate agreement with you. Choose one before you build them. |

## The loop
1. The patient sends you their `/start` summary (pasted at the visit, or read out and typed in). Save it as a text file.
2. `node desk/visit.mjs summary.txt`. The desk refuses the note if the patient is in a state where you hold no license.
3. Write Objective, Assessment and Plan. A coding agent can draft words from your own dictation under `AGENTS.md`. The note stays a draft until **you** fill `signed_by` and `signed_on`.
4. Fill the Coding lines: ICD-10-CM diagnoses, one `service:` line per service (code, charge, then any modifiers), the patient's plan details, and `signature_on_file: yes` or `no`.
5. Orders, if any: one `lab: <LOINC> <name>` or `rx: <RXCUI> <name> | <directions> | <quantity> | <refills>` line each, then `node desk/order.mjs desk/out/visit-….md`. A prescription goes only through a certified e-prescribing network; a controlled substance needs EPCS (21 CFR 1311).
6. `node desk/claim.mjs desk/out/visit-….md`. Before it builds anything, it refuses an unsigned note and names every field a clearinghouse would reject.

Coverage first: `node desk/eligibility.mjs desk/out/visit-….md` works as soon as the patient lines are filled, signed or not.

Before the first claim or eligibility request, copy `billing.example.json` to `billing.local.json` (git ignores it) and put in your own tax id, address with ZIP+4, and clearinghouse ids. `DESK_BILLING` points at another file.

## What stays yours
- The clinical decisions and the signature.
- Choosing a clearinghouse and the agreements with it.
- Coding correctly: the desk checks the shape of a code, never whether it is the right code.
- Where `desk/out/` lives. It is patient data on your machine, so encrypt the disk (FileVault or BitLocker).

`x12.mjs` is the open claims kit from SolvingHealth, Apache-2.0, copied here so the desk needs no network.
