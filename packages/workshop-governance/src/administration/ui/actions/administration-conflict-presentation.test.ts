import { describe, expect, it } from 'vitest';

import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { administrationConflictPresentation } from './administration-conflict-presentation';

describe('administrationConflictPresentation', () => {
  it.each([
    ['ADMIN_STATE_CONFLICT', 'publisher state changed'],
    ['LAST_ACTIVE_ADMIN', 'last active administrator'],
    ['MUTATION_ID_CONFLICT', 'Review it and submit again'],
    ['PACKAGE_STATE_CONFLICT', 'package state changed'],
    ['RELEASE_STATE_CONFLICT', 'version state changed'],
  ] as const)('branches stable 409 code %s', (code, message) => {
    expect(administrationConflictPresentation(
      new WorkshopMutationError('server message', 409, code),
    )).toMatchObject({ code, message: expect.stringContaining(message) });
  });

  it('does not conflate an unknown 409 or a known code on another status', () => {
    expect(administrationConflictPresentation(
      new WorkshopMutationError('unknown', 409, 'UNKNOWN_CONFLICT'),
    )).toBeNull();
    expect(administrationConflictPresentation(
      new WorkshopMutationError('wrong status', 503, 'ADMIN_STATE_CONFLICT'),
    )).toBeNull();
    expect(administrationConflictPresentation(
      new WorkshopMutationError('inherited property', 409, '__proto__'),
    )).toBeNull();
  });
});
