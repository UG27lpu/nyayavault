# Scoped sharing integration notes

Owner: scoped-sharing worktree. Backend-only; no UI changes.

`src/services/shares.ts` was inspected and is intentionally untouched because it
is a shared initial draft. The canonical runtime lookup is now
`src/services/scopedShares.ts`; the guard must use that action-aware lookup, not
the draft's broad `hasActiveShare`. Do not wire the draft into another access path.

Contract:
- `scope` is a JSON array drawn from `read`, `comment`, `download`; `read` is
  required. Missing scope on POST defaults to read-only for existing clients.
  Existing database grants migrate to read-only without changing any other data.
- Each grant is evaluated independently; a matching grant must cover the exact
  document, action and purpose. Expiry compares instants, not SQLite text.
  Invalid JSON/types/permissions/expiry deny access. Any non-null revocation denies.
- Legacy `document_ids: []` means whole case. New document endpoints only create
  exact-document grants. A document-only grant never opens case-wide endpoints.
- Policy still governs recipients (prosecutor/FSL/court), clearance, jurisdiction,
  sensitive cases and sealed cover. Shares add permission, not restrictions on
  independently assigned officers. They do not confer grant/manage rights.
- Assigned case officers with `document.share` permission manage all grants on a
  document, regardless of original grantor. Grantor identity is provenance, not
  exclusive ownership. Unassigned creators have no implicit management right.
  Readers may list only grants addressed to themselves; they cannot revoke.
  A manager cannot delegate download/comment unless policy also allows that
  capability; a read-only obligation therefore cannot be delegated away.
- POST/GET `/api/documents/:documentId/shares`, DELETE the same path plus
  `/:shareId`. Grantee GET requests must supply `?purpose=<grant purpose>`.
  Singular `/share` aliases preserve the old POST path. POST accepts
  `granteeId`, controlled purpose code `purpose`, `scope`, and either ISO
  `expiresAt` (timezone required) or finite `days` (default 30, maximum 365).
- Revocation is a retained, idempotent state change, never a DELETE of evidence.
  Document-level revocation refuses legacy whole-case/multi-document grants:
  changing those requires a future case-wide management endpoint.
- `comment` is a permission vocabulary entry, not a claim that a commenting UI or
  comment storage has been implemented. Read-only permits the metadata/extracted
  text view, not original bytes. There is no burned-in watermark implementation;
  attribution text/headers are not watermark protection.
- Successful grants/revocations and access decisions enter the existing append-only
  audit log. Each mutation also anchors only its randomized audit leaf hash plus
  an operation code to AccessPolicyRegistry. Recipient, purpose, scope, content
  and narrative remain off chain. Mutation responses expose auditEventId,
  anchorId and anchorStatus. If the ledger is down, mutation/audit stay committed
  and anchorStatus is pending; the existing scheduler can later anchor the event
  in a Merkle audit batch. No database transaction is held across remote I/O.
- Installed custom/older policy versions are not overwritten. Scope enforcement
  is action-aware in the guard even under old broad-share rules; permitting the
  new document.comment action requires a policy version that includes it.

Reference inspiration: SDEMS centralized, expiry-aware permission evaluation and
NyayaVault expiring/revocable view-only sharing. No anonymous bearer links copied.

Verification in this worktree: `npm run typecheck` (both workspaces), `npm test`
(100 passing after rebasing onto main with physical-evidence, real-ocr and
integrity-verify), and `git diff --check`. Tests use disposable SQLite databases and
real local encryption/decryption/ledger anchors, not application storage. EVM
network submission was not exercised. No UI or draft shares.ts changes.
