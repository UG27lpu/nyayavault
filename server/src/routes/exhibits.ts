import type { FastifyInstance } from 'fastify';
import { authenticate } from '../guard.ts';
import { record as audit } from '../services/audit.ts';
import { ExhibitService, ExhibitError, type ExhibitOperation } from '../services/exhibits.ts';

export default async function exhibitRoutes(app: FastifyInstance) {
  // onRequest also protects requests with malformed bodies, before parsing.
  app.addHook('onRequest', async (request, reply) => {
    if (!authenticate(request, reply)) {
      audit({ actorId: null, actorLabel: 'Unauthenticated', action: 'exhibit.authenticate',
        outcome: 'deny', resourceType: 'exhibit', reason: 'A valid active session is required', ip: request.ip });
    }
  });
  app.addHook('onError', async (request, _reply, error) => {
    audit({ actorId: request.user?.id ?? null, actorLabel: request.user?.full_name ?? 'Unauthenticated',
      action: 'exhibit.request', outcome: 'error', resourceType: 'exhibit',
      reason: 'Request parsing or processing failed', detail: { statusCode: error.statusCode ?? 500 }, ip: request.ip });
  });

  const route = (method: 'GET' | 'POST' | 'PATCH', url: string, operation: ExhibitOperation) => {
    app.route({ method, url, handler: async (request, reply) => {
      try {
        const result = await new ExhibitService(request).execute(operation,
          request.params as { exhibitId?: string; transferId?: string; eventId?: string }, request.body, request.query);
        return reply.code(operation === 'register' || operation === 'transfer' ? 201 : 200).send(result);
      } catch (error) {
        if (!(error instanceof ExhibitError)) throw error;
        return reply.code(error.statusCode).send({ error: error.code, message: error.message });
      }
    } });
  };

  route('GET', '/', 'list'); // requires caseId; no global inventory disclosure
  route('POST', '/', 'register'); // custodian is always the authenticated actor
  route('GET', '/:exhibitId', 'read');
  route('PATCH', '/:exhibitId', 'update'); // location/seal only, with a reason
  route('POST', '/:exhibitId/transfers', 'transfer');
  route('POST', '/:exhibitId/transfers/:transferId/acknowledge', 'acknowledge');
  route('POST', '/:exhibitId/transfers/:transferId/reject', 'reject');
  route('POST', '/:exhibitId/transfers/:transferId/cancel', 'cancel');
  route('POST', '/:exhibitId/events/:eventId/anchor', 'retry-anchor');
}
