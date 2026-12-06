# NyayaVault: product brief

NyayaVault brings document review, evidence custody, and access governance into a compact workspace.
It is a prototype with fictional records, not an affiliated institutional service or a production system.

![NyayaVault architecture](architecture.svg)

## The problem

Evidence work spans files, people, permissions, deadlines, and physical objects. A useful workspace
needs to help someone find the right record, understand its provenance, see what changed, and explain
why a particular person can—or cannot—open it.

## The product model

1. **Preserve the original.** Hash, encrypt, sign, and anchor a record. Derived text, review notes,
   redactions, and versions remain distinct from original bytes.
2. **Make access explainable.** Evaluate attributes, assignment, clearance, and purpose with a
   deny-by-default policy. Display the rule and reason when access is refused.
3. **Keep a custody history.** Signed transfers and acknowledgements connect people, documents,
   and physical exhibits without treating possession as permission to read content.
4. **Make integrity checkable.** Show recorded and recomputed digests, ledger references, and
   audit inclusion proofs. The public verifier sends only a browser-computed digest.

## Workspace map

| Workspace | Purpose |
|---|---|
| Overview | Orient to assigned work and next actions |
| Cases | Review context, documents, evidence, custody, and obligations |
| Documents | Inspect records, versions, integrity, certificates, and derived content |
| Evidence | Track physical exhibits, location, seal state, and handoffs |
| Search | Find policy-permitted records and inspect shared identifiers |
| Sensitive cases | Coordinate protected identity requests, approvals, and deadlines |
| Obligations | Review deadlines, retention schedules, and legal holds |
| Access policy | Simulate a request and inspect its complete evaluation trace |
| Audit | Review activity, alerts, batches, and inclusion proofs |
| Ledger | Inspect blocks and anchors with explicit driver limitations |
| Public tools | Verify a file or review fictional case updates without signing in |

## Identity and UI direction

- Public product name: **NyayaVault**.
- Warm canvas `#f8f7f4`, ink `#20251f`, deep green `#234b3d`, white panels, subtle borders.
- Selected editorial serif headings with a clean sans-serif interface.
- Compact navigation and intentional information hierarchy, not mastheads, seals, or campaign colors.
- No implied affiliation, official marks, institutional endorsements, or unverified compliance badges.
- Preserve working controls, accessible native interactions, and explicit refusal explanations.

## Demonstration boundaries

The local ledger holds every validator key in one process. It demonstrates hash-linked records, not
independent consensus. A fingerprint match establishes consistency with the configured anchor, not
truth, authorship, or legal admissibility. `SIMULATED-DSC` signatures and demo SMS remain labelled.

OCR and search are local aids, not authoritative findings. Review extracted text and confidence
states. Statutory references marked `[VERIFY]` need source review; retention periods are placeholders.
External case-system integrations and production identity, key custody, operations, and accessibility
certification are not claimed.

## Compatibility is part of the redesign

The UI rename does not migrate databases or change API routes, payloads, seed identities, environment
variables, package names, browser-storage keys, ledger namespaces, or signed statement prefixes.
Existing records and proofs must continue to work.

## Read next

[Run locally](../README.md) · [Architecture](ARCHITECTURE.md) · [Walkthrough](DEMO_SCRIPT.md) ·
[Legal research](LEGAL_MAPPING.md) · [Known gaps](LOOPHOLES.md) · [Threat model](THREAT_MODEL.md)
