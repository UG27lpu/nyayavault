import { after, afterEach, beforeEach, describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { db, closeDb, all, get, run, now } from '../db/index.ts';
import { issueToken, loadUser } from '../auth.ts';
import { generateKeypair, verifySignature } from '../core/signing.ts';
import { hashObject } from '../core/hash.ts';
import { clearPolicyCache, DEFAULT_POLICY } from '../policy/engine.ts';
import { ledger } from '../ledger/index.ts';
import exhibitRoutes from './exhibits.ts';

const directory = mkdtempSync(join(tmpdir(), 'pramana-exhibits-'));
const originalPath = config.dbPath;
let app: FastifyInstance;
let databaseNumber = 0;
let tokens: Record<string, string>;

function user(id: string, role = 'io', assignment: string | null = 'io', clearance = 3) {
  const key = generateKeypair();
  run(`INSERT INTO users (id, username, password_hash, password_salt, full_name, designation,
    rank_level, unit, district, station, clearance_level, role, public_key, private_key, key_fingerprint, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  id, id, 'unused', 'unused', `Fictional ${id}`, 'Test officer', 6, 'Test unit', 'Test district',
  'Test station', clearance, role, key.publicKey, key.privateKey, id, now());
  if (assignment) run('INSERT INTO case_assignments VALUES (?,?,?,?,?)', 'CASE_1', id, assignment, 'owner', now());
  tokens[id] = issueToken(loadUser(id)!);
}
function caseRow(id: string, sensitivity = 3) {
  run(`INSERT INTO cases (id, case_number, title, station, district, sections, offence_category,
    sensitivity, sensitive_mode, registered_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  id, id, 'Fictional case', 'Test station', 'Test district', '[]', 'general', sensitivity,
  sensitivity >= 3 ? 1 : 0, now(), 'owner', now());
}
type Method = 'GET' | 'POST' | 'PATCH';
async function request(method: Method, url: string, actor: string | null = 'owner', payload?: unknown) {
  return app.inject({ method, url: `/api/exhibits${url}`, headers: actor ? { authorization: `Bearer ${tokens[actor]}` } : {},
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}
const registration = {
  caseId: 'CASE_1', label: 'Item 1', description: 'Fictional private identifying description',
  tagId: 'private-property-tag', location: 'Private malkhana shelf', sealStatus: 'intact',
};
async function register(overrides: Record<string, unknown> = {}) {
  const result = await request('POST', '/', 'owner', { ...registration, ...overrides });
  assert.equal(result.statusCode, 201, result.body);
  return result.json();
}
async function propose(exhibitId: string, recipient = 'receiver') {
  const result = await request('POST', `/${exhibitId}/transfers`, 'owner',
    { toUserId: recipient, location: 'Private FSL locker', reason: 'Fictional forensic examination' });
  assert.equal(result.statusCode, 201, result.body);
  return result.json();
}

beforeEach(async () => {
  config.dbPath = join(directory, `${++databaseNumber}.db`);
  clearPolicyCache();
  tokens = {};
  // Defer assignment until its referenced case exists.
  user('owner', 'io', null);
  caseRow('CASE_1');
  caseRow('CASE_2', 2);
  run('INSERT INTO case_assignments VALUES (?,?,?,?,?)', 'CASE_1', 'owner', 'io', 'owner', now());
  user('receiver', 'fsl', 'fsl');
  user('third');
  user('observer', 'io', 'observer');
  user('low', 'io', 'io', 1);
  user('supervisor', 'supervisor', null);
  user('outsider', 'io', null);
  run('INSERT INTO case_assignments VALUES (?,?,?,?,?)', 'CASE_2', 'outsider', 'io', 'owner', now());
  user('inactive', 'fsl', 'fsl');
  run('UPDATE users SET active = 0 WHERE id = ?', 'inactive');
  app = Fastify();
  await app.register(exhibitRoutes, { prefix: '/api/exhibits' });
  await app.ready();
});
afterEach(async () => {
  mock.restoreAll();
  await app.close();
  closeDb();
  clearPolicyCache();
});
after(() => {
  config.dbPath = originalPath;
  rmSync(directory, { recursive: true, force: true });
});

describe('physical exhibit routes and service', () => {
  test('every endpoint requires an active session and audits authentication denials', async () => {
    const endpoints: [Method, string][] = [
      ['GET', '/?caseId=CASE_1'], ['POST', '/'], ['GET', '/missing'], ['PATCH', '/missing'],
      ['POST', '/missing/transfers'], ['POST', '/missing/transfers/x/acknowledge'],
      ['POST', '/missing/transfers/x/reject'], ['POST', '/missing/transfers/x/cancel'],
      ['POST', '/missing/events/x/anchor'],
    ];
    for (const [method, path] of endpoints) assert.equal((await request(method, path, null)).statusCode, 401);
    assert.equal((await request('GET', '/?caseId=CASE_1', 'inactive')).statusCode, 401);
    assert.equal(all("SELECT id FROM audit_events WHERE action = 'exhibit.authenticate' AND outcome = 'deny'").length, 10);
  });

  test('authenticates before parsing and audits malformed JSON without exposing payloads', async () => {
    const payload = '{"description":"Fictional private malformed payload"';
    const unauthenticated = await app.inject({ method: 'POST', url: '/api/exhibits',
      headers: { 'content-type': 'application/json' }, payload });
    assert.equal(unauthenticated.statusCode, 401);
    const malformed = await app.inject({ method: 'POST', url: '/api/exhibits',
      headers: { authorization: `Bearer ${tokens.owner}`, 'content-type': 'application/json' }, payload });
    assert.equal(malformed.statusCode, 400);
    const event = get<{ detail: string }>("SELECT detail FROM audit_events WHERE action = 'exhibit.request' AND outcome = 'error'");
    assert.ok(event);
    assert.ok(!event.detail.includes('Fictional private malformed payload'));
  });

  test('registers a first-class physical item without fabricating a document', async () => {
    const result = await register();
    assert.equal(result.exhibit.custodianId, 'owner');
    assert.equal(result.exhibit.tagType, 'qr');
    assert.equal(result.event.action, 'registered');
    assert.equal(result.event.credentialType, 'SIMULATED-DSC');
    assert.equal(result.event.anchorStatus, 'anchored');
    assert.equal(all('SELECT * FROM documents').length, 0);
    const listed = await request('GET', '/?caseId=CASE_1');
    assert.equal(listed.json().exhibits[0].id, result.exhibit.id);
    assert.equal((await request('GET', '/')).statusCode, 400, 'global inventory is not exposed');
    const generated = await register({ tagId: undefined, label: 'Item 2' });
    assert.notEqual(generated.exhibit.tagId, result.exhibit.tagId);
  });

  test('strict validation rejects forged custodians, invalid enums, blank values and duplicate tags', async () => {
    for (const invalid of [
      { custodianId: 'receiver' }, { fromUserId: 'receiver' }, { sealStatus: 'perfect' },
      { tagType: 'anything' }, { location: '  ' }, { description: 42 }, { caseId: '' },
    ]) assert.equal((await request('POST', '/', 'owner', { ...registration, ...invalid })).statusCode, 400);
    await register();
    assert.equal((await request('POST', '/', 'owner', registration)).statusCode, 409);
    assert.equal(all('SELECT * FROM exhibits').length, 1);
    assert.equal((await request('GET', '/?caseId=CASE_1&purpose=UNKNOWN')).statusCode, 400);
    assert.ok(all("SELECT id FROM audit_events WHERE action = 'exhibit.register' AND outcome = 'deny'").length >= 8);
  });

  test('requires case assignment, clearance and operational case role, not just rank or a share', async () => {
    const { exhibit } = await register();
    for (const actor of ['outsider', 'supervisor', 'low']) {
      assert.equal((await request('GET', `/${exhibit.id}`, actor)).statusCode, 403);
      assert.equal((await request('POST', '/', actor, { ...registration, tagId: actor })).statusCode, 403);
    }
    assert.equal((await request('GET', `/${exhibit.id}`, 'observer')).statusCode, 200);
    assert.equal((await request('POST', '/', 'observer', { ...registration, tagId: 'observer' })).statusCode, 403);
    run('INSERT INTO shares (id, case_id, document_ids, grantee_id, purpose, granted_by, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      'SHARE_1', 'CASE_1', '[]', 'outsider', 'FORENSIC_EXAM', 'owner', '2099-01-01T00:00:00.000Z', now());
    assert.equal((await request('GET', `/${exhibit.id}`, 'outsider')).statusCode, 403);
    // An ordinary case would be visible to this high-ranking local supervisor
    // under the installed baseline. Physical inventory still needs assignment.
    assert.equal((await request('GET', '/?caseId=CASE_2', 'supervisor')).statusCode, 403);
    // Baseline custody policy permits FSL through a share, but physical handling
    // must not use a document share as a substitute for assignment.
    run('UPDATE users SET role = ? WHERE id = ?', 'fsl', 'outsider');
    const unassignedRecipient = await request('POST', `/${exhibit.id}/transfers`, 'owner', {
      toUserId: 'outsider', location: 'Lab', reason: 'Shared but unassigned',
    });
    assert.equal(unassignedRecipient.statusCode, 403);
    const denied = get<{ detail: string }>("SELECT detail FROM audit_events WHERE action = 'exhibit.transfer' AND reason = 'Recipient is not permitted to handle exhibits on this case' ORDER BY rowid DESC LIMIT 1");
    assert.equal(JSON.parse(denied!.detail).handlingRuleId, 'exhibit-requires-assignment');
  });

  test('respects an installed ABAC deny even when exhibit handling rules permit', async () => {
    const policy = { ...DEFAULT_POLICY, version: 99, rules: [{ id: 'test-deny', effect: 'deny',
      description: 'Test deny', actions: ['case.write'], when: [] }, ...DEFAULT_POLICY.rules] };
    run('INSERT INTO policies (id, version, rules, policy_hash, effective_from, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
      'POL_TEST', 99, JSON.stringify(policy), hashObject(policy), now(), 'owner', now());
    clearPolicyCache();
    assert.equal((await request('POST', '/', 'owner', registration)).statusCode, 403);
    assert.equal(all('SELECT * FROM exhibits').length, 0);
  });

  test('proposal keeps custody and location unchanged until the named recipient acknowledges', async () => {
    const { exhibit } = await register();
    const proposed = await propose(exhibit.id);
    const transfer = proposed.transfers[0];
    assert.equal(transfer.status, 'pending');
    assert.equal(proposed.pendingTransfer.id, transfer.id);
    assert.equal((await request('GET', '/?caseId=CASE_1')).json().exhibits[0].pendingTransfer.id, transfer.id);
    assert.equal(transfer.fromUserId, 'owner');
    assert.equal(proposed.exhibit.custodianId, 'owner');
    assert.equal(proposed.exhibit.location, registration.location);
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'third', { reason: 'Spoof' })).statusCode, 403);
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'owner', { reason: 'Self ack' })).statusCode, 403);
    const accepted = await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Received with seal intact' });
    assert.equal(accepted.statusCode, 200, accepted.body);
    assert.equal(accepted.json().exhibit.custodianId, 'receiver');
    assert.equal(accepted.json().exhibit.location, 'Private FSL locker');
    assert.equal(accepted.json().transfers[0].status, 'acknowledged');
    assert.equal(accepted.json().pendingTransfer, null);
    assert.equal(accepted.json().event.action, 'transfer_acknowledged');
    assert.equal(accepted.json().exhibit.revision, 1);
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Replay' })).statusCode, 409);
    assert.equal(all('SELECT * FROM exhibit_events WHERE exhibit_id = ?', exhibit.id).length, 3);
  });

  test('only the persisted custodian can propose or update; caller cannot supply fromUserId', async () => {
    const { exhibit } = await register();
    const proposal = { toUserId: 'receiver', location: 'Lab', reason: 'Exam' };
    assert.equal((await request('POST', `/${exhibit.id}/transfers`, 'third', proposal)).statusCode, 403);
    assert.equal((await request('POST', `/${exhibit.id}/transfers`, 'owner', { ...proposal, fromUserId: 'owner' })).statusCode, 400);
    assert.equal((await request('PATCH', `/${exhibit.id}`, 'third', { location: 'Other', reason: 'Move' })).statusCode, 403);
    assert.equal((await request('PATCH', `/${exhibit.id}`, 'owner', { custodianId: 'receiver', reason: 'Skip receipt' })).statusCode, 400);
    assert.equal((await request('PATCH', `/${exhibit.id}`, 'owner', { reason: 'Nothing' })).statusCode, 400);
    assert.equal((await request('PATCH', `/${exhibit.id}`, 'owner', { location: 'Locker 2', sealStatus: 'broken', reason: 'Seal damage observed' })).statusCode, 200);
    const detail = (await request('GET', `/${exhibit.id}`)).json();
    assert.equal(detail.exhibit.custodianId, 'owner');
    assert.equal(detail.exhibit.sealStatus, 'broken');
    assert.equal(detail.events[1].reason, 'Seal damage observed');
  });

  test('rejects invalid recipients, self-transfer, duplicate proposals and updates while pending', async () => {
    const { exhibit } = await register();
    for (const recipient of ['owner', 'missing', 'inactive', 'outsider', 'low', 'observer']) {
      const result = await request('POST', `/${exhibit.id}/transfers`, 'owner', { toUserId: recipient, location: 'Lab', reason: 'Exam' });
      assert.ok([400, 403].includes(result.statusCode), `${recipient}: ${result.body}`);
    }
    await propose(exhibit.id);
    assert.equal((await request('POST', `/${exhibit.id}/transfers`, 'owner', { toUserId: 'third', location: 'Lab', reason: 'Race' })).statusCode, 409);
    assert.equal((await request('PATCH', `/${exhibit.id}`, 'owner', { location: 'Other', reason: 'Move' })).statusCode, 409);
    assert.equal(all("SELECT * FROM exhibit_transfers WHERE status = 'pending'").length, 1);
  });

  test('rejection and sender cancellation preserve custody and unblock new proposals', async () => {
    const { exhibit } = await register();
    const first = (await propose(exhibit.id)).transfers[0];
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${first.id}/reject`, 'third', { reason: 'Not mine' })).statusCode, 403);
    const rejected = await request('POST', `/${exhibit.id}/transfers/${first.id}/reject`, 'receiver', { reason: 'Seal discrepancy' });
    assert.equal(rejected.json().transfers[0].status, 'rejected');
    assert.equal(rejected.json().exhibit.custodianId, 'owner');
    const next = await propose(exhibit.id);
    const second = next.transfers.find((item: { status: string }) => item.status === 'pending');
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${second.id}/cancel`, 'receiver', { reason: 'Cancel' })).statusCode, 403);
    const cancelled = await request('POST', `/${exhibit.id}/transfers/${second.id}/cancel`, 'owner', { reason: 'Referral withdrawn' });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(cancelled.json().exhibit.custodianId, 'owner');
    assert.equal(cancelled.json().exhibit.location, registration.location);
    assert.equal(cancelled.json().transfers.find((item: { id: string }) => item.id === second.id).status, 'cancelled');
  });

  test('rechecks assignment and active status at receipt and permits sender recovery', async () => {
    const { exhibit } = await register();
    const transfer = (await propose(exhibit.id)).transfers[0];
    run('DELETE FROM case_assignments WHERE case_id = ? AND user_id = ?', 'CASE_1', 'receiver');
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Receipt' })).statusCode, 403);
    run('UPDATE users SET active = 0 WHERE id = ?', 'receiver');
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Receipt' })).statusCode, 401);
    assert.equal((await request('POST', `/${exhibit.id}/transfers/${transfer.id}/cancel`, 'owner', { reason: 'Recipient unavailable' })).statusCode, 200);
    assert.equal(get<{ custodian_id: string }>('SELECT custodian_id FROM exhibits WHERE id = ?', exhibit.id)!.custodian_id, 'owner');
  });

  test('binds transfer and event IDs to their exhibit and handles missing resources', async () => {
    const first = await register();
    const second = await register({ tagId: 'tag-2' });
    const transfer = (await propose(first.exhibit.id)).transfers[0];
    assert.equal((await request('POST', `/${second.exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Receipt' })).statusCode, 404);
    assert.equal((await request('POST', `/${second.exhibit.id}/events/${first.event.id}/anchor`, 'owner')).statusCode, 404);
    assert.equal((await request('GET', '/missing')).statusCode, 404);
    assert.equal((await request('GET', '/?caseId=missing')).statusCode, 404);
    assert.equal((await request('POST', '/', 'owner', { ...registration, caseId: 'missing' })).statusCode, 404);
  });

  test('parallel proposals and receipts cannot produce duplicate state transitions', async () => {
    const { exhibit } = await register();
    const results = await Promise.all(['receiver', 'third'].map((toUserId) => request('POST', `/${exhibit.id}/transfers`, 'owner',
      { toUserId, location: 'Lab', reason: 'Concurrent proposal' })));
    assert.deepEqual(results.map((result) => result.statusCode).sort(), [201, 409]);
    const transfer = results.find((result) => result.statusCode === 201)!.json().transfers[0];
    const receipts = await Promise.all([1, 2].map(() => request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, transfer.toUserId,
      { reason: 'Concurrent receipt' })));
    assert.deepEqual(receipts.map((result) => result.statusCode).sort(), [200, 409]);
    assert.equal(all('SELECT * FROM exhibit_events WHERE exhibit_id = ?', exhibit.id).length, 3);
  });

  test('events form a reproducible signed hash chain; ledger payloads contain no physical or personal data', async () => {
    const { exhibit } = await register();
    const transfer = (await propose(exhibit.id)).transfers[0];
    await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Received' });
    const events = (await request('GET', `/${exhibit.id}`)).json().events;
    let previousHash = null;
    for (const event of events) {
      assert.equal(event.previousHash, previousHash);
      const { id, exhibitId, sequence, action, actorId, transferId, snapshot, reason, previousHash: prior, createdAt } = event;
      const expectedHash = hashObject({ id, exhibitId, sequence, action, actorId, transferId, snapshot, reason, previousHash: prior, createdAt });
      assert.equal(event.eventHash, expectedHash);
      assert.ok(verifySignature(`PRAMANA-EXHIBIT-V1|${expectedHash}`, event.signature, loadUser(event.actorId)!.public_key));
      previousHash = event.eventHash;
      assert.ok(get("SELECT id FROM audit_events WHERE json_extract(detail, '$.eventId') = ? AND reason = 'Exhibit transition committed'", event.id));
    }
    for (const anchor of all<{ payload: string }>('SELECT payload FROM anchors')) {
      const payload = JSON.parse(anchor.payload);
      assert.deepEqual(Object.keys(payload).sort(), ['actionCode', 'eventHash', 'previousHash', 'recordedAt', 'sequence']);
      for (const privateValue of [registration.description, registration.location, registration.tagId, 'owner', 'receiver', 'CASE_1', 'Private FSL locker']) {
        assert.ok(!anchor.payload.includes(privateValue), `private value leaked: ${privateValue}`);
      }
    }
    assert.equal(all('SELECT * FROM anchors').length, 3);
  });

  test('anchor failure is explicit, retains committed custody and supports retry without replaying the handoff', async () => {
    const { exhibit } = await register();
    const transfer = (await propose(exhibit.id)).transfers[0];
    const failure = mock.method(ledger(), 'submit', async () => { throw new Error('simulated offline ledger'); });
    const accepted = await request('POST', `/${exhibit.id}/transfers/${transfer.id}/acknowledge`, 'receiver', { reason: 'Physical handoff received' });
    assert.equal(accepted.statusCode, 200, accepted.body);
    assert.equal(accepted.json().exhibit.custodianId, 'receiver');
    assert.equal(accepted.json().event.anchorStatus, 'failed');
    assert.equal(accepted.json().event.anchorId, null);
    const event = accepted.json().event;
    failure.mock.restore();
    closeDb(); // outbox survives process/database reopening
    const retried = await request('POST', `/${exhibit.id}/events/${event.id}/anchor`, 'receiver');
    assert.equal(retried.statusCode, 200, retried.body);
    assert.equal(retried.json().event.anchorStatus, 'anchored');
    const count = all('SELECT id FROM anchors').length;
    await request('POST', `/${exhibit.id}/events/${event.id}/anchor`, 'receiver');
    assert.equal(all('SELECT id FROM anchors').length, count);
    assert.equal(all('SELECT id FROM exhibit_events').length, 3);
    assert.ok(get("SELECT id FROM audit_events WHERE outcome = 'error' AND json_extract(detail, '$.eventId') = ?", event.id));
  });

  test('a signing failure rolls back mutation and event together but records the failure', async () => {
    const { exhibit } = await register();
    run('UPDATE users SET private_key = ? WHERE id = ?', 'invalid signing key', 'owner');
    const result = await request('PATCH', `/${exhibit.id}`, 'owner', { location: 'Other shelf', reason: 'Test rollback' });
    assert.equal(result.statusCode, 500);
    assert.equal(get<{ location: string }>('SELECT location FROM exhibits WHERE id = ?', exhibit.id)!.location, registration.location);
    assert.equal(all('SELECT id FROM exhibit_events').length, 1);
    assert.ok(get("SELECT id FROM audit_events WHERE action = 'exhibit.update' AND outcome = 'error'"));
  });

  test('migration is additive and idempotent for a legacy database including unowned exhibits', async () => {
    closeDb();
    config.dbPath = join(directory, 'legacy.db');
    const legacy = new DatabaseSync(config.dbPath);
    legacy.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    legacy.exec('PRAGMA foreign_keys = OFF'); // minimal legacy fixture, not production migration
    legacy.prepare('INSERT INTO exhibits (id, case_id, label, description, tag_id, location, seal_status, custodian_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('OLD', 'LEGACY_CASE', 'Old label', 'Old description', 'OLD_TAG', 'Old shelf', 'legacy-seal', null, '2000-01-01');
    legacy.close();
    db();
    const migrated = get('SELECT * FROM exhibits WHERE id = ?', 'OLD');
    assert.equal(migrated!.custodian_id, null);
    assert.equal(migrated!.seal_status, 'legacy-seal');
    assert.equal(migrated!.revision, 0);
    assert.equal(migrated!.tag_id, 'OLD_TAG');
    closeDb();
    db();
    assert.deepEqual(get('SELECT * FROM exhibits WHERE id = ?', 'OLD'), migrated);
    assert.equal(all('SELECT id FROM exhibit_transfers').length, 0);
    assert.equal(all('SELECT id FROM exhibit_events').length, 0);
  });
});
