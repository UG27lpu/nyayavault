import { hashObject } from '../core/hash.ts';
import type { PolicySet } from './types.ts';

/**
 * Additional handling constraints, intersected with (never replacing) the
 * installed policy. Existing installations need not rewrite their policy history
 * to use exhibits. case.write covers register/update; custody.transfer covers
 * proposals and responses. Ownership/recipient checks are workflow invariants.
 */
export const EXHIBIT_POLICY: PolicySet = {
  version: 1,
  name: 'Physical exhibit handling constraints',
  rules: [
    {
      id: 'exhibit-requires-assignment', effect: 'deny',
      description: 'Physical exhibits require explicit case assignment, including for supervisors.',
      actions: ['case.read', 'case.write', 'custody.transfer'],
      when: [{ attr: 'resource.caseId', op: 'notAssigned' }],
    },
    {
      id: 'exhibit-requires-clearance', effect: 'deny',
      description: 'Exhibit metadata and handling require clearance for the case.',
      actions: ['case.read', 'case.write', 'custody.transfer'],
      when: [{ attr: 'subject.clearanceLevel', op: 'lt', value: '@resource.sensitivity' }],
    },
    {
      id: 'exhibit-assigned-read', effect: 'permit',
      description: 'Assigned case participants may inspect the exhibit register and history.',
      actions: ['case.read'],
      when: [{ attr: 'resource.caseId', op: 'assigned' }],
    },
    {
      id: 'exhibit-operational-handler', effect: 'permit',
      description: 'Only assigned operational handlers may register or handle physical exhibits.',
      actions: ['case.write', 'custody.transfer'],
      when: [
        { attr: 'resource.caseId', op: 'assigned' },
        { attr: 'subject.role', op: 'in', value: ['io', 'sho', 'supervisor', 'fsl', 'court', 'records'] },
        { attr: 'resource.assignmentRole', op: 'in', value: ['io', 'supervisor', 'fsl', 'court', 'records'] },
      ],
    },
  ],
};
export const EXHIBIT_POLICY_HASH = hashObject(EXHIBIT_POLICY);
