import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'pramana-integrity-'));
process.env.PRAMANA_STORAGE = root;
process.env.PRAMANA_DB = join(root, 'test.db');
process.env.PRAMANA_LEDGER = 'local';
const { db, get, all, run, closeDb } = await import('../db/index.ts');
const { sealDocument, loadDocument, verifyDocument, decryptDocument } = await import('./documents.ts');
const { generateKeypair } = await import('../core/signing.ts');
const { sha256, hashObject } = await import('../core/hash.ts');
const { encrypt, generateKey } = await import('../core/envelope.ts');
const { wrapForCase } = await import('./keys.ts');
const { putObject, corruptObject } = await import('./storage.ts');
const Fastify = (await import('fastify')).default;
const publicRoutes = (await import('../routes/publicRoutes.ts')).default;
const keypair = generateKeypair();
const content = Buffer.from('A sealed piece of evidence.');
const app = Fastify();

before(async () => { await app.register(publicRoutes, { prefix: '/api/public' }); });
beforeEach(() => {
  db().exec('PRAGMA foreign_keys = OFF');
  for (const { name } of all<{ name: string }>("SELECT name FROM pragma_table_list WHERE type IN ('table', 'virtual') AND name NOT LIKE 'sqlite_%'")) {
    db().exec(`DELETE FROM "${name}"`);
  }
  db().exec('PRAGMA foreign_keys = ON');
  run(`INSERT INTO users (id, username, password_hash, password_salt, full_name, designation,
    rank_level, unit, district, role, public_key, private_key, key_fingerprint, created_at)
    VALUES ('officer', 'officer', '', '', 'Test Officer', 'IO', 3, 'unit', 'district', 'io', ?, ?, '', '2026-01-01')`,
    keypair.publicKey, keypair.privateKey);
  run(`INSERT INTO cases (id, case_number, title, station, district, sections, offence_category,
    registered_at, created_by, created_at) VALUES ('case', 'TEST-1', 'Test', 'station', 'district', '[]',
    'theft', '2026-01-01', 'officer', '2026-01-01')`);
});
after(async () => { await app.close(); closeDb(); rmSync(root, { recursive: true, force: true }); });

async function fixture(previousVersionId?: string) {
  const result = await sealDocument({ caseId: 'case', title: 'Private case title', docClass: 'investigation',
    previousVersionId,
    docType: 'case_diary', sensitivity: 2, mimeType: 'application/octet-stream', content,
    createdBy: 'officer', signerPrivateKey: keypair.privateKey });
  return loadDocument(result.documentId)!;
}

test('untouched storage, DB metadata and ledger agree', async () => {
  const doc = await fixture();
  assert.equal(verifyDocument(doc.id).status, 'verified');
  assert.deepEqual(decryptDocument(doc), content);
});
test('new versions validate against their own anchor and the previous anchor reference', async () => {
  const original = await fixture();
  const next = await fixture(original.id);
  assert.equal(verifyDocument(original.id).status, 'verified');
  assert.equal(verifyDocument(next.id).status, 'verified');
  run('UPDATE documents SET anchor_id = ? WHERE id = ?', original.anchor_id, next.id);
  assert.equal(verifyDocument(next.id).status, 'anchor_mismatch');
});
test('stored ciphertext tamper fails authentication and download', async () => {
  const doc = await fixture();
  corruptObject(doc.storage_key);
  assert.equal(verifyDocument(doc.id).status, 'compromised');
  assert.throws(() => decryptDocument(doc));
});
test('DB hash tamper is not an alternate seal', async () => {
  const doc = await fixture();
  run('UPDATE documents SET hash_value = ? WHERE id = ?', sha256('forged'), doc.id);
  const result = verifyDocument(doc.id);
  assert.equal(result.status, 'anchor_mismatch');
  assert.equal(result.anchoredHash, sha256(content));
  assert.equal(result.actualHash, sha256(content));
  assert.throws(() => decryptDocument(loadDocument(doc.id)!));
});
test('validly re-encrypted replacement plus matching DB hash cannot replace the ledger seal', async () => {
  const doc = await fixture();
  const replacement = Buffer.from('Forged evidence.');
  const key = generateKey();
  const sealed = encrypt(replacement, key, Buffer.from(doc.id));
  putObject(doc.storage_key, sealed.data, { allowOverwrite: true });
  run('UPDATE documents SET hash_value = ?, size_bytes = ?, iv = ?, auth_tag = ?, wrapped_dek = ? WHERE id = ?',
    sha256(replacement), replacement.length, sealed.iv, sealed.authTag, wrapForCase(key, doc.case_id), doc.id);
  assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch');
  assert.throws(() => decryptDocument(loadDocument(doc.id)!));
});
test('missing anchor reference/row fails closed', async () => {
  for (const reference of [null, 'ANC-does-not-exist']) {
    const doc = await fixture();
    run('UPDATE documents SET anchor_id = ? WHERE id = ?', reference, doc.id);
    assert.equal(verifyDocument(doc.id).status, 'anchor_missing');
    assert.throws(() => decryptDocument(loadDocument(doc.id)!));
  }
});
test('malformed, wrong-kind, wrong-subject and payload hash mismatches fail closed', async () => {
  for (const [column, value] of [['payload', '{'], ['payload', 'null'], ['payload', '[]'],
    ['payload', '{"documentHash":{"nested":"unexpected"}}'],
    ['kind', 'custody'], ['subject_id', 'another-document'], ['payload_hash', sha256('forged')],
    ['contract', 'CustodyLedger'], ['block_hash', sha256('forged')]] as const) {
    const doc = await fixture();
    run(`UPDATE anchors SET ${column} = ? WHERE id = ?`, value, doc.anchor_id);
    assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch', column + ':' + value);
  }
});
test('a self-consistent forged anchor payload still disagrees with the ledger transaction', async () => {
  const doc = await fixture();
  const row = get<{ payload: string }>('SELECT payload FROM anchors WHERE id = ?', doc.anchor_id)!;
  const payload = { ...JSON.parse(row.payload), documentHash: sha256('forged') };
  run('UPDATE anchors SET payload = ?, payload_hash = ? WHERE id = ?', JSON.stringify(payload), hashObject(payload), doc.anchor_id);
  assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch');
});
test('missing ledger transaction fails closed', async () => {
  const doc = await fixture();
  run('DELETE FROM ledger_txs WHERE id = (SELECT tx_ref FROM anchors WHERE id = ?)', doc.anchor_id);
  assert.equal(verifyDocument(doc.id).status, 'anchor_missing');
});
test('corrupt ledger transaction payload and block commitment fail closed', async () => {
  const doc = await fixture();
  run("UPDATE ledger_txs SET payload = '{}' WHERE id = (SELECT tx_ref FROM anchors WHERE id = ?)", doc.anchor_id);
  assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch');
});
test('unconfirmed EVM receipt is not proof of anchoring', async () => {
  const doc = await fixture();
  run("UPDATE anchors SET driver = 'evm', tx_ref = ?, block_hash = ? WHERE id = ?",
    '0x' + '1'.repeat(64), '0x' + '2'.repeat(64), doc.anchor_id);
  const result = verifyDocument(doc.id);
  assert.equal(result.status, 'anchor_mismatch');
  assert.match(result.detail, /cannot be independently confirmed/);
});
test('missing stored object cannot pass verification or download', async () => {
  const doc = await fixture();
  rmSync(join(root, 'objects', doc.storage_key.slice(0, 2), doc.storage_key.slice(2, 4), doc.storage_key));
  assert.equal(verifyDocument(doc.id).status, 'missing');
  assert.throws(() => decryptDocument(doc));
});
test('non-hash document metadata is also bound to the anchored payload', async () => {
  for (const [column, value] of [['hash_algorithm', 'MD5'], ['size_bytes', 1000], ['version', 99],
    ['doc_type', 'fir'], ['sensitivity', 5], ['created_at', '2026-01-01']] as const) {
    const doc = await fixture();
    run(`UPDATE documents SET ${column} = ? WHERE id = ?`, value, doc.id);
    assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch', column);
    assert.throws(() => decryptDocument(loadDocument(doc.id)!));
  }
});
test('an invalid transaction Merkle root cannot be hidden by a valid receipt row', async () => {
  const doc = await fixture();
  run('UPDATE ledger_blocks SET tx_root = ? WHERE number = (SELECT block_number FROM anchors WHERE id = ?)',
    sha256('forged'), doc.anchor_id);
  assert.equal(verifyDocument(doc.id).status, 'anchor_mismatch');
});
test('public lookup fails closed on malformed JSON and invalid ledger commitments', async () => {
  const doc = await fixture();
  run("UPDATE anchors SET payload = '{' WHERE id = ?", doc.anchor_id);
  let response = await app.inject({ method: 'GET', url: '/api/public/verify/' + sha256(content) });
  assert.equal(response.statusCode, 200);
  assert.notEqual(response.json().verdict, 'VERIFIED');
  const another = await fixture();
  run('UPDATE anchors SET payload_hash = ? WHERE id = ?', sha256('forged'), another.anchor_id);
  response = await app.inject({ method: 'GET', url: '/api/public/verify/' + sha256(content) });
  assert.equal(response.json().status, 'anchor_mismatch');
  assert.notEqual(response.json().verdict, 'VERIFIED');
  assert.ok(get("SELECT id FROM audit_events WHERE action = 'public.verify' AND outcome = 'deny'"));
});
test('public proof checks the submitted digest, not current server storage', async () => {
  const doc = await fixture();
  corruptObject(doc.storage_key);
  assert.equal(verifyDocument(doc.id).status, 'compromised');
  const response = await app.inject({ method: 'GET', url: '/api/public/verify/' + sha256(content) });
  assert.equal(response.json().verdict, 'VERIFIED');
  assert.match(response.json().disclosure, /does not inspect current document storage/);
});
test('public digest verifier is minimal, audited and rejects malformed digests', async () => {
  await fixture();
  const response = await app.inject({ method: 'GET', url: '/api/public/verify/' + sha256(content) });
  assert.equal(response.statusCode, 200);
  const result = response.json();
  assert.equal(result.verdict, 'VERIFIED');
  for (const field of ['filename', 'sizeBytes', 'subjectId', 'documentId', 'payload', 'caseId', 'title']) {
    assert.equal(field in result, false, field);
  }
  assert.ok(get("SELECT id FROM audit_events WHERE action = 'public.verify' AND outcome = 'allow'"));
  const bad = await app.inject({ method: 'GET', url: '/api/public/verify/not-a-digest' });
  assert.equal(bad.statusCode, 400);
  const upload = await app.inject({ method: 'POST', url: '/api/public/verify', payload: 'secret file bytes' });
  assert.equal(upload.statusCode, 404);
});
