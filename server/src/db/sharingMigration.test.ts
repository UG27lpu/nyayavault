import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { config } from '../config.ts';
import { closeDb, db, get, run } from './index.ts';

test('scope migration preserves legacy grants, defaults to read-only and is idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pramana-share-migration-'));
  config.dbPath = join(dir, 'old.db');
  const old = new DatabaseSync(config.dbPath);
  old.exec(`CREATE TABLE shares (
    id TEXT PRIMARY KEY, case_id TEXT NOT NULL, document_ids TEXT NOT NULL,
    grantee_id TEXT NOT NULL, purpose TEXT NOT NULL, granted_by TEXT NOT NULL,
    expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL
  ); INSERT INTO shares VALUES ('SHA_OLD','CASE_1','["DOC_1"]','PP','PROSECUTION','IO',
    '2027-01-01T00:00:00Z',NULL,'2026-11-30T00:00:00Z');`);
  const original = old.prepare('SELECT * FROM shares').get();
  old.close();
  try {
    db();
    const migrated = get<Record<string, unknown>>('SELECT * FROM shares WHERE id = ?', 'SHA_OLD')!;
    const { scope, ...rest } = migrated;
    assert.equal(scope, '["read"]');
    assert.deepEqual(rest, { ...original });
    run('UPDATE shares SET scope = ? WHERE id = ?', '["read","download"]', 'SHA_OLD');
    closeDb();
    db();
    assert.equal(get<{ scope: string }>('SELECT scope FROM shares WHERE id = ?', 'SHA_OLD')!.scope, '["read","download"]');
    assert.equal(db().prepare('PRAGMA table_info(shares)').all().filter((c) => c.name === 'scope').length, 1);
  } finally { closeDb(); rmSync(dir, { recursive: true, force: true }); }
});
