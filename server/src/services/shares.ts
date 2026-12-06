import { all, json, now } from '../db/index.ts';
import type { Resource } from '../policy/types.ts';

export type ShareRow = {
  id: string; case_id: string; document_ids: string; grantee_id: string;
  purpose: string; granted_by: string; expires_at: string; revoked_at: string | null; created_at: string;
};

/** Compare instants, not SQLite's space-separated datetime against ISO strings. */
export function shareIsActive(share: Pick<ShareRow, 'expires_at' | 'revoked_at'>, at = Date.now()): boolean {
  return !share.revoked_at && Number.isFinite(Date.parse(share.expires_at)) && Date.parse(share.expires_at) > at;
}

export function shareCoversResource(share: ShareRow, resource: Resource, at = Date.now()): boolean {
  if (share.case_id !== resource.caseId || !shareIsActive(share, at)) return false;
  if (resource.type !== 'document') return true;
  // Malformed scope must fail closed, never become a whole-case grant.
  const scoped = json<unknown>(share.document_ids, null);
  return Array.isArray(scoped) && (scoped.length === 0 || scoped.includes(resource.id));
}

export function hasActiveShare(userId: string, resource: Resource): boolean {
  if (!resource.caseId) return false;
  const shares = all<ShareRow>(
    'SELECT * FROM shares WHERE case_id = ? AND grantee_id = ? AND revoked_at IS NULL AND expires_at > ?',
    resource.caseId, userId, now(),
  );
  return shares.some((share) => shareCoversResource(share, resource));
}
