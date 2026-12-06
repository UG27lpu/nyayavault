import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Resource } from '../policy/types.ts';
import { parseShareScope, shareAllows, type ScopedShare } from './scopedShares.ts';

const at = Date.parse('2026-11-30T12:00:00Z');
const document: Resource = { type: 'document', id: 'DOC_1', caseId: 'CASE_1', sensitivity: 2 };
const grant = (overrides: Partial<ScopedShare> = {}): ScopedShare => ({
  id: 'SHA_1', case_id: 'CASE_1', document_ids: '["DOC_1"]', grantee_id: 'USR_PP',
  purpose: 'PROSECUTION', granted_by: 'USR_IO', scope: '["read"]',
  expires_at: '2026-11-30T13:00:00Z', revoked_at: null, created_at: '2026-11-29T12:00:00Z', ...overrides,
});
const allows = (overrides: Partial<ScopedShare> = {}) => shareAllows(grant(overrides), document, 'document.read', 'PROSECUTION', at);

describe('scoped share semantics', () => {
  test('compares instants, including same-day expired ISO and timezone offsets', () => {
    assert.equal(allows(), true);
    assert.equal(allows({ expires_at: '2026-11-30T11:59:59Z' }), false);
    assert.equal(allows({ expires_at: '2026-11-30T12:00:00.000Z' }), false);
    assert.equal(allows({ expires_at: '2026-11-30T13:30:00+02:00' }), false);
    assert.equal(allows({ expires_at: '2026-11-30T11:30:00-02:00' }), true);
    assert.equal(allows({ expires_at: 'not a date' }), false);
  });

  test('any revocation, including an invalid/empty timestamp, fails closed', () => {
    for (const revoked_at of ['2026-11-30T10:00:00Z', 'invalid', '']) assert.equal(allows({ revoked_at }), false);
  });

  test('malformed document and permission scopes fail closed without throwing', () => {
    for (const document_ids of ['{', 'null', '{}', '"DOC_1"', '[1,"DOC_1"]', '[""]']) {
      assert.equal(allows({ document_ids }), false, document_ids);
    }
    for (const scope of ['{', 'null', '{}', '"read"', '[]', '["download"]', '["read",true]', '["read","admin"]', '["read","read"]']) {
      assert.equal(allows({ scope }), false, scope);
    }
    assert.equal(parseShareScope(['read', 'comment', 'download'])?.length, 3);
  });

  test('read, comment and download are independent; no delegation or certification', () => {
    assert.equal(shareAllows(grant(), document, 'document.download', 'PROSECUTION', at), false);
    assert.equal(shareAllows(grant(), document, 'document.comment', 'PROSECUTION', at), false);
    const full = grant({ scope: '["read","comment","download"]' });
    assert.equal(shareAllows(full, document, 'document.download', 'PROSECUTION', at), true);
    assert.equal(shareAllows(full, document, 'document.comment', 'PROSECUTION', at), true);
    for (const action of ['document.share', 'document.certify', 'document.create', 'custody.transfer'] as const) {
      assert.equal(shareAllows(full, document, action, 'PROSECUTION', at), false);
    }
  });

  test('exact document, case and purpose must match the same grant', () => {
    assert.equal(allows({ document_ids: '["DOC_2"]' }), false);
    assert.equal(allows({ case_id: 'CASE_2' }), false);
    assert.equal(allows({ purpose: 'DISCLOSURE' }), false);
    assert.equal(shareAllows(grant(), { ...document, type: 'case', id: 'CASE_1' }, 'case.read', 'PROSECUTION', at), false);
    assert.equal(shareAllows(grant({ document_ids: '[]' }), { ...document, type: 'case', id: 'CASE_1' }, 'case.read', 'PROSECUTION', at), true);
    assert.equal(shareAllows(grant({ document_ids: '{}' }), { ...document, type: 'case', id: 'CASE_1' }, 'case.read', 'PROSECUTION', at), false);
  });
});
