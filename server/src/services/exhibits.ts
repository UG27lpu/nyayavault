import type { FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import { loadUser, toSubject } from '../auth.ts';
import { all, get, run, tx, now, json } from '../db/index.ts';
import { id } from '../core/ids.ts';
import { hashObject } from '../core/hash.ts';
import { signMessage, CREDENTIAL_TYPE, SIGNATURE_SCHEME } from '../core/signing.ts';
import { authorise } from '../guard.ts';
import { evaluate, evaluateWith, PURPOSE_CODES, type Action } from '../policy/engine.ts';
import { EXHIBIT_POLICY, EXHIBIT_POLICY_HASH } from '../policy/exhibits.ts';
import { anchor } from '../ledger/index.ts';
import { record as audit } from './audit.ts';
import { loadCase, caseResource, type CaseRow } from '../routes/helpers.ts';

const text = z.string().trim().min(1);
const ref = text.max(160);
const seal = z.enum(['intact', 'broken', 'resealed', 'unsealed']);
const registration = z.object({
  caseId: ref, label: text.max(200), description: text.max(4000),
  tagType: z.enum(['qr', 'barcode', 'rfid', 'manual']).default('qr'),
  tagId: ref.optional(), location: text.max(500), sealStatus: seal.default('intact'),
}).strict();
const update = z.object({
  location: text.max(500).optional(), sealStatus: seal.optional(), reason: text.max(2000),
}).strict().refine((value) => value.location !== undefined || value.sealStatus !== undefined,
  'Provide location or sealStatus');
const proposal = z.object({ toUserId: ref, location: text.max(500), reason: text.max(2000) }).strict();
const response = z.object({ reason: text.max(2000) }).strict();
const purpose = text.refine((value) => Object.hasOwn(PURPOSE_CODES, value), 'Unknown purpose code');
const query = z.object({ caseId: ref.optional(), purpose: purpose.default('INVESTIGATION') }).strict();

export type ExhibitRow = {
  id: string; case_id: string; label: string; description: string; tag_type: string; tag_id: string;
  location: string; seal_status: string; custodian_id: string | null; created_at: string;
  updated_at: string | null; revision: number;
};
type TransferRow = {
  id: string; exhibit_id: string; from_user: string; to_user: string; reason: string;
  target_location: string; status: 'pending' | 'acknowledged' | 'rejected' | 'cancelled';
  requested_at: string; resolved_at: string | null; response_reason: string | null;
};
type EventRow = {
  id: string; exhibit_id: string; sequence: number; action: string; actor_id: string;
  transfer_id: string | null; snapshot: string; reason: string; previous_hash: string | null;
  event_hash: string; signature: string; created_at: string; anchor_id: string | null;
  anchor_status: 'pending' | 'anchored' | 'failed';
};
export type ExhibitOperation = 'list' | 'register' | 'read' | 'update' | 'transfer'
  | 'acknowledge' | 'reject' | 'cancel' | 'retry-anchor';
export class ExhibitError extends Error {
  constructor(public statusCode: number, public code: string, message: string,
    public detail: Record<string, unknown> = {}) { super(message); }
}
function fail(status: number, code: string, message: string, detail: Record<string, unknown> = {}): never {
  throw new ExhibitError(status, code, message, detail);
}

export function exhibitView(row: ExhibitRow) {
  return {
    id: row.id, caseId: row.case_id, label: row.label, description: row.description,
    tagType: row.tag_type, tagId: row.tag_id, location: row.location, sealStatus: row.seal_status,
    custodianId: row.custodian_id, revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
function transferView(row: TransferRow) {
  return {
    id: row.id, exhibitId: row.exhibit_id, fromUserId: row.from_user, toUserId: row.to_user,
    reason: row.reason, location: row.target_location, status: row.status,
    requestedAt: row.requested_at, resolvedAt: row.resolved_at, responseReason: row.response_reason,
  };
}
function eventView(row: EventRow) {
  return {
    id: row.id, exhibitId: row.exhibit_id, sequence: row.sequence, action: row.action,
    actorId: row.actor_id, transferId: row.transfer_id, snapshot: json(row.snapshot, {}),
    reason: row.reason, previousHash: row.previous_hash, eventHash: row.event_hash,
    signature: row.signature, credentialType: CREDENTIAL_TYPE, signatureScheme: SIGNATURE_SCHEME,
    createdAt: row.created_at, anchorId: row.anchor_id, anchorStatus: row.anchor_status,
  };
}

/**
 * All state decisions run synchronously in a DB transaction, with no await until
 * after commit. Custodian changes only in acknowledge. A signed event is also an
 * anchor outbox: failure never hides or rolls back a physical handoff, and the
 * same immutable proof can be retried without repeating that handoff.
 */
export class ExhibitService {
  private caseRow?: CaseRow;
  private exhibitId?: string;
  private purposeCode = 'INVESTIGATION';
  private operation: ExhibitOperation = 'read';
  constructor(private request: FastifyRequest) {}

  async execute(operation: ExhibitOperation, params: { exhibitId?: string; transferId?: string; eventId?: string },
    body: unknown, rawQuery: unknown) {
    this.operation = operation;
    try {
      // Reload identity and assignment rather than trusting cached request fields.
      const user = this.request.user && loadUser(this.request.user.id);
      if (!user) fail(401, 'unauthenticated', 'A valid active session is required');
      this.request.user = user;
      this.request.subject = toSubject(user);
      const parsedQuery = query.parse(rawQuery ?? {});
      this.purposeCode = parsedQuery.purpose;
      if (operation === 'list') {
        const caseId = ref.parse(parsedQuery.caseId);
        this.scope(caseId);
        this.authorise('case.read');
        return { exhibits: all<ExhibitRow>('SELECT * FROM exhibits WHERE case_id = ? ORDER BY created_at, id',
          this.caseRow!.id).map((row) => ({ ...exhibitView(row), pendingTransfer: this.pendingView(row.id) })) };
      }
      if (operation === 'register') return await this.register(body);
      const exhibit = this.loadExhibit(ref.parse(params.exhibitId));
      this.authorise(operation === 'read' ? 'case.read'
        : ['transfer', 'acknowledge', 'reject', 'cancel'].includes(operation) ? 'custody.transfer' : 'case.write');
      if (operation === 'read') return this.detail(exhibit);
      if (operation === 'retry-anchor') {
        this.requireCustodian(exhibit);
        const event = get<EventRow>('SELECT * FROM exhibit_events WHERE id = ? AND exhibit_id = ?',
          ref.parse(params.eventId), exhibit.id);
        if (!event) fail(404, 'not_found', 'Exhibit event not found');
        return { event: eventView(await this.anchorEvent(event)) };
      }
      // No async work inside tx: competing proposals/acknowledgements see the
      // committed state; the partial unique index also protects other writers.
      const event = tx(() => {
        const current = this.loadExhibit(exhibit.id);
        if (operation === 'update') return this.update(current, body);
        if (operation === 'transfer') return this.propose(current, body);
        return this.resolve(current, ref.parse(params.transferId), operation, body);
      });
      const anchored = await this.anchorEvent(event);
      return { ...this.detail(this.loadExhibit(exhibit.id)), event: eventView(anchored) };
    } catch (error) {
      const known = error instanceof ExhibitError ? error
        : error instanceof ZodError ? new ExhibitError(400, 'bad_request', error.issues.map((issue) => issue.message).join('; '))
        : new ExhibitError(500, 'exhibit_error', 'Exhibit operation failed');
      this.record(known.statusCode < 500 ? 'deny' : 'error', known.message, { code: known.code, ...known.detail });
      throw known;
    }
  }

  private record(outcome: 'allow' | 'deny' | 'error', reason: string, detail: Record<string, unknown> = {}) {
    audit({
      actorId: this.request.user?.id ?? null, actorLabel: this.request.user?.full_name ?? 'Unauthenticated',
      action: `exhibit.${this.operation}`, outcome, resourceType: 'exhibit',
      resourceId: this.exhibitId ?? this.caseRow?.id ?? null, caseId: this.caseRow?.id,
      purposeCode: this.purposeCode, reason, ip: this.request.ip, detail,
    });
  }

  private scope(caseId: string) {
    this.caseRow = loadCase(caseId);
    if (!this.caseRow) fail(404, 'not_found', 'Case not found');
  }
  private loadExhibit(exhibitId: string): ExhibitRow {
    this.exhibitId = exhibitId;
    const row = get<ExhibitRow>('SELECT * FROM exhibits WHERE id = ?', exhibitId);
    if (!row) return fail(404, 'not_found', 'Exhibit not found');
    this.scope(row.case_id);
    return row;
  }
  private resource(userId = this.request.user!.id) {
    const assignment = get<{ role: string }>(
      'SELECT role FROM case_assignments WHERE case_id = ? AND user_id = ?', this.caseRow!.id, userId,
    );
    return { ...caseResource(this.caseRow!), id: this.exhibitId ?? this.caseRow!.id, assignmentRole: assignment?.role };
  }
  private authorise(action: Action) {
    const resource = this.resource();
    const installed = authorise(this.request, { action, resource, purposeCode: this.purposeCode,
      detail: { operation: `exhibit.${this.operation}` } });
    if (!installed.allowed) fail(403, 'access_denied', installed.decision.reason);
    const decision = evaluateWith(EXHIBIT_POLICY, EXHIBIT_POLICY_HASH, {
      subject: this.request.subject!, resource, action,
      environment: { purposeCode: this.purposeCode, hour: new Date().getHours(), ip: this.request.ip,
        breakGlass: false, sharedWith: false },
    });
    this.record(decision.effect === 'permit' ? 'allow' : 'deny', decision.reason,
      { ruleId: decision.ruleId, policyVersion: decision.policyVersion, policyHash: decision.policyHash });
    if (decision.effect !== 'permit') fail(403, 'access_denied', decision.reason);
  }
  private requireCustodian(exhibit: ExhibitRow) {
    if (exhibit.custodian_id !== this.request.user!.id) {
      fail(403, 'not_custodian', 'Only the recorded current custodian may perform this operation');
    }
  }
  private pending(exhibitId: string) {
    return get<TransferRow>("SELECT * FROM exhibit_transfers WHERE exhibit_id = ? AND status = 'pending'", exhibitId);
  }
  private pendingView(exhibitId: string) {
    const transfer = this.pending(exhibitId);
    return transfer ? transferView(transfer) : null;
  }
  private requireAvailable(exhibit: ExhibitRow) {
    if (this.pending(exhibit.id)) fail(409, 'transfer_pending', 'Resolve the pending transfer before changing the item');
  }
  private checkRecipient(userId: string) {
    const user = loadUser(userId);
    if (!user) fail(400, 'invalid_recipient', 'Recipient must be an active assigned handler');
    const subject = toSubject(user);
    const request = {
      subject, resource: this.resource(userId), action: 'custody.transfer' as const,
      environment: { purposeCode: this.purposeCode, hour: new Date().getHours(), ip: this.request.ip,
        breakGlass: false, sharedWith: false },
    };
    // Evaluate both policies for the recipient too; no share can substitute for assignment.
    const installed = evaluate(request);
    const handling = evaluateWith(EXHIBIT_POLICY, EXHIBIT_POLICY_HASH, request);
    const allowed = installed.effect === 'permit' && handling.effect === 'permit';
    const detail = {
      recipientId: userId, installedRuleId: installed.ruleId, installedPolicyHash: installed.policyHash,
      handlingRuleId: handling.ruleId, handlingPolicyHash: handling.policyHash,
    };
    this.record(allowed ? 'allow' : 'deny', 'Recipient eligibility checked', detail);
    // Carry denial evidence past the transaction rollback to the failure audit.
    if (!allowed) fail(403, 'invalid_recipient', 'Recipient is not permitted to handle exhibits on this case', detail);
  }

  private async register(body: unknown) {
    const input = registration.parse(body);
    this.scope(input.caseId);
    this.authorise('case.write');
    const event = tx(() => {
      const tagId = input.tagId ?? id('TAG');
      if (get('SELECT id FROM exhibits WHERE tag_id = ?', tagId)) fail(409, 'duplicate_tag', 'Tag is already registered');
      const exhibitId = id('EXH');
      const timestamp = now();
      run(`INSERT INTO exhibits (id, case_id, label, description, tag_type, tag_id, location,
        seal_status, custodian_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      exhibitId, this.caseRow!.id, input.label, input.description, input.tagType, tagId, input.location,
      input.sealStatus, this.request.user!.id, timestamp, timestamp);
      return this.append(this.loadExhibit(exhibitId), 'registered', 'Physical item registered');
    });
    const anchored = await this.anchorEvent(event);
    return { exhibit: exhibitView(this.loadExhibit(event.exhibit_id)), event: eventView(anchored) };
  }
  private update(exhibit: ExhibitRow, body: unknown) {
    const input = update.parse(body);
    this.requireCustodian(exhibit);
    this.requireAvailable(exhibit);
    if ((input.location ?? exhibit.location) === exhibit.location && (input.sealStatus ?? exhibit.seal_status) === exhibit.seal_status) {
      fail(409, 'no_change', 'Location and seal state are unchanged');
    }
    run('UPDATE exhibits SET location = ?, seal_status = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      input.location ?? exhibit.location, input.sealStatus ?? exhibit.seal_status, now(), exhibit.id);
    return this.append(this.loadExhibit(exhibit.id), 'updated', input.reason);
  }
  private propose(exhibit: ExhibitRow, body: unknown) {
    const input = proposal.parse(body);
    this.requireCustodian(exhibit);
    this.requireAvailable(exhibit);
    if (input.toUserId === exhibit.custodian_id) fail(400, 'self_transfer', 'Recipient must differ from the current custodian');
    this.checkRecipient(input.toUserId);
    const transferId = id('XFR');
    run(`INSERT INTO exhibit_transfers (id, exhibit_id, from_user, to_user, reason, target_location, requested_at)
      VALUES (?,?,?,?,?,?,?)`, transferId, exhibit.id, exhibit.custodian_id, input.toUserId, input.reason, input.location, now());
    // Proposal deliberately leaves custodian AND current location unchanged.
    return this.append(exhibit, 'transfer_pending', input.reason, transferId);
  }
  private resolve(exhibit: ExhibitRow, transferId: string, operation: ExhibitOperation, body: unknown) {
    const input = response.parse(body);
    const transfer = get<TransferRow>('SELECT * FROM exhibit_transfers WHERE id = ? AND exhibit_id = ?', transferId, exhibit.id);
    if (!transfer) return fail(404, 'not_found', 'Transfer not found for this exhibit');
    if (transfer.status !== 'pending') fail(409, 'transfer_resolved', 'Transfer has already been resolved');
    if (transfer.from_user !== exhibit.custodian_id) fail(409, 'custodian_changed', 'Recorded custodian no longer matches the proposal');
    if (operation === 'cancel') this.requireCustodian(exhibit);
    else if (transfer.to_user !== this.request.user!.id) fail(403, 'not_recipient', 'Only the named recipient may respond');
    if (operation === 'acknowledge') this.checkRecipient(transfer.to_user);
    const status = operation === 'acknowledge' ? 'acknowledged' : operation === 'reject' ? 'rejected' : 'cancelled';
    const timestamp = now();
    run('UPDATE exhibit_transfers SET status = ?, resolved_at = ?, response_reason = ? WHERE id = ?',
      status, timestamp, input.reason, transfer.id);
    if (status === 'acknowledged') {
      run('UPDATE exhibits SET custodian_id = ?, location = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        transfer.to_user, transfer.target_location, timestamp, exhibit.id);
    }
    return this.append(this.loadExhibit(exhibit.id), `transfer_${status}`, input.reason, transfer.id);
  }
  private detail(exhibit: ExhibitRow) {
    return {
      exhibit: exhibitView(exhibit), pendingTransfer: this.pendingView(exhibit.id),
      transfers: all<TransferRow>('SELECT * FROM exhibit_transfers WHERE exhibit_id = ? ORDER BY requested_at, id', exhibit.id).map(transferView),
      events: all<EventRow>('SELECT * FROM exhibit_events WHERE exhibit_id = ? ORDER BY sequence', exhibit.id).map(eventView),
    };
  }

  private append(exhibit: ExhibitRow, action: string, reason: string, transferId: string | null = null): EventRow {
    const previous = get<EventRow>('SELECT * FROM exhibit_events WHERE exhibit_id = ? ORDER BY sequence DESC LIMIT 1', exhibit.id);
    const snapshot = { exhibit: exhibitView(exhibit), transfer: transferId
      ? transferView(get<TransferRow>('SELECT * FROM exhibit_transfers WHERE id = ?', transferId)!) : null };
    const statement = {
      id: id('EXE'), exhibitId: exhibit.id, sequence: (previous?.sequence ?? 0) + 1, action,
      actorId: this.request.user!.id, transferId, snapshot, reason, previousHash: previous?.event_hash ?? null, createdAt: now(),
    };
    // The generated event ID salts the commitment; raw tags, locations, case
    // references, names, reasons and actor IDs never enter the anchor payload.
    const eventHash = hashObject(statement);
    const signature = signMessage(`PRAMANA-EXHIBIT-V1|${eventHash}`, this.request.user!.private_key);
    run(`INSERT INTO exhibit_events (id, exhibit_id, sequence, action, actor_id, transfer_id, snapshot,
      reason, previous_hash, event_hash, signature, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    statement.id, exhibit.id, statement.sequence, action, statement.actorId, transferId, JSON.stringify(snapshot),
    reason, statement.previousHash, eventHash, signature, statement.createdAt);
    this.record('allow', 'Exhibit transition committed', { eventId: statement.id, eventHash, action, transferId });
    return get<EventRow>('SELECT * FROM exhibit_events WHERE id = ?', statement.id)!;
  }

  private async anchorEvent(event: EventRow): Promise<EventRow> {
    if (event.anchor_status === 'anchored') return event;
    try {
      const receipt = await anchor({
        kind: 'custody', contract: 'CustodyLedger', method: 'recordExhibitEvent', subjectId: event.id,
        payload: { eventHash: event.event_hash, previousHash: event.previous_hash ?? '',
          actionCode: event.action, sequence: event.sequence, recordedAt: event.created_at },
        submittedBy: 'exhibit-service',
      });
      run("UPDATE exhibit_events SET anchor_id = ?, anchor_status = 'anchored' WHERE id = ?", receipt.anchorId, event.id);
      this.record('allow', 'Exhibit proof anchored', { eventId: event.id, anchorId: receipt.anchorId });
    } catch {
      // Keep the signed event as a durable retry record. Do not expose ledger
      // error strings, which may include credentials or transport internals.
      run("UPDATE exhibit_events SET anchor_status = 'failed' WHERE id = ? AND anchor_id IS NULL", event.id);
      this.record('error', 'Exhibit transition retained; anchoring requires retry', { eventId: event.id });
    }
    return get<EventRow>('SELECT * FROM exhibit_events WHERE id = ?', event.id)!;
  }
}
