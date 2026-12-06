# Secondary workspace recovery

## Provenance and scope

Recovered from tool-call arguments and user instructions/results in:

`/home/opx/.pi/agent/sessions/--tmp-pramana-agents-nyaya-surfaces--/2026-11-30T16-32-48-404Z_01a22d4d-4513-7185-a1e9-7019bfe89643.jsonl`

Only work after the 2026-11-30 16:32 request was replayed. No reasoning content was read.
Commit `52954f7` preserves the recovered owned source before the accessibility follow-up.

- Direct write/edit calls: transcript lines 27, 31, 35, 37, 39, 41, 45, 59, 63, 65, 67, 79, 83, 85, 97.
- Nested edits: lines 29 (Search only, before the original Audit validation failure), 33, 55 (server display strings/colors only), 75, 77.
- The unsuccessful line 73 made no edits and was not replayed.
- The old package-description change was excluded under the current ownership boundary.
- The line 91 browser script was recreated here as `secondary-workspaces.smoke.mjs`, with durable artifact paths and additional safety/interaction checks.
- Diagram assets were regenerated from the recovered `docs/architecture.svg.py` and captured with Chromium. No old shell sequence was blindly replayed.

Owned screens: Search, Audit, Ledger, PolicyConsole, Compliance, WomenSafety, Verifier,
CitizenPortal and Accessibility. Documentation and server display branding were recovered too.
Security/policy logic, data, seed identifiers, signed payload schemas, ledger namespaces,
package names, environment prefixes and browser storage keys remain unchanged.

## Finishing work

Following Modern Web Guidance's responsive-table and accessibility guides:

- Named, keyboard-focusable horizontal table scroll regions, explicit column scopes and sticky headers.
- Programmatically associated simulator/identity-request field labels.
- Native keyboard-operated verifier button with an original inline SVG; hashing remains browser-local and requests remain digest-only GETs.

Horizontal scrolling retains full table semantics rather than hiding columns or destroying header relationships.
No accessibility certification is claimed. Public content preserves local-ledger, fictional-data,
SIMULATED-DSC and derived-output limitations; OCR documentation still points to `docs/local-ocr.md`.

## Final combined validation

All three recovered UI areas, including the shared shell/global CSS, are now merged
into `main` in `/home/opx/code/.nyayavault-integration`. Final runtime checks ran in
`/home/opx/code/Pramana_190` on source copied from that `main`, not a read-only
combined artifact. Strict typecheck, `npm test` (**100/100**) and the production web
build passed first, followed by:

- `bash .checks/run-core-checks.sh`: passed with disposable DB, demo login/cases/mobile.
- `PRAMANA_CHECK_PORT=4197 bash .checks/run-secondary-checks.sh`: passed, including
  **100 backend tests** and `node --import tsx --test web/tests/Verifier.test.tsx` (**3/3**).
- Combined `web/tests/evidence-workflows.smoke.mjs` on port **4198**, with newly
  seeded disposable storage: all logged features and nine scoped axe scans passed
  (including 1440/320px coverage); no browser errors or `/api/security/users` requests.

Secondary runner coverage passed on the final source:

- Nine routes at **1440, 390 and 320px**, with no owned-content viewport overflow or browser exceptions.
- Search suggestions/results, cross-case analysis, policy simulation and evaluation trace.
- Investigator audit refusal/scoping and security-officer oversight, keyboard horizontal table scrolling,
  batch sealing, successful Merkle inclusion proof and Escape dismissal.
- Keyboard file selection, absent-anchor result, invalid-digest error and citizen verification/status.

This final merged-source run supersedes the earlier branch-only and temporary
combined-artifact checks. Combined shell/global-CSS validation is complete.

All write-capable checks used newly seeded disposable storage with explicit
`PRAMANA_STORAGE` and `PRAMANA_DB`; cleanup traps stopped test APIs and removed all
temporary stores. The original persistent volume was retained unchanged.
`run-secondary-checks.sh` reproduces this isolation and refuses an already-running
API on its selected port. The Vite UI responds at `http://localhost:5173`; the API
container was rebuilt with the same persistent volume and reports NyayaVault health.

See the [combined check record](README.md#final-combined-validation). Scoped axe
results are not full WCAG or screen-reader certification. No EVM production proof,
real ledger-outage test, legal acceptability or production readiness is claimed;
saved evidence/workflow security and simulation caveats remain in effect.

```bash
PRAMANA_CHECK_PORT=4197 bash .checks/run-secondary-checks.sh
```

The runner assumes dependencies and the supplied Playwright/Chromium paths are available. It
captures the shared shell and owned pages present in the checked-out branch. Committed screenshots
now show the combined design validated again on updated local `main`.

## Screenshots

- `screenshots/nyaya-search-1440.png`
- `screenshots/nyaya-ledger-1440.png`
- `screenshots/nyaya-policy-390.png`
- `screenshots/nyaya-verify-390.png`
- `screenshots/nyaya-citizen-320.png`
- `screenshots/nyaya-audit-oversight-390.png`
- `screenshots/nyaya-audit-proof-390.png`

The remaining route/width captures are beside these files. These secondary captures
include the shared shell; they are not cropped to owned content. All records in
screenshots are fictional.

## Integration history

After authorization, the secondary branch was rebased onto `main` at `8f6893f`,
preserving core and evidence-workspace recovery. Its runner passed and screenshots
were refreshed before the secondary work was merged. The final current-root checks
above were completed after all three UI areas were merged.
