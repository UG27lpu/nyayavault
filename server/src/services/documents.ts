import { get, all, run, now } from '../db/index.ts';
import { hashRecord, hashObject, sha256, hashesEqual, PRIMARY_ALGORITHM } from '../core/hash.ts';
import { hashLeaf, merkleRoot } from '../core/merkle.ts';
import { config } from '../config.ts';
import { encrypt, decrypt, generateKey } from '../core/envelope.ts';
import { signMessage, CREDENTIAL_TYPE, SIGNATURE_SCHEME } from '../core/signing.ts';
import { id } from '../core/ids.ts';
import { anchor } from '../ledger/index.ts';
import { wrapForCase, unwrapForCase } from './keys.ts';
import { putObject, getObject, objectExists } from './storage.ts';
import { extract, indexDocument, extractEntities } from './extraction.ts';
import { record as audit } from './audit.ts';
import { recordCustody } from './custody.ts';
import { retentionFor } from './retention.ts';

export type SealInput = {
  caseId: string;
  title: string;
  docClass: string;
  docType: string;
  sensitivity: number;
  language?: string;
  mimeType: string;
  content: Buffer;
  createdBy: string;
  signerPrivateKey: string;
  /** device, gps, capture time, attestation - captured on the device, before transit */
  captureMeta?: Record<string, unknown>;
  sidecarText?: string;
  previousVersionId?: string;
  changeNote?: string;
  parentDocumentId?: string;
  renditionType?: string;
  sealedCover?: boolean;
};

export type SealResult = {
  documentId: string;
  hash: { algorithm: string; value: string };
  anchorId: string;
  txRef: string;
  blockNumber: number | null;
  version: number;
  extraction: { language: string; engine: string; confidence: number; needsHumanVerification: boolean };
  entitiesFound: number;
};

/**
 * CAPTURE -> SEAL. The crucial property of the whole system lives in this
 * function: the hash is computed over the plaintext the officer actually
 * produced, and it is signed and anchored before the document has travelled
 * anywhere or been seen by a server administrator. Everything after this point is
 * verifiable against that seal.
 */
export async function sealDocument(input: SealInput): Promise<SealResult> {
  const documentId = id('DOC');
  const timestamp = now();

  // 1. Fingerprint the plaintext. This is the value that goes to court.
  const hash = hashRecord(input.content);

  // 2. Envelope-encrypt: fresh data key per document, wrapped by the case key.
  const dataKey = generateKey();
  const sealed = encrypt(input.content, dataKey, Buffer.from(documentId));
  const storageKey = sha256(`${documentId}:${hash.value}`);
  putObject(storageKey, sealed.data);

  // 3. Sign the seal with the officer's (simulated) DSC.
  const sealStatement = [
    'PRAMANA-SEAL-V1', documentId, input.caseId, hash.algorithm, hash.value,
    String(input.content.length), timestamp,
  ].join('|');
  const signature = signMessage(sealStatement, input.signerPrivateKey);

  const version = input.previousVersionId
    ? (get<{ version: number }>('SELECT version FROM documents WHERE id = ?', input.previousVersionId)?.version ?? 0) + 1
    : 1;

  const retention = retentionFor(input.docClass, input.docType);

  run(
    `INSERT INTO documents (id, case_id, title, doc_class, doc_type, sensitivity, language, mime_type,
      size_bytes, hash_algorithm, hash_value, storage_key, iv, auth_tag, wrapped_dek, version,
      previous_version_id, is_current, change_note, parent_document_id, rendition_type, capture_meta,
      created_by, created_at, signature, signer_id, retention_class, disposal_due, sealed_cover)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?)`,
    documentId, input.caseId, input.title, input.docClass, input.docType, input.sensitivity,
    input.language ?? 'en', input.mimeType, input.content.length, hash.algorithm, hash.value,
    storageKey, sealed.iv, sealed.authTag, wrapForCase(dataKey, input.caseId), version,
    input.previousVersionId ?? null, input.changeNote ?? null, input.parentDocumentId ?? null,
    input.renditionType ?? null, JSON.stringify(input.captureMeta ?? {}), input.createdBy, timestamp,
    signature, input.createdBy, retention.class, retention.disposalDue, input.sealedCover ? 1 : 0,
  );

  if (input.previousVersionId) {
    run('UPDATE documents SET is_current = 0 WHERE id = ?', input.previousVersionId);
  }

  // 4. Anchor. Hash, codes and counters only - never content, never a name.
  const previousAnchor = input.previousVersionId
    ? get<{ anchor_id: string }>('SELECT anchor_id FROM documents WHERE id = ?', input.previousVersionId)?.anchor_id
    : undefined;
  const receipt = await anchor({
    kind: 'document',
    contract: 'DocumentRegistry',
    method: 'anchorDocument',
    subjectId: documentId,
    payload: {
      documentHash: hash.value,
      algorithm: hash.algorithm,
      docTypeCode: input.docType,
      sensitivity: input.sensitivity,
      version,
      sizeBytes: input.content.length,
      previousAnchor: previousAnchor ?? '',
      sealedAt: timestamp,
    },
    submittedBy: input.createdBy,
  });
  run('UPDATE documents SET anchor_id = ? WHERE id = ?', receipt.anchorId, documentId);

  // 5. Custody begins at the seal, not at the first transfer.
  await recordCustody({
    subjectType: 'document',
    subjectId: documentId,
    caseId: input.caseId,
    action: 'seal',
    toUser: input.createdBy,
    reason: input.previousVersionId ? `Version ${version} sealed` : 'Initial capture and seal',
    itemHash: hash.value,
    signerPrivateKey: input.signerPrivateKey,
  });

  // 6. Derived metadata - separate namespace, machine-generated, never authoritative.
  const extraction = await extract(input.content, input.mimeType, input.sidecarText);
  let entitiesFound = 0;
  if (extraction.text) {
    indexDocument(documentId, input.caseId, input.title, extraction);
    entitiesFound = extractEntities(documentId, input.caseId, extraction.text);
  }

  audit({
    actorId: input.createdBy,
    actorLabel: input.createdBy,
    action: 'document.create',
    outcome: 'allow',
    resourceType: 'document',
    resourceId: documentId,
    caseId: input.caseId,
    purposeCode: 'INVESTIGATION',
    detail: { hash: hash.value, version, anchorId: receipt.anchorId, docType: input.docType },
  });

  return {
    documentId,
    hash,
    anchorId: receipt.anchorId,
    txRef: receipt.txRef,
    blockNumber: receipt.blockNumber,
    version,
    extraction: {
      language: extraction.language,
      engine: extraction.engine,
      confidence: extraction.confidence,
      needsHumanVerification: extraction.needsHumanVerification,
    },
    entitiesFound,
  };
}

export type DocumentRow = {
  id: string; case_id: string; title: string; doc_class: string; doc_type: string;
  sensitivity: number; language: string; mime_type: string; size_bytes: number;
  hash_algorithm: string; hash_value: string; storage_key: string; iv: string; auth_tag: string;
  wrapped_dek: string; version: number; previous_version_id: string | null; is_current: number;
  change_note: string | null; parent_document_id: string | null; rendition_type: string | null;
  capture_meta: string; created_by: string; created_at: string; signature: string | null;
  signer_id: string | null; anchor_id: string | null; retention_class: string;
  disposal_due: string | null; legal_hold: number; integrity_status: string; sealed_cover: number;
};

export function loadDocument(documentId: string): DocumentRow | undefined {
  return get<DocumentRow>('SELECT * FROM documents WHERE id = ?', documentId);
}

export function decryptDocument(document: DocumentRow): Buffer {
  // Downloads use the same gate as verification. Return the very buffer checked,
  // not a second read that could race an object-store replacement.
  const { result, content } = checkStoredDocument(document.id);
  if (result.status !== 'verified' || !content) throw new Error(result.detail);
  return content;
}

export type VerificationResult = {
  documentId: string;
  status: 'verified' | 'compromised' | 'missing' | 'anchor_missing' | 'anchor_mismatch';
  expectedHash: string;
  actualHash: string | null;
  anchoredHash: string | null;
  algorithm: string;
  anchored: boolean;
  anchorId: string | null;
  txRef: string | null;
  blockNumber: number | null;
  anchoredAt: string | null;
  signatureValid: boolean | null;
  checkedAt: string;
  detail: string;
};

type DocumentAnchorRow = {
  id: string; kind: string; subject_id: string; payload_hash: string; payload: string;
  driver: string; chain_id: string; tx_ref: string; block_number: number | null;
  block_hash: string | null; contract: string; created_at: string;
};

type AnchorCheck = {
  status: 'verified' | 'anchor_missing' | 'anchor_mismatch';
  row: DocumentAnchorRow | undefined;
  documentHash: string | null;
  detail: string;
};

const isDigest = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function parsePayload(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    // AnchorRequest payloads contain only scalar codes, hashes and counters.
    // Reject nested/unexpected data before canonical hashing (including deep JSON).
    return Object.values(parsed).every((entry) => typeof entry === 'string' ||
      (typeof entry === 'number' && Number.isFinite(entry))) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

/**
 * Resolve this document's own anchor, never a hash-only match. The anchors table
 * is a receipt cache, not an oracle: check its payload against the transaction
 * and that transaction against the hash-linked local ledger.
 *
 * The current EVM adapter's lookup(payloadHash) is NOT usable here: specialised
 * anchorDocument stores documentHash (not hashObject(payload)) on chain. Nor
 * does its cached receipt establish transaction success. Until callers support
 * asynchronous, independently confirmed EVM receipts, refuse cached EVM proofs.
 */
export function verifyDocumentAnchor(document: DocumentRow): AnchorCheck {
  const row = document.anchor_id
    ? get<DocumentAnchorRow>('SELECT * FROM anchors WHERE id = ?', document.anchor_id)
    : undefined;
  const fail = (status: 'anchor_missing' | 'anchor_mismatch', detail: string,
    documentHash: string | null = null): AnchorCheck => ({ status, row, documentHash, detail });
  if (!row) return fail('anchor_missing', 'The document has no resolvable ledger anchor.');

  const payload = parsePayload(row.payload);
  if (!payload || !isDigest(row.payload_hash) || hashObject(payload) !== row.payload_hash ||
      !isDigest(payload.documentHash) || payload.algorithm !== PRIMARY_ALGORITHM ||
      row.kind !== 'document' || row.subject_id !== document.id || row.contract !== 'DocumentRegistry' ||
      row.chain_id !== config.chainId || !row.tx_ref ||
      !Number.isSafeInteger(row.block_number) || row.block_number! < 0 ||
      !(row.driver === 'evm' ? /^0x[a-fA-F0-9]{64}$/.test(row.block_hash ?? '') : isDigest(row.block_hash)) ||
      !Number.isFinite(Date.parse(row.created_at))) {
    return fail('anchor_mismatch', 'The anchor payload, subject, kind or receipt is malformed or inconsistent.');
  }

  if (row.driver !== 'local') {
    return fail('anchor_mismatch',
      'The ledger receipt cannot be independently confirmed by the synchronous verifier. Cached EVM receipts are not proof.');
  }

  const transaction = get<{
    block_number: number; contract: string; method: string; payload: string; payload_hash: string;
  }>('SELECT block_number, contract, method, payload, payload_hash FROM ledger_txs WHERE id = ?', row.tx_ref);
  if (!transaction) return fail('anchor_missing', 'The anchored ledger transaction is missing.');
  const transactionPayload = parsePayload(transaction.payload);
  if (!transactionPayload || hashObject(transactionPayload) !== row.payload_hash ||
      transaction.payload_hash !== row.payload_hash || transaction.block_number !== row.block_number ||
      transaction.contract !== row.contract || transaction.method !== 'anchorDocument') {
    return fail('anchor_mismatch', 'The receipt does not match the actual document ledger transaction.');
  }

  const blocks = all<{
    number: number; prev_hash: string; tx_root: string; block_hash: string; timestamp: string;
  }>('SELECT number, prev_hash, tx_root, block_hash, timestamp FROM ledger_blocks ORDER BY number');
  const transactions = all<{ block_number: number; payload: string; payload_hash: string }>(
    'SELECT block_number, payload, payload_hash FROM ledger_txs ORDER BY block_number, rowid',
  );
  let previousHash = '0'.repeat(64);
  let expectedNumber = 0;
  let includedAt: string | null = null;
  const leavesByBlock = new Map<number, string[]>();
  for (const tx of transactions) {
    const txPayload = parsePayload(tx.payload);
    if (!txPayload || !isDigest(tx.payload_hash) || hashObject(txPayload) !== tx.payload_hash) {
      return fail('anchor_mismatch', 'A ledger transaction payload does not match its commitment.');
    }
    const leaves = leavesByBlock.get(tx.block_number) ?? [];
    leaves.push(hashLeaf(tx.payload_hash));
    leavesByBlock.set(tx.block_number, leaves);
  }
  for (const block of blocks) {
    const leaves = leavesByBlock.get(block.number);
    if (block.number !== expectedNumber++ || block.prev_hash !== previousHash || !leaves?.length ||
        merkleRoot(leaves) !== block.tx_root ||
        sha256([block.number, previousHash, block.tx_root, block.timestamp].join('|')) !== block.block_hash) {
      return fail('anchor_mismatch', 'The ledger transaction commitment or block hash chain is corrupt.');
    }
    if (block.number === row.block_number) {
      if (block.block_hash !== row.block_hash) return fail('anchor_mismatch', 'The receipt block hash is incorrect.');
      includedAt = block.timestamp;
    }
    previousHash = block.block_hash;
  }
  if (!includedAt) return fail('anchor_missing', 'The receipt block is missing from the ledger.');

  const previousAnchor = document.previous_version_id
    ? loadDocument(document.previous_version_id)?.anchor_id : '';
  if (!isDigest(document.hash_value) || !hashesEqual(payload.documentHash, document.hash_value) ||
      document.hash_algorithm !== payload.algorithm || document.doc_type !== payload.docTypeCode ||
      document.sensitivity !== payload.sensitivity || document.version !== payload.version ||
      document.size_bytes !== payload.sizeBytes || document.created_at !== payload.sealedAt ||
      previousAnchor !== payload.previousAnchor) {
    return fail('anchor_mismatch', 'Document database metadata does not match the ledger-committed seal.', payload.documentHash);
  }
  // The receipt cache's timestamp is not an oracle either: disclose the block's committed time.
  return { status: 'verified', row: { ...row, created_at: includedAt }, documentHash: payload.documentHash,
    detail: 'Document metadata and ledger commitment agree.' };
}

/** Recompute from authenticated stored bytes; all three sources must agree. */
export function verifyDocument(documentId: string): VerificationResult {
  return checkStoredDocument(documentId).result;
}

function checkStoredDocument(documentId: string): { result: VerificationResult; content: Buffer | null } {
  const document = loadDocument(documentId);
  const checkedAt = now();
  if (!document) {
    return { content: null, result: {
      documentId, status: 'missing', expectedHash: '', actualHash: null, anchoredHash: null,
      algorithm: PRIMARY_ALGORITHM, anchored: false, anchorId: null, txRef: null,
      blockNumber: null, anchoredAt: null, signatureValid: null, checkedAt, detail: 'No such document.',
    } };
  }

  const anchorCheck = verifyDocumentAnchor(document);
  const row = anchorCheck.row;
  let actualHash: string | null = null;
  let content: Buffer | null = null;
  let status: VerificationResult['status'] = anchorCheck.status;
  let detail = anchorCheck.detail;
  if (!objectExists(document.storage_key)) {
    if (status === 'verified') {
      status = 'missing';
      detail = 'The stored object is missing. Its validated ledger anchor survives.';
    }
  } else {
    try {
      const dataKey = unwrapForCase(document.wrapped_dek, document.case_id);
      content = decrypt(
        { data: getObject(document.storage_key), iv: document.iv, authTag: document.auth_tag },
        dataKey, Buffer.from(document.id),
      );
      actualHash = sha256(content);
      if (status === 'verified') {
        if (!hashesEqual(actualHash, document.hash_value) ||
            !hashesEqual(actualHash, anchorCheck.documentHash!) || content.length !== document.size_bytes) {
          status = 'compromised';
          detail = 'Stored plaintext does not match both the database metadata and the ledger-anchored fingerprint.';
        } else {
          detail = 'Authenticated stored plaintext, document metadata and ledger-anchored fingerprint all agree.';
        }
      }
    } catch {
      if (status === 'verified') {
        status = 'compromised';
        detail = 'Authenticated decryption failed. The stored ciphertext or encryption metadata was modified.';
      }
    }
  }

  if (status !== 'verified' && document.integrity_status !== status) {
    run('UPDATE documents SET integrity_status = ? WHERE id = ?', status, documentId);
    run(
      `INSERT INTO alerts (id, kind, severity, title, detail, actor_id, case_id, created_at)
       VALUES (?, 'integrity_failure', 'critical', ?, ?, NULL, ?, ?)`,
      id('ALR'), `Integrity failure on ${document.title}`,
      JSON.stringify({ documentId, status, expected: document.hash_value, actual: actualHash }),
      document.case_id, checkedAt,
    );
    audit({
      actorId: null, actorLabel: 'system', action: 'document.integrity_failure', outcome: 'error',
      resourceType: 'document', resourceId: documentId, caseId: document.case_id,
      detail: { status, expected: document.hash_value, actual: actualHash },
    });
  } else if (status === 'verified' && document.integrity_status !== 'verified') {
    run("UPDATE documents SET integrity_status = 'verified' WHERE id = ?", documentId);
  }

  return { content: status === 'verified' ? content : null, result: {
    documentId, status, expectedHash: anchorCheck.documentHash ?? document.hash_value, actualHash,
    anchoredHash: anchorCheck.documentHash, algorithm: document.hash_algorithm,
    anchored: anchorCheck.documentHash !== null, anchorId: document.anchor_id,
    txRef: row?.tx_ref ?? null, blockNumber: row?.block_number ?? null,
    anchoredAt: row?.created_at ?? null,
    // Presence is not signature verification. Do not label it valid.
    signatureValid: null, checkedAt, detail,
  } };
}

/** Full version chain, oldest first, each with its own anchor. */
export function versionChain(documentId: string): DocumentRow[] {
  const document = loadDocument(documentId);
  if (!document) return [];
  let root = document;
  while (root.previous_version_id) {
    const previous = loadDocument(root.previous_version_id);
    if (!previous) break;
    root = previous;
  }
  const chain = [root];
  for (;;) {
    const next = get<DocumentRow>('SELECT * FROM documents WHERE previous_version_id = ?', chain[chain.length - 1]!.id);
    if (!next) break;
    chain.push(next);
  }
  return chain;
}

export function renditionsOf(documentId: string): DocumentRow[] {
  return all<DocumentRow>('SELECT * FROM documents WHERE parent_document_id = ? ORDER BY created_at', documentId);
}

export const SEAL_METADATA = { scheme: SIGNATURE_SCHEME, credentialType: CREDENTIAL_TYPE };
