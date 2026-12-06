import type { FastifyInstance } from 'fastify';
import { get, all, run, now } from '../db/index.ts';
import { loadDocument, verifyDocumentAnchor } from '../services/documents.ts';
import { verifyProof, type InclusionProof } from '../core/merkle.ts';
import { record as audit } from '../services/audit.ts';
import { otp as makeOtp } from '../core/ids.ts';
import { badRequest } from './helpers.ts';
import { timingSafeEqual } from 'node:crypto';

/** Wrong OTPs tolerated before the code is cancelled outright. */
const OTP_MAX_ATTEMPTS = 5;

function sameOtp(expected: string, supplied: string | undefined): boolean {
  if (typeof supplied !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Unauthenticated surface. Everything here reveals whether something is TRUE
 * without revealing what it SAYS.
 */
export default async function publicRoutes(app: FastifyInstance) {
  /** Digest-only public proof lookup: file bytes and filenames stay in the browser. */
  app.get('/verify/:hash', async (request, reply) => {
    const { hash } = request.params as { hash: string };
    const digest = hash.toLowerCase().replace(/^0x/, '');
    if (!/^[a-f0-9]{64}$/.test(digest)) {
      audit({ actorId: null, actorLabel: 'public-verifier', action: 'public.verify',
        outcome: 'deny', ip: request.ip, detail: { status: 'invalid_digest' } });
      return reply.code(400).send(badRequest('a 64-character SHA-256 hex digest is required'));
    }
    return verdictFor(digest, request.ip);
  });

  function verdictFor(digest: string, ip: string) {
    // CASE guards json_extract: one malformed cache row must never turn a
    // public check into a 500 or a success. Try every candidate, not just the first.
    const candidates = all<{ id: string; subject_id: string }>(
      `SELECT id, subject_id FROM anchors
       WHERE CASE WHEN json_valid(payload) THEN json_extract(payload, '$.documentHash') END = ?`, digest,
    );
    let status: 'verified' | 'anchor_missing' | 'anchor_mismatch' = 'anchor_missing';
    let anchorRow: ReturnType<typeof verifyDocumentAnchor>['row'];
    for (const candidate of candidates) {
      const document = loadDocument(candidate.subject_id);
      if (!document || document.anchor_id !== candidate.id) { status = 'anchor_mismatch'; continue; }
      const check = verifyDocumentAnchor(document);
      if (check.status === 'verified' && check.documentHash === digest) {
        anchorRow = check.row;
        status = 'verified';
        break;
      }
      if (check.status === 'anchor_mismatch') status = 'anchor_mismatch';
    }

    audit({
      actorId: null, actorLabel: 'public-verifier', action: 'public.verify',
      outcome: anchorRow ? 'allow' : 'deny', ip,
      detail: { hash: digest, status, matched: Boolean(anchorRow) },
    });

    if (!anchorRow) {
      return {
        verdict: status === 'anchor_missing' ? 'NOT_FOUND' as const : 'NOT_VERIFIED' as const,
        status, algorithm: 'SHA-256', hash: digest,
        message: 'No valid ledger proof could be established for this fingerprint. Verification has failed closed.',
      };
    }

    // Existence and proof coordinates only, never content, case, subject or filename.
    // This proves the submitted digest was anchored, not that storage is intact now.
    return {
      verdict: 'VERIFIED' as const, status, algorithm: 'SHA-256', hash: digest,
      anchoredAt: anchorRow.created_at, chainId: anchorRow.chain_id, contract: anchorRow.contract,
      transactionRef: anchorRow.tx_ref, blockNumber: anchorRow.block_number,
      message: 'This fingerprint matches a validated document seal on the consortium ledger.',
      disclosure: 'Only proof metadata is disclosed. This does not inspect current document storage or disclose any case, party or content.',
    };
  }

  /** Verify a Merkle inclusion proof standalone - no server trust required. */
  app.post('/verify/audit-proof', async (request, reply) => {
    const proof = request.body as InclusionProof;
    if (!proof?.leaf || !proof.root || !Array.isArray(proof.path)) {
      return reply.code(400).send(badRequest('a full inclusion proof {leaf, root, path, leafIndex, treeSize} is required'));
    }
    const valid = verifyProof(proof);
    const anchorRow = get(
      "SELECT * FROM anchors WHERE kind = 'audit_batch' AND json_extract(payload, '$.merkleRoot') = ?", proof.root,
    );
    return {
      valid,
      rootAnchored: Boolean(anchorRow),
      anchor: anchorRow ?? null,
      message: valid
        ? 'The proof is arithmetically sound: this event is a member of the anchored batch and cannot have been inserted or back-dated afterwards.'
        : 'The proof does not reconstruct the stated root. It is invalid.',
    };
  });

  app.get('/ledger/summary', async () => {
    const head = get<{ number: number; block_hash: string; timestamp: string }>(
      'SELECT number, block_hash, timestamp FROM ledger_blocks ORDER BY number DESC LIMIT 1',
    );
    return {
      height: (head?.number ?? -1) + 1,
      headHash: head?.block_hash ?? null,
      lastBlockAt: head?.timestamp ?? null,
      anchors: get<{ n: number }>('SELECT COUNT(*) AS n FROM anchors')?.n ?? 0,
      note: 'Public summary. No case, document or party information is exposed here.',
    };
  });

  // ------------------------------------------------------- citizen portal --

  /**
   * Case status portal: the complainant checks progress with a reference number
   * and an OTP, without visiting the station.
   */
  app.post('/citizen/request-otp', async (request, reply) => {
    const { referenceNo } = (request.body ?? {}) as { referenceNo?: string };
    if (!referenceNo) return reply.code(400).send(badRequest('referenceNo is required'));
    const token = get<{ reference_no: string; phone: string }>(
      'SELECT reference_no, phone FROM citizen_tokens WHERE reference_no = ?', referenceNo,
    );
    if (!token) return reply.code(404).send({ error: 'not_found', message: 'No case matches that reference number.' });

    const code = makeOtp();
    run(
      'UPDATE citizen_tokens SET otp = ?, otp_expires = ?, otp_attempts = 0 WHERE reference_no = ?',
      code, new Date(Date.now() + 10 * 60_000).toISOString(), referenceNo,
    );
    return {
      sentTo: token.phone.replace(/\d(?=\d{4})/g, '×'),
      // Demo affordance: a real deployment sends this over SMS and never returns it.
      demoOtp: code,
      message: 'An OTP has been sent to the registered mobile number.',
    };
  });

  app.post('/citizen/status', async (request, reply) => {
    const { referenceNo, otp } = (request.body ?? {}) as { referenceNo?: string; otp?: string };
    const token = get<{ case_id: string; otp: string | null; otp_expires: string | null; otp_attempts: number }>(
      'SELECT case_id, otp, otp_expires, otp_attempts FROM citizen_tokens WHERE reference_no = ?', referenceNo ?? '',
    );
    if (!token || !token.otp) {
      return reply.code(401).send({ error: 'invalid_otp', message: 'Reference number or OTP is incorrect.' });
    }

    // A six-digit code on an unauthenticated endpoint is guessable in a few
    // hundred thousand requests. Burn the code after a handful of wrong tries so
    // the complainant has to ask for a new one and the attacker starts over.
    if (token.otp_attempts >= OTP_MAX_ATTEMPTS) {
      run("UPDATE citizen_tokens SET otp = NULL, otp_attempts = 0 WHERE reference_no = ?", referenceNo ?? '');
      audit({
        actorId: null, actorLabel: `citizen:${referenceNo}`, action: 'citizen.otp_locked',
        outcome: 'deny', resourceType: 'case', resourceId: token.case_id, caseId: token.case_id,
        reason: 'OTP retry limit exhausted', ip: request.ip,
      });
      return reply.code(429).send({
        error: 'otp_locked',
        message: 'Too many incorrect attempts. That code has been cancelled - request a new one.',
      });
    }

    if (token.otp_expires && new Date(token.otp_expires) < new Date()) {
      return reply.code(401).send({ error: 'otp_expired', message: 'That OTP has expired. Request a new one.' });
    }

    if (!sameOtp(token.otp, otp)) {
      run('UPDATE citizen_tokens SET otp_attempts = otp_attempts + 1 WHERE reference_no = ?', referenceNo ?? '');
      audit({
        actorId: null, actorLabel: `citizen:${referenceNo}`, action: 'citizen.otp_failed',
        outcome: 'deny', resourceType: 'case', resourceId: token.case_id, caseId: token.case_id,
        reason: 'incorrect OTP', ip: request.ip,
      });
      return reply.code(401).send({ error: 'invalid_otp', message: 'Reference number or OTP is incorrect.' });
    }

    // Correct: spend the code so it cannot be replayed.
    run('UPDATE citizen_tokens SET otp = NULL, otp_attempts = 0 WHERE reference_no = ?', referenceNo ?? '');

    const caseRow = get<{ id: string; case_number: string; status: string; registered_at: string; station: string; district: string; victim_pseudonym: string | null }>(
      'SELECT id, case_number, status, registered_at, station, district, victim_pseudonym FROM cases WHERE id = ?',
      token.case_id,
    );
    if (!caseRow) return reply.code(404).send({ error: 'not_found' });

    audit({
      actorId: null, actorLabel: `citizen:${referenceNo}`, action: 'citizen.status_check',
      outcome: 'allow', resourceType: 'case', resourceId: caseRow.id, caseId: caseRow.id, ip: request.ip,
    });

    const deadline = get<{ due_at: string; status: string }>(
      "SELECT due_at, status FROM deadlines WHERE case_id = ? AND kind = 'progress_intimation'", caseRow.id,
    );

    return {
      caseNumber: caseRow.case_number,
      status: caseRow.status,
      registeredAt: caseRow.registered_at,
      station: `${caseRow.station}, ${caseRow.district}`,
      // The citizen sees stage transitions, never investigative content.
      progress: all<{ sent_at: string; template: string; body: string; channel: string }>(
        'SELECT sent_at, template, body, channel FROM notifications WHERE case_id = ? ORDER BY sent_at DESC',
        caseRow.id,
      ),
      statutoryUpdate: deadline
        ? { dueAt: deadline.due_at, status: deadline.status, basis: 'BNSS s.193(3)(ii) - 90-day progress intimation [VERIFY]' }
        : null,
      note: 'This portal shows the stage of the investigation and statutory communications only. Investigative material is never exposed here.',
    };
  });

  app.get('/health', async () => ({ status: 'ok', time: now() }));
}
