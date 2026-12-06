# NyayaVault

**Evidence work, with a clearer chain of trust.**

NyayaVault is a working evidence and document-workflow prototype: encrypted originals, versioned
records, signed custody events, explainable access decisions, and a public fingerprint verifier.
The interface uses a warm, compact workspace designed for careful review—not institutional branding.
It is not an affiliated public service, a legal certification, or a replacement for existing case systems.

![NyayaVault architecture](docs/architecture.svg)

## Run locally

Requires **Node.js 22.5+** (24 recommended). Install the application from this checkout:

```bash
npm install
npm run seed
npm run dev      # API :4000, web :5173
```

Open **http://localhost:5173**. Existing demonstration accounts use the password `pramana`.
That credential is intentionally unchanged; the product rename does not migrate stored data.

| Account | Demonstration role | Workflow to explore |
|---|---|---|
| `r.deshmukh` | SI Rohini Deshmukh, assigned woman officer | Sensitive cases and protected statements |
| `a.pawar` | SI Amit Pawar, assigned to general cases | Scoped case access and policy explanations |
| `m.iyer` | DSP Meera Iyer, district supervisor | Oversight without an implicit sensitive-content bypass |
| `n.banerjee` | APP Nandita Banerjee, prosecutor | Records made available through explicit grants |
| `d.security` | CISO Divya Nair | Audit oversight without case-content access |

Public pages: **/verify** (document verifier), **/citizen** (case updates), and
**/accessibility** (product information, accessibility notes, and help).

```bash
npm run typecheck   # strict TypeScript, server and web
npm test            # server tests
npm run build       # built web application, also served by the API
npm run reset       # destructive: rebuild the fictional corpus; restart the API afterwards
```

OCR prerequisites and local model configuration are documented in [docs/local-ocr.md](docs/local-ocr.md).
The UI smoke procedure is in [docs/EVIDENCE_WORKFLOWS_UI.md](docs/EVIDENCE_WORKFLOWS_UI.md).

## Workspaces

- **Cases, documents, and evidence:** capture and review originals, follow versions and custody,
  manage physical exhibits, and produce certificate and bundle artifacts.
- **Search:** keyword and cross-script retrieval, with policy-filtered results and cross-case identifiers.
- **Sensitive cases:** protected identity vaults, approvals, waiting periods, and officer-attribute checks.
- **Obligations:** deadline calculations, escalation, retention schedules, and legal holds.
- **Access policy:** inspect installed rules and simulate a request with a complete evaluation trace.
- **Audit and ledger:** inspect activity, Merkle batches, inclusion proofs, blocks, and anchor payloads.
- **Public verifier:** hash a file in the browser and send only its SHA-256 digest to the API.
- **Case updates:** inspect fictional progress notices using a simulated verification-code flow.

## What the demonstration does—and does not prove

| Area | Implemented here | Limitations |
|---|---|---|
| Originals | Hashing, envelope encryption, signatures, and version links | Local file storage is not independently administered WORM storage |
| Access | Attribute-based rules, deny-overrides, mandatory purpose, decision trace | Demo passwords and bearer tokens are not production identity assurance |
| Custody | Signed handoffs for documents and physical exhibits | Identity and capture circumstances still require external verification |
| Ledger | Hash-linked local ledger and an optional EVM driver | Default validator keys all live in one process; no independent consensus |
| Audit | Batched Merkle roots and inclusion proofs | Inclusion proves consistency with a root, not that the event is truthful |
| Signing | Ed25519, labelled `SIMULATED-DSC` | Not a certified digital-signature service |
| OCR and search | Local extraction, review states, deterministic bilingual search | Derived output needs human review; no accuracy guarantees |
| Certificates | Hash, capture, custody, verification, and dual-signature workflow | Not a guarantee of legal admissibility or prescribed-format compliance |
| Case updates | Reference lookup and demo verification codes | SMS delivery is simulated; no real messages are sent |
| Integrations | Architectural integration points | No claimed live connection to external justice or identity systems |

**Use fictional data only.** No real case material belongs in this demonstration. AI-derived text and
metadata never replace the sealed original. Statutory references marked `[VERIFY]` need source review;
retention periods and deadline rules must not be relied on as legal advice.

A matching fingerprint means the bytes agree with an anchor in the configured ledger. It does not
establish authorship, truth, lawful collection, or independent operation of that ledger.

## Repository layout

```text
server/src/core/       hashing, Merkle trees, envelope encryption, Ed25519, Shamir
server/src/policy/     access rules and evaluator
server/src/ledger/     local ledger and optional EVM driver
server/src/services/   documents, custody, audit, certificates, extraction, search, retention
server/src/seed/       fictional corpus
web/                  React + TypeScript workspaces and public tools
contracts/            standalone Solidity contracts and Hardhat tests
references/           reference implementations; not the running application
docs/                 architecture, workflow walkthrough, legal research, threat model
```

## Optional EVM development network

The default local ledger needs no network setup. To use the optional driver:

```bash
cd contracts && npm install
npx hardhat node       # leave running in a separate terminal
npx hardhat test
npx hardhat run scripts/deploy.ts --network localhost
cd .. && PRAMANA_LEDGER=evm npm run dev
```

A local Hardhat network is still a development setup, not an independently operated consortium.
Deployment addresses and network configuration must match the configured driver.

### Compatibility

The public product name is **NyayaVault**. Existing package names, `PRAMANA_*` environment variables,
`pramana.*` browser-storage keys, database paths, ledger namespaces, signed statements, and seed
identifiers remain unchanged intentionally. Renaming these would break compatibility with existing
records and proofs. HTTP metadata header names also retain their existing API contract.

## Documentation

- [Project brief](docs/PROJECT_BRIEF.md) · [Architecture](docs/ARCHITECTURE.md)
- [Walkthrough](docs/DEMO_SCRIPT.md) · [Legal research](docs/LEGAL_MAPPING.md)
- [Threat model](docs/THREAT_MODEL.md) · [Known gaps](docs/LOOPHOLES.md)
- [Solution design](docs/SOLUTION.md) · [Contributing](CONTRIBUTING.md)

MIT License. See [LICENSE](LICENSE).
