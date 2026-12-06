// Writes fictional records only. Run against a freshly seeded, disposable local API.
// See docs/EVIDENCE_WORKFLOWS_UI.md for setup and the scoped screenshot contract.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const AxeBuilder = process.env.AXE_MODULE ? (await import(process.env.AXE_MODULE)).default : null;
assert.equal(process.env.PRAMANA_SMOKE_DISPOSABLE, '1', 'Opt in only on disposable seeded storage. This test writes synthetic records.');
const base = process.env.PRAMANA_SMOKE_URL || 'http://127.0.0.1:4188';
const output = process.env.PRAMANA_SMOKE_OUTPUT || '/tmp/nyayavault-evidence-smoke';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
const errors = [];
const checks = [];
const check = (name) => { checks.push(name); console.log(`PASS ${name}`); };
async function api(path, token, init = {}) {
  const response = await fetch(`${base}/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  assert(response.ok, `${path}: ${response.status} ${await response.clone().text()}`);
  return response.json();
}
async function account(username, purpose = 'INVESTIGATION') {
  const login = await api('/auth/login', null, { method: 'POST', body: JSON.stringify({ username, password: 'pramana' }) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
  // Compatibility keys are deliberately unchanged; this is not a session migration.
  await context.addInitScript(({ token, purpose }) => { localStorage.setItem('pramana.token', token); localStorage.setItem('pramana.purpose', purpose); }, { token: login.token, purpose });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/security/users') errors.push('Unsafe broad directory request'); });
  return { ...login, page };
}
async function responseFor(page, method, path, action) {
  const pending = page.waitForResponse((response) => response.request().method() === method && new URL(response.url()).pathname === `/api${path}`);
  await action(); const response = await pending;
  assert(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`);
  return { body: await response.json(), payload: response.request().postDataJSON() };
}
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
async function audit(page, name) {
  if (!AxeBuilder) return;
  const root = await page.getByRole('dialog').count() ? 'dialog[open]' : '.evidence-workspace';
  const result = await new AxeBuilder({ page }).include(root).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  assert.deepEqual(result.violations.map((violation) => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.map((node) => node.target) })), [], name);
  check(`axe owned-surface audit: ${name}`);
}
async function capture(page, name) {
  const workspace = page.locator('.evidence-workspace');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: horizontal page overflow`);
  const text = await workspace.innerText();
  assert(!/PRAMANA|प्रमाण|NCRB|SIH|hackathon|Ministry of|Government of/i.test(text), `${name}: old affiliation or branding in owned surface`);
  await page.evaluate(() => scrollTo(0, 0));
  // This cropped artifact excludes the shared shell. Prevent its sticky topbar
  // from painting over our heading when Playwright scrolls a tall workspace.
  await workspace.screenshot({ path: `${output}/${name}.png`, style: '.topbar { visibility: hidden !important; }' });
}
try {
  const anonymous = await browser.newPage();
  await anonymous.goto(`${base}/evidence`);
  await anonymous.locator('input[type=password]').waitFor();
  assert.equal(await anonymous.getByLabel('Permitted case').count(), 0);
  await anonymous.close(); check('authenticated route guard');

  const owner = await account('a.pawar');
  const recipient = await account('r.deshmukh');
  const observer = await account('s.kulkarni');
  const cases = (await api('/cases', owner.token)).cases;
  const caseId = cases.find((row) => row.caseNumber === 'FIR/2026/0142')?.id;
  assert(caseId);
  const evidenceUrl = `${base}/evidence?caseId=${caseId}`;
  const page = owner.page;
  let inventoryRequests = 0;
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/exhibits' && request.method() === 'GET') inventoryRequests++; });
  await page.goto(`${base}/evidence?caseId=NOT_A_PERMITTED_CASE`);
  await page.getByLabel('Permitted case').waitFor();
  assert.equal(await page.getByLabel('Permitted case').inputValue(), '');
  assert.equal(inventoryRequests, 0);
  assert.equal(await page.getByLabel('Permitted case').locator('option').count(), cases.length + 1);
  await capture(page, 'evidence-no-case');
  check('case selector validates URL preferences; no global exhibit request or hidden case counts');

  await page.goto(evidenceUrl);
  await page.getByRole('button', { name: 'Register physical evidence', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  assert(await page.getByRole('dialog').evaluate((element) => element.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert(await page.getByRole('button', { name: 'Register physical evidence', exact: true }).evaluate((element) => element === document.activeElement));
  await page.getByRole('button', { name: 'Register physical evidence', exact: true }).click();
  const label = `Synthetic sealed device ${Date.now()}`;
  await page.getByLabel('Item label').fill(label);
  await page.getByLabel('Current location', { exact: true }).fill('Synthetic evidence locker A');
  await page.getByLabel('Description', { exact: true }).fill('Fictional sealed device. Browser smoke only. No real case data.');
  await audit(page, 'registration dialog');
  await page.getByRole('dialog').screenshot({ path: `${output}/registration-dialog.png` });
  const registration = await responseFor(page, 'POST', '/exhibits', () => page.getByRole('button', { name: 'Register item', exact: true }).click());
  const exhibitId = registration.body.exhibit.id;
  assert.equal(registration.body.exhibit.custodianId, owner.user.id);
  assert.deepEqual(registration.payload, { caseId, label, description: 'Fictional sealed device. Browser smoke only. No real case data.', location: 'Synthetic evidence locker A', tagType: 'qr', sealStatus: 'intact' });
  await page.getByRole('heading', { name: 'Initiate handoff', exact: true }).waitFor();
  await page.getByLabel('Find a physical exhibit').fill('NOT_A_MATCH');
  await page.getByRole('heading', { name: 'No matching exhibits', exact: true }).waitFor();
  await page.getByLabel('Find a physical exhibit').fill('');
  check('native registration dialog, focus restoration, exact payload and register filtering');

  async function openExhibit(actor) {
    await actor.page.goto(evidenceUrl);
    await actor.page.getByRole('button', { name: new RegExp(label) }).click();
    await actor.page.getByRole('heading', { name: 'Custody & anchor history', exact: true }).waitFor();
  }
  async function propose() {
    await openExhibit(owner);
    await page.getByLabel('Assigned recipient').selectOption(recipient.user.id);
    await page.getByLabel('Destination location').fill('Synthetic laboratory B');
    await page.getByLabel('Reason for transfer').fill('Synthetic laboratory examination');
    const result = await responseFor(page, 'POST', `/exhibits/${exhibitId}/transfers`, () => page.getByRole('button', { name: 'Initiate transfer', exact: true }).click());
    assert.deepEqual(result.payload, { toUserId: recipient.user.id, location: 'Synthetic laboratory B', reason: 'Synthetic laboratory examination' });
    await page.getByLabel('Response reason').waitFor();
    assert.equal(result.body.exhibit.custodianId, owner.user.id);
    assert.equal(result.body.exhibit.location, 'Synthetic evidence locker A');
    return result.body.pendingTransfer.id;
  }
  let transferId = await propose();
  await page.getByRole('button', { name: 'Pending handoff', exact: true }).click();
  assert.equal(await page.locator('.ew-exhibit-item').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Acknowledge receipt', exact: true }).count(), 0);
  await openExhibit(observer);
  for (const name of ['Acknowledge receipt', 'Reject handoff', 'Cancel handoff', 'Initiate transfer']) assert.equal(await observer.page.getByRole('button', { name, exact: true }).count(), 0);
  await openExhibit(recipient);
  await recipient.page.getByRole('button', { name: 'Acknowledge receipt', exact: true }).waitFor();
  assert.equal(await recipient.page.getByRole('button', { name: 'Cancel handoff', exact: true }).count(), 0);
  await audit(recipient.page, 'recipient pending handoff');
  await capture(recipient.page, 'pending-handoff');
  await page.getByLabel('Response reason').fill('Synthetic cancellation');
  const cancel = await responseFor(page, 'POST', `/exhibits/${exhibitId}/transfers/${transferId}/cancel`, () => page.getByRole('button', { name: 'Cancel handoff', exact: true }).click());
  assert.deepEqual(cancel.payload, { reason: 'Synthetic cancellation' }); assert.equal(cancel.body.pendingTransfer, null);
  check('pending filter; sender/recipient/third-party controls; cancellation keeps custody and location');

  transferId = await propose();
  await openExhibit(recipient); await recipient.page.getByLabel('Response reason').fill('Synthetic seal inspection refused');
  const rejected = await responseFor(recipient.page, 'POST', `/exhibits/${exhibitId}/transfers/${transferId}/reject`, () => recipient.page.getByRole('button', { name: 'Reject handoff', exact: true }).click());
  assert.equal(rejected.body.exhibit.custodianId, owner.user.id); assert.equal(rejected.body.pendingTransfer, null);
  transferId = await propose();
  await openExhibit(recipient); await recipient.page.getByLabel('Response reason').fill('Synthetic sealed item received');
  const acknowledged = await responseFor(recipient.page, 'POST', `/exhibits/${exhibitId}/transfers/${transferId}/acknowledge`, () => recipient.page.getByRole('button', { name: 'Acknowledge receipt', exact: true }).click());
  assert.deepEqual(acknowledged.payload, { reason: 'Synthetic sealed item received' });
  assert.equal(acknowledged.body.exhibit.custodianId, recipient.user.id); assert.equal(acknowledged.body.exhibit.location, 'Synthetic laboratory B');
  assert(acknowledged.body.events.every((event) => event.anchorStatus === 'anchored'));
  await openExhibit(owner); assert.equal(await page.getByRole('button', { name: 'Initiate transfer', exact: true }).count(), 0);
  check('exact reject/acknowledge routes; only recipient acknowledgement changes custody/location');

  await openExhibit(recipient);
  await recipient.page.route(`**/api/exhibits/${exhibitId}/transfers?*`, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"access_denied","message":"Synthetic policy denial"}' }));
  await recipient.page.getByLabel('Assigned recipient').selectOption(owner.user.id);
  await recipient.page.getByLabel('Destination location').fill('Not applied'); await recipient.page.getByLabel('Reason for transfer').fill('Not applied');
  await recipient.page.getByRole('button', { name: 'Initiate transfer', exact: true }).click();
  await recipient.page.getByRole('alert').getByText('Synthetic policy denial').waitFor(); await recipient.page.unrouteAll();
  assert.equal((await api(`/exhibits/${exhibitId}`, recipient.token)).pendingTransfer, null);
  const beforeRetry = await api(`/exhibits/${exhibitId}`, recipient.token); const retryEvent = beforeRetry.events.at(-1);
  await recipient.page.route(`**/api/exhibits/${exhibitId}?*`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...beforeRetry, events: beforeRetry.events.map((event) => event.id === retryEvent.id ? { ...event, anchorStatus: 'failed', anchorId: null } : event) }) }), { times: 1 });
  await openExhibit(recipient);
  const anchor = await responseFor(recipient.page, 'POST', `/exhibits/${exhibitId}/events/${retryEvent.id}/anchor`, () => recipient.page.getByRole('button', { name: 'Retry anchor', exact: true }).click());
  assert.equal(anchor.body.event.eventHash, retryEvent.eventHash); assert.equal(anchor.body.event.anchorStatus, 'anchored');
  assert.equal((await api(`/exhibits/${exhibitId}`, recipient.token)).events.length, beforeRetry.events.length);
  check('visible policy denial; injected failed-anchor state retries without duplicating handoff');

  const documentTitle = `Synthetic case correspondence ${Date.now()}`;
  const documentBytes = JSON.stringify({ fictional: true, text: 'Fictional contact: test@example.invalid. Phone: 9876543210. No real case data.' });
  const upload = new FormData();
  for (const [key, value] of Object.entries({ caseId, title: documentTitle, docType: 'correspondence', docClass: 'investigation', purpose: 'INVESTIGATION', sidecarText: documentBytes })) upload.append(key, value);
  upload.append('file', new Blob([documentBytes], { type: 'application/json' }), 'synthetic.json');
  const uploaded = await fetch(`${base}/api/documents`, { method: 'POST', headers: { Authorization: `Bearer ${owner.token}` }, body: upload });
  assert(uploaded.ok, await uploaded.text());
  await page.goto(`${base}/documents?caseId=${caseId}`); await page.getByLabel('Find a document').waitFor();
  const rows = page.locator('.ew-document-table tbody tr'); assert(await rows.count() > 0);
  await page.getByLabel('Find a document').fill('NOT_A_DOCUMENT'); await page.getByRole('heading', { name: 'No permitted documents match.', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByLabel('Find a document').fill(documentTitle); await page.getByLabel('Document type', { exact: true }).selectOption('correspondence');
  assert.equal(await rows.count(), 1); await rows.getByRole('link').click();
  const documentId = new URL(page.url()).pathname.split('/').pop();
  await page.getByRole('tab', { name: 'Content', exact: true }).waitFor();
  await capture(page, 'document-viewer'); await audit(page, 'document viewer');
  await page.getByRole('tab', { name: 'Content', exact: true }).focus(); await page.keyboard.press('End');
  assert.equal(await page.getByRole('tab', { name: 'Sharing', exact: true }).getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home'); assert.equal(await page.getByRole('tab', { name: 'Content', exact: true }).getAttribute('aria-selected'), 'true');
  check('authorized library, metadata search/type filters, viewer and keyboard tab navigation');

  const verified = await responseFor(page, 'GET', `/documents/${documentId}/verify`, () => page.getByRole('button', { name: 'Verify integrity', exact: true }).click());
  assert.equal(verified.body.status, 'verified'); await page.getByText('Verified · the record is unchanged', { exact: true }).waitFor();
  await page.getByText('Demonstration controls', { exact: false }).click();
  const tamperedVerification = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === `/api/documents/${documentId}/verify`);
  await responseFor(page, 'POST', `/demo/tamper/${documentId}`, () => page.getByRole('button', { name: 'Flip one bit', exact: true }).click());
  const tampered = await (await tamperedVerification).json();
  assert.equal(tampered.status, 'compromised');
  assert.equal(tampered.actualHash, null, 'Failed authenticated decryption cannot yield a plaintext fingerprint.');
  await page.getByText('Altered · fingerprint mismatch', { exact: true }).waitFor();
  await page.locator('.ew-digest-comparison').getByText('Not recorded', { exact: true }).waitFor();
  assert.equal(await page.locator('.ew-fingerprint mark').count(), 0);
  await responseFor(page, 'POST', `/demo/restore/${documentId}`, () => page.getByRole('button', { name: 'Restore original', exact: true }).click());
  await page.getByText('Verified · the record is unchanged', { exact: true }).waitFor();
  // Exercise character-level diff rendering separately; this is injected UI data,
  // not a claim that ciphertext tampering produces a recomputable plaintext hash.
  const mismatchedHash = `${verified.body.actualHash[0] === '0' ? '1' : '0'}${verified.body.actualHash.slice(1)}`;
  await page.route(`**/api/documents/${documentId}/verify`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...verified.body, status: 'compromised', actualHash: mismatchedHash, detail: 'Synthetic fingerprint mismatch for UI rendering only.' }) }));
  await responseFor(page, 'GET', `/documents/${documentId}/verify`, () => page.getByRole('button', { name: 'Run verification', exact: true }).click());
  await page.locator('.ew-digest-comparison mark').waitFor();
  assert.equal(await page.locator('.ew-digest-comparison mark').count(), 1);
  await page.unroute(`**/api/documents/${documentId}/verify`);
  await responseFor(page, 'GET', `/documents/${documentId}/verify`, () => page.getByRole('button', { name: 'Run verification', exact: true }).click());
  await page.getByText('Verified · the record is unchanged', { exact: true }).waitFor();
  await tab(page, 'Custody (1)'); await page.getByRole('heading', { name: 'Document custody', exact: true }).waitFor();
  await tab(page, 'Versions (1)'); await page.getByRole('heading', { name: 'Version history', exact: true }).waitFor();
  await tab(page, 'Evidence certificate');
  await responseFor(page, 'POST', `/documents/${documentId}/certificate`, () => page.getByRole('button', { name: 'Generate evidence certificate', exact: true }).click());
  await page.getByRole('button', { name: 'Open certificate PDF', exact: true }).waitFor();
  check('verification, demo tamper/restore, hash diff, custody, versions and certificate generation preserved');

  await tab(page, 'Redaction'); await page.getByRole('heading', { name: 'Review redactions', exact: true }).waitFor();
  const proposals = page.getByRole('region', { name: 'Redaction proposals', exact: true });
  await proposals.waitFor(); assert(await proposals.getByRole('checkbox').count() > 0);
  const redaction = await responseFor(page, 'POST', `/documents/${documentId}/redaction/apply`, () => page.getByRole('button', { name: /^Apply \d+ approved redaction/ }).click());
  assert.notEqual(redaction.body.documentId, documentId);
  check('human-approved redaction creates a separate rendition, not a modified original');

  await tab(page, 'Sharing'); await page.getByLabel('Recipient account ID').waitFor();
  await page.getByText('Downloads expose the original bytes', { exact: true }).waitFor();
  const grantee = await account('n.banerjee', 'DISCLOSURE');
  await page.getByLabel('Recipient account ID').fill('NOT_AN_ACTIVE_ACCOUNT');
  const invalidGrant = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/documents/${documentId}/shares`);
  await page.getByRole('button', { name: 'Create grant', exact: true }).click(); assert.equal((await invalidGrant).status(), 400);
  await page.getByRole('alert').getByText('grantee must be another active user').waitFor();
  await page.getByLabel('Recipient account ID').fill(grantee.user.id); await page.getByLabel('Expires after (days)').fill('7');
  const grant = await responseFor(page, 'POST', `/documents/${documentId}/shares`, () => page.getByRole('button', { name: 'Create grant', exact: true }).click());
  assert.deepEqual(grant.payload, { granteeId: grantee.user.id, purpose: 'DISCLOSURE', scope: ['read'], days: 7 });
  await page.getByRole('heading', { name: 'Active grants (1)', exact: true }).waitFor();
  await grantee.page.goto(`${base}/documents/${documentId}`); await tab(grantee.page, 'Sharing');
  await grantee.page.getByText('This account cannot manage grants.', { exact: false }).waitFor();
  assert.equal(await grantee.page.getByRole('button', { name: 'Create grant', exact: true }).count(), 0);
  assert.equal(await grantee.page.getByRole('button', { name: 'Revoke grant', exact: true }).count(), 0);
  await tab(grantee.page, 'Content');
  const refusedDownload = grantee.page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/${documentId}/content`));
  let downloads = 0; grantee.page.on('download', () => downloads++);
  await grantee.page.getByRole('button', { name: 'Download original', exact: true }).click(); assert.equal((await refusedDownload).status(), 403);
  await grantee.page.getByText('Download refused or unavailable', { exact: true }).waitFor(); assert.equal(downloads, 0);
  check('explicit IDs, invalid active-account refusal, read-only access and canManage boundaries');

  await page.getByRole('button', { name: 'Revoke grant', exact: true }).click();
  const revoke = await responseFor(page, 'DELETE', `/documents/${documentId}/shares/${grant.body.shareId}`, () => page.getByRole('button', { name: 'Confirm revoke', exact: true }).click());
  assert(revoke.body.revokedAt); await page.getByRole('heading', { name: 'Grant history (1)', exact: true }).waitFor();
  await grantee.page.reload(); await grantee.page.getByRole('heading', { name: 'Access denied by policy', exact: true }).waitFor();
  await page.getByLabel('Recipient account ID').fill(grantee.user.id);
  await page.getByLabel('Comment scope (no posting UI)').check(); await page.getByLabel('Download original bytes', { exact: true }).check();
  await page.getByLabel('Expires after (days)').fill('2');
  const fullGrant = await responseFor(page, 'POST', `/documents/${documentId}/shares`, () => page.getByRole('button', { name: 'Create grant', exact: true }).click());
  assert.deepEqual(fullGrant.payload.scope, ['read', 'comment', 'download']);
  await grantee.page.reload(); const download = grantee.page.waitForEvent('download');
  await grantee.page.getByRole('button', { name: 'Download original', exact: true }).click();
  assert.equal(await readFile(await (await download).path(), 'utf8'), documentBytes);
  check('exact grant/revoke payloads, retained history and byte-exact JSON download after scope grant');

  await page.route(`**/api/documents/${documentId}?*`, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"access_denied"}' }));
  await page.goto(`${base}/documents?caseId=${caseId}`); await page.getByLabel('Find a document').waitFor();
  assert.equal(await page.locator(`a[href="/documents/${documentId}"]`).count(), 0); await page.unrouteAll();
  await page.route('**/api/exhibits?*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"synthetic_unavailable"}' }));
  await page.goto(evidenceUrl); await page.getByText('synthetic_unavailable', { exact: false }).waitFor(); await page.unrouteAll();
  await page.getByRole('button', { name: 'Try again', exact: true }).click(); await page.getByRole('button', { name: new RegExp(label) }).waitFor();
  check('library omits individually denied metadata; exhibit errors remain retryable');

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1050 });
    await page.goto(evidenceUrl); await page.getByRole('button', { name: new RegExp(label) }).click();
    await page.getByRole('heading', { name: 'Custody & anchor history', exact: true }).waitFor();
    if (width !== 390) await audit(page, `exhibits ${width}`); await capture(page, `evidence-${width}`);
    await page.goto(`${base}/documents?caseId=${caseId}`); await page.getByLabel('Find a document').waitFor();
    if (width !== 390) await audit(page, `library ${width}`); await capture(page, `documents-${width}`);
    await page.goto(`${base}/documents/${documentId}`); await page.getByRole('tab', { name: 'Content', exact: true }).waitFor();
    await capture(page, `viewer-${width}`); await tab(page, 'Sharing'); await page.getByLabel('Recipient account ID').waitFor();
    if (width !== 390) await audit(page, `sharing ${width}`); await capture(page, `sharing-${width}`);
  }
  assert.deepEqual(errors, []);
  check('owned surfaces at 1440/390/320px: no old branding, page overflow, browser errors or broad user-directory requests');
  console.log(JSON.stringify({ checks, pageErrors: errors, output, screenshotScope: 'Owned .evidence-workspace surfaces; shared shell is maintained separately.' }, null, 2));
} finally { await browser.close(); }
