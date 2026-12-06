# NyayaVault — product walkthrough

Use only the fictional seed corpus. This walkthrough shows implemented workflows, not production
assurance, institutional affiliation, or legal certification. Labels may evolve; follow the named
workspace and controls rather than relying on screen position.

## Prepare

```bash
npm install
npm run seed
npm run dev
```

Open `http://localhost:5173` and `/verify` in separate tabs. Sign in as `r.deshmukh` with the
unchanged demonstration password `pramana`. Set access purpose to `INVESTIGATION`.

Do not reset an existing environment just to rehearse. If a disposable corpus is required, create
separate `PRAMANA_STORAGE` and `PRAMANA_DB` paths before seeding. `npm run reset` destroys demo changes.

## 1. Follow the record

Open an assigned case and a document. Inspect its seal, version, SHA-256 digest, capture metadata,
and ledger reference. Download the original if permitted for the selected purpose.

Explain: NyayaVault connects records and their history. It does not establish that a file’s contents
are true or that its capture circumstances were correctly recorded.

## 2. Check integrity

Run **Verify integrity** on a seeded document. In a disposable demo, use the available tamper control,
then verify again and inspect the digest difference. Restore the original before moving on.

Explain: the recomputed digest differs from the recorded anchor. The default ledger is a local
simulation, not a network of independent institutions. Do not claim that its host cannot rewrite it.

## 3. Inspect custody and production artifacts

Review a document or physical exhibit’s custody history. Follow a transfer and acknowledgement using
accounts authorized for those actions. Open the certificate workflow and inspect its captured hash,
algorithm, custody history, and verification state. Separate signatories fill the required roles.

Explain: signatures marked `SIMULATED-DSC` are demonstration signatures. Certificate generation is a
workflow aid, not a guarantee of legal admissibility or compliance with a prescribed format.

## 4. Understand a refusal

In a separate session, use `a.pawar` or `m.iyer` to request a sensitive case without the necessary
attributes or assignment. Read the returned rule identifier and explanation. Do not change the policy
to make the demonstration pass.

Open **Access policy** with an authorized account. Choose a person, case, action, and purpose;
**Evaluate** and inspect matched rules, failed conditions, obligations, and the final decision.

Explain: the simulator explains a decision without granting access. Rank is not a universal bypass.

## 5. Search and connect

Open **Search** and try `witness saw a maroon vehicle near the school` or `गवाह का बयान`.
Follow a result to its source document. Inspect any policy-withheld count. Use **Run analysis** to
review shared identifiers across accessible cases.

Explain: bilingual retrieval and shared identifiers help review. They are not factual findings or
proof of a connection between people. Local search behavior is not a measured model-accuracy claim.

## 6. Review sensitive workflows and obligations

Open **Sensitive cases**. Inspect pseudonyms, deadlines, identity-vault requests, approval counts,
and waiting periods. A new identity request needs a meaningful written justification; do not reveal
identities merely to make the screen more dramatic.

Open **Obligations**. Inspect deadline urgency, escalation, retention classes, and legal-hold behavior.
Explain the `[VERIFY]` citation markers and placeholder retention periods.

## 7. Inspect the trail

With a permitted account, open **Audit**. Filter by case or denials, inspect an event, and use its
**proof** control after it has been batched. Review the batch’s root and verify through the public
endpoint. Use **Seal batch now** only if appropriate in this disposable environment.

Open **Ledger** and inspect the driver, integrity state, recent blocks, and recorded anchor payloads.
Explain: inclusion proves membership relative to a root; it does not establish event truth. Local
validator roles are simulated and all keys belong to the same process.

## 8. Verify without an account

On `/verify`, select the downloaded original. Observe that only its digest is requested from the API.
Try a different synthetic file and inspect the no-anchor result. Paste a SHA-256 digest to exercise
the alternate input. Invalid digests and request failures must not appear as successful checks.

Explain: matching bytes agree with a validated ledger anchor. A missing match cannot tell us whether
the file changed, was never registered, or belongs to a different environment.

## 9. Review case updates

On `/citizen`, use the seeded case reference `FIR-2026-0142`, request a verification code, and check
status. The displayed code is intentionally a demo shortcut; no real SMS has been sent. Review stage
and communications without exposing evidence or protected identities.

## Close with the boundaries

- Fictional records only; no real evidence belongs in this demo.
- Local ledger and simulated signatures are explicitly labelled.
- Legal citations need verification; certificates and deadlines are not legal advice.
- Derived output supports human review and never replaces the original.
- No external-system integration, production SLA, or independent accessibility certification is claimed.

See [architecture](ARCHITECTURE.md), [legal research](LEGAL_MAPPING.md), and [known gaps](LOOPHOLES.md).
