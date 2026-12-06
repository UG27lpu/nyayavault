import { all, json } from '../db/index.ts';
import { shareIsActive, type ShareRow } from './shares.ts';
import type { Action, Resource } from '../policy/types.ts';

export const SHARE_PERMISSIONS = ['read', 'comment', 'download'] as const;
export type SharePermission = typeof SHARE_PERMISSIONS[number];
export type ScopedShare = ShareRow & { scope: string };

/** No coercion or partial salvage: one malformed entry invalidates the grant. */
export function parseShareScope(value: unknown): SharePermission[] | null {
  if (!Array.isArray(value) || !value.includes('read') ||
      !value.every((p) => SHARE_PERMISSIONS.includes(p)) || new Set(value).size !== value.length) return null;
  return value;
}

export function shareDocumentIds(share: Pick<ShareRow, 'document_ids'>): string[] | null {
  const value = json<unknown>(share.document_ids, null);
  return Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim().length > 0)
    ? value : null;
}

/** Structural coverage is also used to list expired/revoked history safely. */
export function shareTargetsDocument(share: ShareRow, documentId: string, caseId: string): boolean {
  const ids = shareDocumentIds(share);
  return share.case_id === caseId && ids !== null && (ids.length === 0 || ids.includes(documentId));
}

export function shareAllows(
  share: ScopedShare, resource: Resource, action: Action, purpose: string | null, at = Date.now(),
): boolean {
  if (!resource.caseId || share.case_id !== resource.caseId || share.revoked_at !== null ||
      !shareIsActive(share, at) || share.purpose !== purpose) return false;
  const ids = shareDocumentIds(share);
  const scope = parseShareScope(json<unknown>(share.scope, null));
  if (!ids || !scope) return false;
  // A single-document grant must not expose the case's other records, entities,
  // timeline or victim vault through case.read.
  if (resource.type === 'case') return action === 'case.read' && ids.length === 0 && scope.includes('read');
  if (resource.type !== 'document' || (ids.length > 0 && !ids.includes(resource.id))) return false;
  const permission = action === 'document.read' ? 'read'
    : action === 'document.download' ? 'download'
    : action === 'document.comment' ? 'comment' : null;
  return permission !== null && scope.includes(permission);
}

/** Evaluate all candidates in JS: lexical SQL comparisons break offsets/ISO time. */
export function hasScopedShare(
  userId: string, resource: Resource, action: Action, purpose: string | null, at = Date.now(),
): boolean {
  if (!resource.caseId) return false;
  return all<ScopedShare>(
    'SELECT * FROM shares WHERE case_id = ? AND grantee_id = ? AND revoked_at IS NULL',
    resource.caseId, userId,
  ).some((share) => shareAllows(share, resource, action, purpose, at));
}

export function sharesForDocument(documentId: string, caseId: string, granteeId?: string): ScopedShare[] {
  return all<ScopedShare>(
    `SELECT * FROM shares WHERE case_id = ?${granteeId ? ' AND grantee_id = ?' : ''} ORDER BY created_at, id`,
    ...[caseId, ...(granteeId ? [granteeId] : [])],
  ).filter((share) => shareTargetsDocument(share, documentId, caseId));
}

export function shareView(share: ScopedShare) {
  return {
    shareId: share.id, documentIds: shareDocumentIds(share), granteeId: share.grantee_id,
    grantedBy: share.granted_by, purpose: share.purpose,
    scope: parseShareScope(json<unknown>(share.scope, null)),
    expiresAt: share.expires_at, revokedAt: share.revoked_at, createdAt: share.created_at,
    active: share.revoked_at === null && shareIsActive(share) &&
      parseShareScope(json<unknown>(share.scope, null)) !== null,
  };
}
