# NyayaVault evidence workspaces

Recovered onto durable baseline `75d49de` from the surviving evidence-workflows
session, using only user instructions and successful tool-call arguments from
2026-11-30T16:32 onward. Replayed seven file writes and both nested edit calls
(four replacements). Earlier requests and shell commands were not replayed.

The recovered UI source is exact: editorial repository, split exhibit register
and custody history, document viewer and sharing sidepanel, original local SVGs,
warm canvas, deep-green actions and responsive layouts. This recovery's scope
excluded the shared shell, global styles and other agents' surfaces; all three
recovered UI areas are now merged into integration `main` and applied to the current
runtime. APIs, authorization, ledger identifiers, environment prefixes and
localStorage keys are unchanged. This workflow recovery made no backend, policy,
schema, dependency or original-data changes.

## Surfaces and contracts

- `/evidence`: authenticated workspace, with a selector populated **only** from
  `/api/cases`. An arbitrary `caseId` in the URL cannot trigger an exhibit read.
  Only the returned `cases` array is used; no global/hidden case counts appear.
- Exhibit reads: `GET /api/exhibits?caseId=…&purpose=…`, then
  `GET /api/exhibits/:id?purpose=…` for signed lifecycle and transfer history.
- Registration: `POST /api/exhibits?purpose=…` with
  `{caseId,label,description,tagType,tagId?,location,sealStatus}`. Blank tag IDs
  are omitted so the backend generates them. The **authenticated actor**, not
  a selected account, becomes custodian.
- Proposal: `POST /api/exhibits/:id/transfers?purpose=…` with
  `{toUserId,location,reason}`. Only the recorded current custodian can propose;
  only that custodian can cancel a pending transfer. Only the named recipient
  can acknowledge or reject. Responses use
  `POST /api/exhibits/:id/transfers/:transferId/{acknowledge|reject|cancel}?purpose=…`
  with `{reason}`. Proposed custody/location remain unchanged until acknowledgement.
- Eligible-looking controls use the signed-in account and assignment as hints,
  **not authorization**. Backend policy, clearance, current assignment and current
  custody remain authoritative for every request, including recipient eligibility.
  Recipient options come solely from the already-authorized
  `/api/cases/:caseId?purpose=…` assignment response.
- Failed/pending exhibit anchors are visible. The current custodian can retry
  `POST /api/exhibits/:id/events/:eventId/anchor?purpose=…` without repeating custody.
- `/documents`: a single permitted case at a time. The case route supplies candidate
  IDs; **each candidate is read through the authorized document detail route before
  its metadata is displayed**. Individual 403/404 responses are omitted without
  revealing withheld titles/counts. Other failures produce a retryable error.
  Reads are bounded to six concurrent requests. Search is local title/type/language
  filtering of the authorized results, with a type filter; it is not full-text search.
- Document detail → Sharing:
  `GET /api/documents/:id/shares?purpose=DISCLOSURE`,
  `POST /api/documents/:id/shares` with `{granteeId,purpose,scope,days}`, and
  `DELETE /api/documents/:id/shares/:shareId`.
  Creation and revocation controls require the returned `canManage` flag.
  Read is mandatory; comment/download are optional; expiry is 1–365 days.
  Active and historical scopes are labeled as scope, not guaranteed effective access.
- Sharing uses an **explicit recipient account ID**. The recipient can provide their
  own ID from the signed-in account panel (existing `/api/auth/me` data), or a manager
  can use an already-authorized case assignment ID. Usernames are not account IDs;
  the backend validates another active account and all delegation permissions.
  **No new workflow calls `/api/security/users`**. That existing broad directory has
  no authorization guard and is not a safe recipient discovery contract. It is
  intentionally not consumed or described as secure here. Its pre-existing use
  elsewhere is outside this frontend-only change.
- Document downloads now use the existing API helper, the selected purpose and
  its normal error handling. A denied download does not save a JSON error as a
  file. Blob mode preserves original bytes even for an original JSON document.
  Attribution text is explicitly **not a burned-in watermark**. The UI warns that
  downloads expose unwatermarked originals and revocation cannot recall copies.

## Deliberate limits

- No new endpoint, direct database query, global document inventory, public case
  lookup, global user picker, comment-posting feature or watermark promise.
- The case selector follows the existing `/cases` contract, whose filtering uses
  INVESTIGATION. A document-only grant does not make a case discoverable here;
  a recipient can still use a known authorized document link with the matching
  purpose. Single-document grants do not imply access to other case records.
- Sharing list/management uses DISCLOSURE as requested. A recipient with only a
  different-purpose grant may open the document with that purpose but receive
  a policy denial in the Sharing tab. The UI does not widen access to avoid it.
- Whole-case and multi-document historical grants are shown but not revoked from
  document detail: the backend explicitly refuses this and no case-wide management
  API is available. Changing them requires a future authorized contract.
- No location/seal editing surface was added; registration and custody lifecycle
  were the requested mutation workflows. Legacy exhibits without events or a
  recorded custodian remain viewable without inventing history or custody.
- Loading the library performs document reads, which are audited. The UI explains
  this; it does not claim a lightweight, unimplemented listing endpoint exists.

## Verification on final merged source

Final runtime checks completed in `/home/opx/code/Pramana_190`, copied from `main`
of `/home/opx/code/.nyayavault-integration`, with all three recovered UI areas and
shared shell/global CSS merged. Strict typecheck, `npm test` (**100/100**) and the
production web build passed, followed by the core runner and the secondary runner
on port 4197 (**100 backend + 3 verifier tests**, all nine secondary screens at
desktop/mobile widths). See the [combined check record](../.checks/README.md#final-combined-validation).

The combined evidence smoke then passed against the built web/real local API at
`http://127.0.0.1:4198`, using newly seeded disposable storage. All logged feature
checks and nine scoped axe scans passed, with no browser errors or broad user-route
requests. Cleanup traps removed all disposable stores; the original persistent
volume was retained unchanged.

- `web/tests/evidence-workflows.smoke.mjs`: passed with Chromium. Exercises route
  guards, permitted selector/invalid URL isolation, native registration dialog and
  focus restoration, exact registration/proposal/response payloads, custodian versus
  recipient versus third-party controls, cancellation/rejection/acknowledgement,
  server-preserved state, library filters, keyboard tab navigation, integrity checks,
  demo tamper/restore, custody and version views, certificate generation, separate
  human-approved redaction rendition, document denial suppression, explicit invalid
  recipient ID refusal, canManage restrictions, read-only download denial,
  grant/revoke/history, all three scopes, expiry payloads and byte-exact JSON download.
  No `/api/security/users` requests or browser exceptions.
- Corrected one recovered-test assumption: flipping ciphertext fails authenticated
  decryption, so `actualHash` must be null and the UI must not fabricate a diff.
  A separately intercepted verify response tests single-character diff highlighting.
  This is UI rendering coverage, **not** a real plaintext-tamper scenario.
- Failure UI uses intercepted 403/503 responses; anchor retry rendering uses an
  injected failed status followed by the real retry endpoint, verifying the event
  hash and event count do not change. This is **not** a real ledger outage test.
- All four owned surfaces pass screenshots and no-page-overflow checks at
  1440, 390 and 320px. Nine axe WCAG A/AA scoped audits pass: registration dialog,
  pending recipient handoff, document viewer, plus exhibit/library/sharing surfaces
  at 1440 and 320px. This is not accessibility certification or a screen-reader audit.
- Modern Web Guidance responsive-table and accessibility guidance was searched,
  retrieved and checked against the recovered UI: semantic column headers, named
  keyboard-scrollable table regions, native dialog focus, tab keyboard behavior,
  explicit form labels, decorative SVG semantics and visible focus indicators.
- Local ledger only; external EVM, production credentials, real-time expiry waiting,
  and true concurrent browser mutations were not exercised. Backend authority and
  expiry/concurrency assertions remain covered by the existing server suite.
- Combined shell/global-CSS validation is complete, not pending. The local Vite UI
  responds at `http://localhost:5173`; the rebuilt API container reports NyayaVault
  health with the original persistent volume unchanged. This is local runtime
  validation, not proof of legal acceptability or production readiness.

### Durable artifacts

Saved recovery log: [browser-smoke.log](../.checks/evidence-workflows/browser-smoke.log).
It retains its original branch/output-path metadata; the final runtime rerun is
recorded above. The 16 saved workflow screenshots are under
`.checks/evidence-workflows/screenshots/`, including:

- [Exhibits, 1440px](../.checks/evidence-workflows/screenshots/evidence-1440.png)
- [Library, 1440px](../.checks/evidence-workflows/screenshots/documents-1440.png)
- [Viewer, 1440px](../.checks/evidence-workflows/screenshots/viewer-1440.png)
- [Sharing, 1440px](../.checks/evidence-workflows/screenshots/sharing-1440.png)
- Matching `*-390.png` and `*-320.png` responsive captures.

Core and secondary captures in `.checks/screenshots/` include the combined shell.
The evidence smoke's own capture helper still targets `.evidence-workspace` and
hides the sticky topbar only for screenshots to avoid heading overlays. That capture
scope does not limit the runtime to an unmerged shell or baseline global CSS.

### Reproduce browser smoke

Use a **fresh disposable directory**, not production/default storage. The test
creates synthetic exhibits, documents and grants using existing authenticated APIs.
It never edits the database directly. Node 22.5+ and a Playwright Chromium install
are required; Playwright/axe need not be installed in the application workspaces.

```bash
export PRAMANA_STORAGE="$(mktemp -d /tmp/nyayavault-workflows.XXXXXX)"
export PRAMANA_DB="$PRAMANA_STORAGE/pramana.db"
export PRAMANA_LEDGER=local
npm run seed
npm run build
PORT=4188 npm start
# In another terminal, with the disposable API above still running:
PRAMANA_SMOKE_DISPOSABLE=1 \
  PRAMANA_SMOKE_URL=http://127.0.0.1:4188 \
  PRAMANA_SMOKE_OUTPUT="$PWD/.checks/evidence-workflows/screenshots" \
  PLAYWRIGHT_MODULE=/home/opx/code/apps/repomind/node_modules/playwright/index.mjs \
  CHROMIUM_PATH=/home/opx/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome \
  AXE_MODULE=/home/opx/code/career/portfolio/node_modules/@axe-core/playwright/dist/index.mjs \
  node web/tests/evidence-workflows.smoke.mjs
```

`PLAYWRIGHT_MODULE` may be omitted if `playwright` resolves normally.
`CHROMIUM_PATH` may be omitted when Playwright's matching browser is installed.
`AXE_MODULE` is optional; omitting it skips axe audits, not the browser interactions.
Outputs default to `/tmp/nyayavault-evidence-smoke`; use `PRAMANA_SMOKE_OUTPUT`
for durable captures. Stop the disposable API after testing. Compatibility prefixes
remain `PRAMANA_*` and `pramana.*`; this redesign is not a data/session migration.
