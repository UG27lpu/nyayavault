# NyayaVault — architecture

NyayaVault is a TypeScript evidence-workflow prototype. The current executable application lives in
`server/` and `web/`; `references/` contains reference projects, not additional deployed services.
All demonstration records are fictional. No institutional affiliation or production certification is implied.

## Runtime shape

```text
React workspace + public tools
            │ HTTP /api
            ▼
Fastify routes → authentication → ABAC → audit → services
                                                  │
                     ┌────────────────────────────┼──────────────────────┐
                     ▼                            ▼                      ▼
             SQLite metadata              encrypted local files    ledger driver
             + FTS5 + derived data        + key hierarchy          local / EVM
```

In development, Vite proxies API requests to the server. When `web/dist` exists, Fastify also serves
the built client and falls back to `index.html` for non-API routes. Public verifier and case-update
routes do not require the signed-in workspace.

## Core invariants

- **Originals stay distinct from renditions.** Versions, redactions, extraction output, and review
  metadata must not silently overwrite sealed source bytes.
- **Content access goes through policy.** Rules combine assignment, clearance, purpose, role,
  district, sensitivity, grants, and emergency state. Deny overrides permits; unmatched requests deny.
- **A refusal is explainable.** Rule identifiers, reasons, and legal-research bases remain visible.
- **No original content on the ledger.** The anchor guard rejects forbidden payload fields. This is
  a schema boundary, not a guarantee that arbitrary uploaded content contains no personal data.
- **Derived output is not authoritative.** OCR, entities, classification, and search metadata need
  human review and remain separate from the sealed original.

## Documents and keys

Document sealing computes a SHA-256 digest, creates an envelope-encrypted object, signs a statement,
and records an anchor. These actions occur in the backend; they do not prove what happened to the
file before it was uploaded. Stored algorithm identifiers support explicit verification.

AES-256-GCM data keys are wrapped through a case-key/master-key hierarchy. Document identity is
bound as associated data. Local master-key files and officer Ed25519 keys are demonstration key
custody, not HSM protection. Signatures are labelled `SIMULATED-DSC` rather than presented as
certified digital signatures.

Sealed-cover workflows use Shamir threshold sharing. Identity-vault workflows separately require
justification, approvals, and a waiting period. Neither ordinary role seniority nor a UI action may
bypass these controls. See `server/src/services/sealedCover.ts`, `wsd.ts`, and the policy rules.

## Access and audit

`server/src/guard.ts` connects access decisions to audit records and anomaly scoring. Policy rules
are versioned data in `server/src/policy/ruleset.ts`; their active hash is anchored. The policy
simulator explains a request without granting the caller the simulated identity’s permissions.

Audit events are batched into Merkle trees. An inclusion proof reconstructs a root from one leaf and
a sibling path without exposing the rest of the batch. A valid proof establishes membership relative
to that root. It does not establish the truth of the event or the independence of the ledger host.

Custody events cover both documents and physical exhibits. Signed transfers and acknowledgements
record handoff state, but custody alone is not a content-read entitlement.

## Ledger model

The default driver is a hash-linked, embedded **local simulation**. All validator keys live in the
same process. Recomputing links can detect inconsistency, but a host controlling the database and
keys is not independently checked by other institutions. Do not describe it as immutable production
infrastructure or independent consensus.

The optional EVM driver uses the contracts in `contracts/`. Development deployment instructions
are in the README. Real transactions on a local development network still do not establish
independent operation, governance, recovery procedures, or production resilience.

Anchors contain fingerprints, version references, restricted custody-event metadata, audit roots,
policy hashes, and lifecycle records—not original file bytes. Existing ledger namespaces and
signed statement prefixes are compatibility identifiers and remain unchanged by the UI rename.

## Search and extraction

Search combines lexical retrieval with deterministic vector-style retrieval and a curated bilingual
lexicon. Results are policy-filtered; the interface retains withheld-result explanations. Cross-case
analysis resolves shared identifiers within accessible records. It is a review aid, not a conclusion
about people or guilt.

Local extraction supports native text and OCR paths. Dependencies, language models, image/PDF
handling, and review behavior are documented in [local-ocr.md](local-ocr.md). Do not quote reference
project accuracy metrics as measurements of this application.

## Public tools

- **Document verifier:** reads the selected file with Web Crypto in the browser and sends only a
  SHA-256 digest by GET. Hashing failure never falls back to uploading bytes. The endpoint checks
  anchor consistency. A match is not an authorship, truth, or admissibility judgment.
- **Case updates:** sends a reference and verification code to the API. SMS is simulated, and the
  demo code is displayed. Only status and communications are returned, not investigative records.
- **Product information:** documents demonstration limits and accessibility work. No independent
  accessibility audit or WCAG certification is claimed.

## Demo versus deployment

| Area | This repository | Deployment work still required |
|---|---|---|
| Identity | Demo credentials and bearer tokens | Managed identities, MFA, device controls, session hardening |
| Signing | Ed25519, `SIMULATED-DSC` | Applicable certified-signature integration and credential validation |
| Key custody | Local key files | HSM/managed key custody, rotation, escrow, recovery ceremonies |
| Storage | Local encrypted objects and SQLite | Operational storage controls, backups, recovery and capacity validation |
| Ledger | Local simulation or optional EVM | Independent operators, governance, monitoring and failure testing |
| Extraction | Local processing and review metadata | Representative evaluation, language coverage, review operations |
| Notifications | Demo code and notification records | Provider integration and verified delivery/error handling |
| Legal rules | Research citations and placeholder periods | Jurisdiction-specific professional review |
| External systems | Design integration points | Approved adapters, contracts, authorization, and operational testing |
| Accessibility | Responsive UI and native controls | Assistive-technology testing and independent audit |

No hosting provider, data-residency certification, national scale, uptime SLA, or production security
approval is asserted. A deployment needs its own threat model, retention policy, legal basis, and
operational review. See [THREAT_MODEL.md](THREAT_MODEL.md) and [LOOPHOLES.md](LOOPHOLES.md).
