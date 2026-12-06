import type { FastifyReply, FastifyRequest } from 'fastify';
import { hasScopedShare } from './services/scopedShares.ts';
import { verifyToken, loadUser, toSubject, type UserRow } from './auth.ts';
import { evaluate, type Action, type Decision, type Resource, type Subject } from './policy/engine.ts';
import { record as audit } from './services/audit.ts';
import { evaluateActor } from './services/anomaly.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserRow;
    subject?: Subject;
  }
}

export function authenticate(request: FastifyRequest, reply: FastifyReply): UserRow | null {
  const header = request.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  const claims = token ? verifyToken(token) : null;
  const user = claims ? loadUser(claims.sub) : undefined;
  if (!user) {
    reply.code(401).send({ error: 'unauthenticated', message: 'A valid session token is required.' });
    return null;
  }
  request.user = user;
  request.subject = toSubject(user);
  return user;
}

export type GuardOptions = {
  action: Action;
  resource: Resource;
  purposeCode?: string | null;
  breakGlass?: boolean;
  breakGlassJustification?: string;
  /** extra context stored on the audit event */
  detail?: Record<string, unknown>;
};

export type GuardResult = { allowed: true; decision: Decision } | { allowed: false; decision: Decision };

/**
 * Single choke point for access.
 *
 * Every read of a case or document goes through here: the policy engine decides,
 * the audit log records the decision either way (a denial is at least as
 * interesting as a grant), and the behavioural detector re-scores the actor.
 *
 * Denials are deliberately informative to the user about *why* - the rule id and
 * its description - because an access control nobody understands gets worked
 * around rather than followed.
 */
export function authorise(request: FastifyRequest, options: GuardOptions): GuardResult {
  const subject = request.subject!;
  let decision = evaluate({
    subject,
    resource: options.resource,
    action: options.action,
    environment: {
      purposeCode: options.purposeCode ?? null,
      hour: new Date().getHours(),
      ip: request.ip ?? null,
      breakGlass: options.breakGlass ?? false,
      breakGlassJustification: options.breakGlassJustification,
      sharedWith: hasScopedShare(subject.id, options.resource, options.action, options.purposeCode ?? null),
    },
  });

  // A policy may permit viewing while imposing read-only handling. Never
  // serve original bytes under that obligation, even with a broad legacy rule.
  if (decision.effect === 'permit' && options.action === 'document.download' && decision.obligations.includes('read-only')) {
    decision = { ...decision, effect: 'deny', ruleId: 'deny-read-only-download', reason: 'Read-only access does not permit original content download.' };
  }

  audit({
    actorId: subject.id,
    actorLabel: request.user!.full_name,
    action: options.action,
    outcome: decision.effect === 'permit' ? 'allow' : 'deny',
    resourceType: options.resource.type,
    resourceId: options.resource.id,
    caseId: options.resource.caseId ?? null,
    purposeCode: options.purposeCode ?? null,
    reason: decision.reason,
    ip: request.ip ?? null,
    detail: {
      ruleId: decision.ruleId,
      policyVersion: decision.policyVersion,
      policyHash: decision.policyHash,
      obligations: decision.obligations,
      breakGlass: options.breakGlass ?? false,
      ...options.detail,
    },
  });

  // Anomaly scoring runs on the same event stream the audit log writes to, so it
  // sees denials and grants alike.
  evaluateActor(subject.id);

  return decision.effect === 'permit' ? { allowed: true, decision } : { allowed: false, decision };
}

export function denyResponse(reply: FastifyReply, decision: Decision) {
  return reply.code(403).send({
    error: 'access_denied',
    ruleId: decision.ruleId,
    reason: decision.reason,
    policyVersion: decision.policyVersion,
    policyHash: decision.policyHash,
    message: 'This access was denied and the denial has been recorded in the audit trail.',
  });
}

/**
 * Attribution text for clients that choose to display it. This is metadata,
 * not a burned-in watermark and does not protect downloaded original bytes.
 */
export function watermark(user: UserRow, caseNumber: string): string {
  return `${user.full_name} · ${user.designation} · ${caseNumber} · ${new Date().toISOString()} · NyayaVault`;
}
