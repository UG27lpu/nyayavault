# NyayaVault recovery and combined checks

## Core recovery provenance

Recovered the current core design from the saved session
`2026-11-30T15-31-11-429Z_01a22d14-dbc4-70b1-9554-a658829e8482.jsonl`,
using only the user instruction at `2026-11-30T16:32:47Z`, later tool-call arguments,
and tool results. No encrypted reasoning was read.

Replayed source calls: lines 145, 147, 149, 151, 153, 155, 159, 161, 163, 167,
and 169. Both exact-replacement edit calls matched the durable baseline without
adaptation. The two post-cutoff codemode calls contained reads only. The reference
inspection script from line 139 is recreated here with durable output paths.
No earlier requests, old shell commands, or unowned changes were replayed.

Finishing changes beyond the saved session:
- Product title, description, theme color and original SVG favicon in `web/index.html`.
- Route-specific titles in owned shell components and login.
- A word-space at the hidden mobile line break in the login headline.
- Named, keyboard-scrollable entity table; table captions and header scopes.

## Final combined validation

All three recovered UI areas are merged into `main` in
`/home/opx/code/.nyayavault-integration`, including the shared shell and global CSS.
The following checks completed on that final merged source copied to the current
runtime root `/home/opx/code/Pramana_190` (which has no Git metadata), not on an
unmerged branch or a temporary combined artifact:

- `npm run typecheck`: strict server/web typecheck passed.
- `npm test`: **100/100 passed**.
- `npm run build`: production web build passed.
- `bash .checks/run-core-checks.sh`: passed with a disposable database, demo login,
  cases/workspace interactions and mobile checks.
- `PRAMANA_CHECK_PORT=4197 bash .checks/run-secondary-checks.sh`: passed,
  including **100 backend + 3 verifier tests** and all nine secondary public/workspace
  screens at desktop/mobile widths (1440, 390 and 320px).
- `web/tests/evidence-workflows.smoke.mjs` against port **4198**, with newly seeded
  disposable storage: all logged feature checks and **nine scoped axe scans** passed
  (including 1440/320px coverage), with no browser errors or `/api/security/users`
  requests. See [workflow coverage and caveats](../docs/EVIDENCE_WORKFLOWS_UI.md).

All disposable storage directories were removed by cleanup traps; the original
persistent volume was retained unchanged. The local Vite UI is responding at
`http://localhost:5173`; the API container was rebuilt without replacing its
persistent volume, and its health response identifies **NyayaVault**.

These results complete combined integration validation; no shell/global-CSS rerun
is pending. They do not establish full WCAG or screen-reader certification, EVM
production proof, behavior during a real ledger outage, legal acceptability or
production readiness. Existing workflow/security caveats still apply.

## Reproduce core checks

From the repo root:

```sh
bash .checks/run-core-checks.sh
```

The runner creates a fresh temporary storage directory, sets **both**
`PRAMANA_STORAGE` and `PRAMANA_DB`, runs checks and seeds fictional data, then
starts an isolated built-web/API process on port 4191. It cleans up that process
and storage on exit. Override the port with `NYAYA_CHECK_PORT`. Never point this
smoke at the original project storage. Existing environment/storage identifiers,
API contracts and the local ledger chain ID are intentionally unchanged.

## Core coverage

- Server and web strict typecheck; production Vite build.
- 100 backend tests passing (0 failed/skipped).
- Failed login then successful real demo login.
- API-backed dashboard and honest local-ledger/participant disclosures.
- Permission-scoped cases, search, no-results, reset, sorting and protected filter.
- Case workspace tabs (including keyboard), capture modal Escape/focus return.
- Reading preferences: high contrast, dark mode, text scaling, Escape dismissal.
- Mobile navigation, responsive case cards and workspace; no page overflow at
  1440px, 390px and 320px on tested pages.
- No uncaught browser errors.

Results: `browser-results.json`. Screenshots: `screenshots/` (desktop/mobile login,
dashboard, case register and workspace, plus dark/high-contrast/large-text views).
Logs are regenerated locally by the runner and are not committed.

Modern Web Guidance responsive-table and accessibility guidance informed the
finishing checks: native semantics, labeled keyboard-scroll regions, explicit
header scopes, native dialogs, keyboard focus and narrow-screen alternatives.
The core runner does not perform axe or screen-reader audits. The separate evidence
workflow smoke passed nine scoped axe scans on the final combined source; neither
that result nor these interaction checks constitute full accessibility certification.
