import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyLocalFile } from '../src/pages/Verifier.tsx';

test('selected files are hashed with Web Crypto and only the digest is sent by GET', async (t) => {
  const bytes = new Uint8Array([0, 255, 1, 2, 128, 9]);
  const expected = createHash('sha256').update(bytes).digest('hex');
  let calls = 0;
  let hashed = false;
  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  t.mock.method(crypto.subtle, 'digest', async (algorithm: string, data: ArrayBuffer) => {
    assert.equal(algorithm, 'SHA-256');
    assert.deepEqual(new Uint8Array(data), bytes);
    hashed = true;
    return originalDigest(algorithm, data);
  });
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls++;
    assert.equal(hashed, true);
    assert.equal(url, '/api/public/verify/' + expected);
    assert.deepEqual(options, { method: 'GET' });
    assert.equal(options.body, undefined);
    return new Response(JSON.stringify({ verdict: 'NOT_FOUND', status: 'anchor_missing', hash: expected }));
  });
  const result = await verifyLocalFile({ arrayBuffer: async () => bytes.buffer });
  assert.equal(result.hash, expected);
  assert.equal(calls, 1);
});

test('hashing failure never falls back to uploading bytes', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response(); });
  await assert.rejects(verifyLocalFile({ arrayBuffer: async () => { throw new Error('unreadable'); } }), /unreadable/);
  assert.equal(calls, 0);
});

test('HTTP failure is not displayed as a successful verification', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(verifyLocalFile({ arrayBuffer: async () => new ArrayBuffer(0) }), /could not establish a proof/);
});
