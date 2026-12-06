import { before, after, beforeEach, describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { config } from '../config.ts';
import { all, get, run, closeDb, now } from '../db/index.ts';
import { issueToken, loadUser } from '../auth.ts';
import { generateKeypair } from '../core/signing.ts';
import { sealDocument } from '../services/documents.ts';
import { hasScopedShare } from '../services/scopedShares.ts';
import { clearPolicyCache, DEFAULT_POLICY, installPolicy } from '../policy/engine.ts';
import { ledger } from '../ledger/index.ts';
import documentRoutes from './documents.ts';
import caseRoutes from './cases.ts';

const dir = mkdtempSync(join(tmpdir(), 'pramana-sharing-'));
config.dbPath = join(dir, 'test.db');
config.storageDir = join(dir, 'storage');
config.ledgerDriver = 'local';
const app = Fastify();
let documentId: string;
let otherDocumentId: string;
let versionId: string;
const path = () => `/api/documents/${documentId}`;
const resource = () => ({ type: 'document' as const, id: documentId, caseId: 'CASE_1', sensitivity: 2 });

function token(userId: string) { return { authorization: `Bearer ${issueToken(loadUser(userId)!)}` }; }
function insertShare(overrides: Record<string, unknown> = {}) {
  const values = {
    id: `SHA_${Math.random()}`, case_id: 'CASE_1', document_ids: JSON.stringify([documentId]),
    grantee_id: 'PP', purpose: 'PROSECUTION', granted_by: 'IO', scope: '["read"]',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(), revoked_at: null, created_at: now(), ...overrides,
  };
  run(`INSERT INTO shares (${Object.keys(values).join(',')}) VALUES (${Object.keys(values).map(() => '?').join(',')})`, ...Object.values(values));
  return values.id;
}
async function grant(body: Record<string, unknown> = {}, user = 'IO') {
  return app.inject({ method: 'POST', url: `${path()}/shares`, headers: token(user), payload: { granteeId: 'PP', purpose: 'PROSECUTION', ...body } });
}
async function read(user = 'PP', suffix = '') {
  return app.inject({ method: 'GET', url: `${path()}${suffix}?purpose=PROSECUTION`, headers: token(user) });
}

before(async () => {
  const keys = generateKeypair();
  for (const [id, role, active] of [['IO', 'io', 1], ['IO2', 'io', 1], ['PP', 'prosecutor', 1], ['COURT', 'court', 1], ['OUT', 'io', 1], ['INACTIVE', 'prosecutor', 0]] as const) {
    run(`INSERT INTO users (id, username, password_hash, password_salt, full_name, designation, rank_level, unit, district, station,
      clearance_level, role, public_key, private_key, key_fingerprint, active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, id, 'unused', 'unused', `Fictional ${id}`, role, 3, 'test', 'District', null, 3, role, keys.publicKey, keys.privateKey, 'test', active, now());
  }
  run(`INSERT INTO cases (id, case_number, title, station, district, sections, offence_category, created_by, registered_at, created_at)
    VALUES ('CASE_1','TEST_1','Fictional case','Station','District','[]','general','IO',?,?)`, now(), now());
  for (const user of ['IO', 'IO2']) run(`INSERT INTO case_assignments VALUES ('CASE_1',?,'io','IO',?)`, user, now());
  const seal = (title: string, extra = {}) => sealDocument({
    caseId: 'CASE_1', title, docClass: 'investigation', docType: 'case_diary', sensitivity: 2,
    mimeType: 'text/plain', content: Buffer.from(title), createdBy: 'IO', signerPrivateKey: keys.privateKey, ...extra,
  });
  documentId = (await seal('Fictional shared content')).documentId;
  otherDocumentId = (await seal('Fictional unshared content')).documentId;
  versionId = (await seal('Fictional next version', { previousVersionId: documentId })).documentId;
  await app.register(documentRoutes, { prefix: '/api/documents' });
  await app.register(caseRoutes, { prefix: '/api/cases' });
  await app.ready();
});

beforeEach(() => {
  run('DELETE FROM shares');
  run('DELETE FROM policies');
  clearPolicyCache();
});
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }); });

describe('document sharing routes and guard', () => {
  test('read-only grant reads derived view but never original bytes or sibling versions/case', async () => {
    const result = await grant();
    assert.equal(result.statusCode, 201, result.body);
    assert.deepEqual(result.json().scope, ['read']);
    const view = await read();
    assert.equal(view.statusCode, 200, view.body);
    assert.equal(view.json().derivedText.text, 'Fictional shared content');
    assert.equal(view.json().watermarkApplied, false);
    assert.deepEqual(view.json().versions.map((v: { id: string }) => v.id), [documentId]);
    assert.equal((await read('PP', '/content')).statusCode, 403);
    assert.equal((await app.inject({ url: `/api/documents/${versionId}?purpose=PROSECUTION`, headers: token('PP') })).statusCode, 403);
    assert.equal((await app.inject({ url: '/api/cases/CASE_1?purpose=PROSECUTION', headers: token('PP') })).statusCode, 403);
    assert.ok(get(`SELECT id FROM audit_events WHERE actor_id = 'PP' AND action = 'document.download' AND outcome = 'deny'`));
  });

  test('explicit comment scope, ISO offset expiry and singular aliases are supported', async () => {
    const result = await app.inject({ method: 'POST', url: `${path()}/share`, headers: token('IO'), payload: {
      granteeId: 'PP', purpose: 'PROSECUTION', scope: ['read', 'comment'],
      expiresAt: new Date(Date.now() + 86_400_000).toISOString().replace('Z', '+00:00'),
    } });
    assert.equal(result.statusCode, 201, result.body);
    assert.deepEqual(result.json().scope, ['read', 'comment']);
    assert.equal(hasScopedShare('PP', resource(), 'document.comment', 'PROSECUTION'), true);
    const listed = await app.inject({ url: `${path()}/share?purpose=PROSECUTION`, headers: token('PP') });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().shares.length, 1);
    const revoked = await app.inject({ method: 'DELETE', url: `${path()}/share/${result.json().shareId}`, headers: token('IO') });
    assert.equal(revoked.statusCode, 200);
  });

  test('download explicitly permits real decrypted original content', async () => {
    assert.equal((await grant({ scope: ['read', 'download'] })).statusCode, 201);
    const result = await read('PP', '/content');
    assert.equal(result.statusCode, 200, result.body);
    assert.equal(result.body, 'Fictional shared content');
    assert.equal(result.headers['x-pramana-watermark-applied'], 'false');
    assert.equal(result.headers['x-pramana-watermark'], undefined);
  });

  test('expired ISO today, revoked and malformed grants deny; later valid grants still work', async () => {
    insertShare({ document_ids: JSON.stringify([otherDocumentId]), scope: '["read","download"]' });
    insertShare({ expires_at: new Date(Date.now() - 1000).toISOString(), scope: '["read","download"]' });
    insertShare({ revoked_at: now(), scope: '["read","download"]' });
    insertShare({ document_ids: '{', scope: '["read","download"]' });
    insertShare({ scope: '{' });
    insertShare({ scope: '["read",1]' });
    assert.equal((await read()).statusCode, 403);
    insertShare();
    assert.equal((await read()).statusCode, 200);
    assert.equal((await read('PP', '/content')).statusCode, 403, 'unrelated download grant cannot combine with matching read grant');
    insertShare({ scope: '["read","download"]' });
    assert.equal((await read('PP', '/content')).statusCode, 200);
    assert.equal(hasScopedShare('PP', resource(), 'document.comment', 'PROSECUTION'), false);
    insertShare({ scope: '["read","comment"]' });
    assert.equal(hasScopedShare('PP', resource(), 'document.comment', 'PROSECUTION'), true);
  });

  test('purpose and grantee identities are enforced, not just possession of IDs', async () => {
    await grant();
    assert.equal((await read('COURT')).statusCode, 403);
    assert.equal((await app.inject({ url: `${path()}?purpose=DISCLOSURE`, headers: token('PP') })).statusCode, 403);
    assert.equal((await app.inject({ url: `${path()}/shares?purpose=PROSECUTION` })).statusCode, 401);
    assert.equal((await grant({}, 'PP')).statusCode, 403, 'read-only recipient cannot reshare');
    assert.equal((await grant({}, 'OUT')).statusCode, 403, 'unassigned user cannot manage');
  });

  test('managers list all; grantees list only their own and cannot revoke', async () => {
    const share = (await grant()).json();
    await grant({ granteeId: 'COURT' });
    const own = await app.inject({ url: `${path()}/shares?purpose=PROSECUTION`, headers: token('PP') });
    assert.equal(own.statusCode, 200, own.body);
    assert.equal(own.json().canManage, false);
    assert.equal(own.json().shares.length, 1);
    assert.equal(own.json().shares[0].granteeId, 'PP');
    const allShares = await app.inject({ url: `${path()}/shares`, headers: token('IO2') });
    assert.equal(allShares.statusCode, 200);
    assert.equal(allShares.json().shares.length, 2);
    assert.equal((await app.inject({ method: 'DELETE', url: `${path()}/shares/${share.shareId}`, headers: token('PP') })).statusCode, 403);
    assert.equal(get<{ revoked_at: string | null }>('SELECT revoked_at FROM shares WHERE id = ?', share.shareId)!.revoked_at, null);
  });

  test('revoke is retained and idempotent; another assigned manager can revoke', async () => {
    const share = (await grant({ scope: ['read', 'download'] })).json();
    const revoke = () => app.inject({ method: 'DELETE', url: `${path()}/shares/${share.shareId}`, headers: token('IO2') });
    const first = await revoke();
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().active, false);
    assert.equal(first.json().anchorStatus, 'anchored');
    const second = await revoke();
    assert.equal(second.json().revokedAt, first.json().revokedAt);
    assert.equal((await read()).statusCode, 403);
    assert.equal((await read('PP', '/content')).statusCode, 403);
    assert.ok(get('SELECT id FROM shares WHERE id = ?', share.shareId));
    const history = await app.inject({ url: `${path()}/shares`, headers: token('IO') });
    assert.equal(history.json().shares[0].revokedAt, first.json().revokedAt);
  });

  test('revoking one of multiple grants removes only its capabilities', async () => {
    const readOnly = (await grant()).json();
    const downloadable = (await grant({ scope: ['read', 'download'] })).json();
    assert.equal((await read('PP', '/content')).statusCode, 200);
    await app.inject({ method: 'DELETE', url: `${path()}/shares/${downloadable.shareId}`, headers: token('IO') });
    assert.equal((await read()).statusCode, 200);
    assert.equal((await read('PP', '/content')).statusCode, 403);
    await app.inject({ method: 'DELETE', url: `${path()}/shares/${readOnly.shareId}`, headers: token('IO') });
    assert.equal((await read()).statusCode, 403);
  });

  test('revoke cannot be used through another document or to revoke a whole case', async () => {
    const shareId = insertShare({ document_ids: JSON.stringify([otherDocumentId]) });
    assert.equal((await app.inject({ method: 'DELETE', url: `${path()}/shares/${shareId}`, headers: token('IO') })).statusCode, 404);
    const wholeCaseId = insertShare({ document_ids: '[]' });
    assert.equal((await app.inject({ method: 'DELETE', url: `${path()}/shares/${wholeCaseId}`, headers: token('IO') })).statusCode, 409);
    assert.equal(get<{ revoked_at: string | null }>('SELECT revoked_at FROM shares WHERE id = ?', wholeCaseId)!.revoked_at, null);
  });

  test('validates untrusted scope, expiry and active recipients without inserting', async () => {
    for (const body of [
      { scope: [] }, { scope: ['download'] }, { scope: ['read', 'admin'] }, { scope: 'read' },
      { days: 0 }, { days: -1 }, { days: 366 }, { days: '1' }, { purpose: 'free narrative' },
      { expiresAt: 'garbage' }, { expiresAt: '2020-01-01T00:00:00Z' },
      { expiresAt: '2099-01-01T00:00:00Z' }, { expiresAt: '2026-12-01T00:00:00' },
      { expiresAt: new Date(Date.now() + 86400).toISOString(), days: 1 },
      { granteeId: 'missing' }, { granteeId: 'INACTIVE' }, { granteeId: 'IO' },
    ]) assert.equal((await grant(body)).statusCode, 400, JSON.stringify(body));
    assert.equal(all('SELECT id FROM shares').length, 0);
    assert.ok(get(`SELECT id FROM audit_events WHERE action = 'document.share' AND outcome = 'deny'`));
  });

  test('scope enforcement works with a stored legacy broad-share policy', async () => {
    const policy = structuredClone(DEFAULT_POLICY);
    policy.rules.find((r) => r.id === 'permit-prosecutor-scoped-share')!.actions = ['case.read', 'document.read', 'document.download', 'document.certify'];
    await installPolicy(policy, 'IO');
    await grant();
    assert.equal((await read()).statusCode, 200);
    assert.equal((await read('PP', '/content')).statusCode, 403);
    assert.equal(hasScopedShare('PP', resource(), 'document.certify', 'PROSECUTION'), false);
  });

  test('read-only policy obligation refuses original bytes even for assigned officers', async () => {
    const policy = structuredClone(DEFAULT_POLICY);
    policy.rules.find((r) => r.id === 'permit-assigned-officer')!.obligations = ['read-only'];
    await installPolicy(policy, 'IO');
    const response = await read('IO', '/content');
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().ruleId, 'deny-read-only-download');
    assert.equal((await grant({ scope: ['read', 'download'] })).statusCode, 403, 'read-only manager cannot delegate download');
    assert.equal(all('SELECT id FROM shares').length, 0);
    assert.ok(get(`SELECT id FROM audit_events WHERE action = 'document.download' AND outcome = 'deny' AND actor_id = 'IO'`));
  });

  test('grant/revoke audit commitments anchor without identities, purpose or scope in payload', async () => {
    const result = (await grant()).json();
    assert.equal(result.anchorStatus, 'anchored');
    const event = get<{ leaf_hash: string; detail: string }>('SELECT * FROM audit_events WHERE id = ?', result.auditEventId)!;
    assert.equal(JSON.parse(event.detail).shareId, result.shareId);
    const proof = get<{ payload: string; subject_id: string }>('SELECT * FROM anchors WHERE id = ?', result.anchorId)!;
    assert.equal(proof.subject_id, result.auditEventId);
    assert.deepEqual(JSON.parse(proof.payload), { eventHash: event.leaf_hash, operation: 'SHARE_GRANT' });
    assert.equal(proof.payload.includes('PROSECUTION'), false);
    assert.equal(proof.payload.includes('PP'), false);
  });

  test('ledger outage leaves grant/revoke and audit durable, reporting a pending proof', async () => {
    const submit = mock.method(ledger(), 'submit', async () => { throw new Error('offline'); });
    try {
      const result = await grant();
      assert.equal(result.statusCode, 201);
      assert.equal(result.json().anchorStatus, 'pending');
      const shareId = result.json().shareId;
      const revoke = await app.inject({ method: 'DELETE', url: `${path()}/shares/${shareId}`, headers: token('IO') });
      assert.equal(revoke.statusCode, 200);
      assert.equal(revoke.json().anchorStatus, 'pending');
      assert.ok(revoke.json().revokedAt);
      assert.ok(get('SELECT id FROM audit_events WHERE id = ?', revoke.json().auditEventId));
      assert.equal((await read()).statusCode, 403);
    } finally { submit.mock.restore(); }
  });
});
