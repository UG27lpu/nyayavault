import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { get, run, tx, now } from '../db/index.ts';
import { id } from '../core/ids.ts';
import { loadUser } from '../auth.ts';
import { authorise, denyResponse } from '../guard.ts';
import { loadDocument } from '../services/documents.ts';
import { record as audit } from '../services/audit.ts';
import { anchor } from '../ledger/index.ts';
import { PURPOSE_CODES } from '../policy/types.ts';
import {
  parseShareScope, shareDocumentIds, shareTargetsDocument, sharesForDocument, shareView,
  type ScopedShare,
} from '../services/scopedShares.ts';
import { loadCase, documentResource, badRequest } from './helpers.ts';

const grantBody = z.object({
  granteeId: z.string().trim().min(1).max(128),
  purpose: z.string().refine((v) => Object.hasOwn(PURPOSE_CODES, v), 'a controlled purpose code is required'),
  scope: z.array(z.string()).default(['read']).refine((v) => parseShareScope(v) !== null, 'invalid share scope'),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  days: z.number().finite().positive().max(365).optional(),
}).strict().refine((v) => !(v.expiresAt && v.days !== undefined), 'choose expiresAt or days, not both');

function log(request: FastifyRequest, documentId: string, action: string, outcome: 'allow' | 'deny' | 'error', detail: Record<string, unknown>, caseId?: string) {
  return audit({
    actorId: request.user!.id, actorLabel: request.user!.full_name, action, outcome,
    resourceType: 'document', resourceId: documentId, caseId, purposeCode: 'DISCLOSURE',
    ip: request.ip, detail,
  });
}

/** Commit only a randomized audit leaf, never free text, scope or recipient data. */
async function anchorEvent(request: FastifyRequest, eventId: string, operation: 'SHARE_GRANT' | 'SHARE_REVOKE') {
  try {
    const event = get<{ leaf_hash: string }>('SELECT leaf_hash FROM audit_events WHERE id = ?', eventId)!;
    const receipt = await anchor({
      kind: 'policy', contract: 'AccessPolicyRegistry', method: 'anchor', subjectId: eventId,
      payload: { eventHash: event.leaf_hash, operation }, submittedBy: request.user!.id,
    });
    return { auditEventId: eventId, anchorId: receipt.anchorId, anchorStatus: 'anchored' as const };
  } catch {
    // The durable mutation + audit already committed. Do not turn a revoke into
    // a rollback or a misleading 500 because a remote ledger is unavailable.
    // The same event remains eligible for scheduled audit-batch anchoring.
    request.log.warn({ auditEventId: eventId }, 'share proof pending audit-batch anchoring');
    return { auditEventId: eventId, anchorId: null, anchorStatus: 'pending' as const };
  }
}

/** Registered inside documentRoutes: inherits its authentication hook. */
export function registerDocumentShares(app: FastifyInstance) {
  for (const path of ['/:documentId/shares', '/:documentId/share']) {
    app.post(path, async (request, reply) => {
      const { documentId } = request.params as { documentId: string };
      const document = loadDocument(documentId);
      if (!document) {
        log(request, documentId, 'document.share', 'deny', { reason: 'not_found' });
        return reply.code(404).send({ error: 'not_found' });
      }
      const resource = documentResource(document, loadCase(document.case_id)!);
      const read = authorise(request, { action: 'document.read', resource, purposeCode: 'DISCLOSURE' });
      if (!read.allowed) return denyResponse(reply, read.decision);
      const check = authorise(request, { action: 'document.share', resource, purposeCode: 'DISCLOSURE', detail: { operation: 'grant' } });
      if (!check.allowed) return denyResponse(reply, check.decision);
      const parsed = grantBody.safeParse(request.body);
      const expires = parsed.success ? Date.parse(parsed.data.expiresAt ?? new Date(Date.now() + (parsed.data.days ?? 30) * 86_400_000).toISOString()) : NaN;
      if (!parsed.success || !Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + 365 * 86_400_000) {
        log(request, documentId, 'document.share', 'deny', { reason: 'invalid_scope_or_expiry' }, document.case_id);
        return reply.code(400).send(badRequest('granteeId, controlled purpose, valid scope and future expiry (maximum 365 days) are required'));
      }
      const { granteeId, purpose, scope } = parsed.data;
      if (!loadUser(granteeId) || granteeId === request.user!.id) {
        log(request, documentId, 'document.share', 'deny', { reason: 'invalid_grantee' }, document.case_id);
        return reply.code(400).send(badRequest('grantee must be another active user'));
      }
      // Delegation cannot confer a capability the manager cannot exercise.
      for (const permission of ['comment', 'download'] as const) {
        if (!scope.includes(permission)) continue;
        const capability = authorise(request, {
          action: permission === 'download' ? 'document.download' : 'document.comment',
          resource, purposeCode: 'DISCLOSURE', detail: { operation: 'delegate_capability' },
        });
        if (!capability.allowed) return denyResponse(reply, capability.decision);
      }
      const share: ScopedShare = {
        id: id('SHA'), case_id: document.case_id, document_ids: JSON.stringify([documentId]),
        grantee_id: granteeId, purpose, granted_by: request.user!.id, scope: JSON.stringify(scope),
        expires_at: new Date(expires).toISOString(), revoked_at: null, created_at: now(),
      };
      const eventId = tx(() => {
        run(`INSERT INTO shares (id, case_id, document_ids, grantee_id, purpose, granted_by, scope, expires_at, created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`, share.id, share.case_id, share.document_ids, granteeId, purpose,
        share.granted_by, share.scope, share.expires_at, share.created_at);
        return log(request, documentId, 'document.share.granted', 'allow', { shareId: share.id, granteeId, purpose, scope, expiresAt: share.expires_at }, document.case_id);
      });
      return reply.code(201).send({ ...shareView(share), ...await anchorEvent(request, eventId, 'SHARE_GRANT') });
    });

    app.get(path, async (request, reply) => {
      const { documentId } = request.params as { documentId: string };
      const purposeCode = (request.query as { purpose?: string }).purpose ?? 'DISCLOSURE';
      const document = loadDocument(documentId);
      if (!document) {
        log(request, documentId, 'document.share.list', 'deny', { reason: 'not_found' });
        return reply.code(404).send({ error: 'not_found' });
      }
      const resource = documentResource(document, loadCase(document.case_id)!);
      const read = authorise(request, { action: 'document.read', resource, purposeCode, detail: { operation: 'list_shares' } });
      if (!read.allowed) return denyResponse(reply, read.decision);
      // A read grant is not management authority. A denied management check is
      // audited even when the caller may still inspect their own grant history.
      const manage = authorise(request, { action: 'document.share', resource, purposeCode: 'DISCLOSURE', detail: { operation: 'list_all_shares' } });
      const shares = sharesForDocument(documentId, document.case_id, manage.allowed ? undefined : request.user!.id);
      log(request, documentId, 'document.share.list', 'allow', { count: shares.length, ownOnly: !manage.allowed }, document.case_id);
      return { shares: shares.map(shareView), canManage: manage.allowed };
    });

    app.delete(`${path}/:shareId`, async (request, reply) => {
      const { documentId, shareId } = request.params as { documentId: string; shareId: string };
      const document = loadDocument(documentId);
      if (!document) {
        log(request, documentId, 'document.share.revoke', 'deny', { reason: 'not_found' });
        return reply.code(404).send({ error: 'not_found' });
      }
      const resource = documentResource(document, loadCase(document.case_id)!);
      const read = authorise(request, { action: 'document.read', resource, purposeCode: 'DISCLOSURE' });
      if (!read.allowed) return denyResponse(reply, read.decision);
      const check = authorise(request, {
        action: 'document.share', resource,
        purposeCode: 'DISCLOSURE', detail: { operation: 'revoke', shareId },
      });
      if (!check.allowed) return denyResponse(reply, check.decision);
      const share = get<ScopedShare>('SELECT * FROM shares WHERE id = ?', shareId);
      if (!share || !shareTargetsDocument(share, documentId, document.case_id)) {
        log(request, documentId, 'document.share.revoke', 'deny', { shareId, reason: 'not_found' }, document.case_id);
        return reply.code(404).send({ error: 'not_found' });
      }
      const ids = shareDocumentIds(share)!;
      if (ids.length !== 1) {
        log(request, documentId, 'document.share.revoke', 'deny', { shareId, reason: 'case_wide_management_required' }, document.case_id);
        return reply.code(409).send(badRequest('multi-document/whole-case grants require case-wide management'));
      }
      const eventId = tx(() => {
        run('UPDATE shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', now(), shareId);
        return log(request, documentId, 'document.share.revoked', 'allow', { shareId, alreadyRevoked: share.revoked_at !== null }, document.case_id);
      });
      return { ...shareView(get<ScopedShare>('SELECT * FROM shares WHERE id = ?', shareId)!), ...await anchorEvent(request, eventId, 'SHARE_REVOKE') };
    });
  }
}
