import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';

import {
  createWorkshopValidationManualRestartRequestService,
} from './manual-restart-request-service';

const ids = Object.freeze({
  source: '019b1022-8a8e-7a86-96e8-3d458ac37120',
  client: '019b1022-8a8e-7a86-96e8-3d458ac37121',
  successor: '019b1022-8a8e-7a86-96e8-3d458ac37122',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac37123',
});
const request = new Request(
  `https://example.test/workshop/api/review/validations/${ids.source}/attempts`,
);

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return {
    profileId: ids.profile,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles,
  };
}

describe('Workshop validation manual restart request service', () => {
  it('commits the audited successor before dispatching it', async () => {
    const events: string[] = [];
    const administration = {
      async registerManualRestart() {
        events.push('transaction:commit');
        return {
          value: {
            sourceValidationRunId: ids.source,
            validationRunId: ids.successor,
            action: 'successor_created',
          },
          changed: true,
          dispatch: true,
        };
      },
    };
    const dispatchValidationRun = vi.fn(async () => {
      events.push('workflow:start');
      throw new Error('provider detail must not escape');
    });
    const service = createWorkshopValidationManualRestartRequestService({
      identity: { readActor: async () => actor(['moderator']) },
      administration,
      dispatcher: { dispatchValidationRun },
      generateId: () => ids.successor,
    });

    await expect(service.restartValidation(request, {
      validationRunId: ids.source,
      clientRequestId: ids.client,
    })).resolves.toEqual({
      value: {
        sourceValidationRunId: ids.source,
        validationRunId: ids.successor,
        action: 'successor_created',
      },
      changed: true,
    });
    expect(events).toEqual(['transaction:commit', 'workflow:start']);
    expect(dispatchValidationRun).toHaveBeenCalledWith(ids.successor);
  });

  it('rejects ordinary publishers before resolving a reviewer-only run', async () => {
    const registerManualRestart = vi.fn();
    const service = createWorkshopValidationManualRestartRequestService({
      identity: { readActor: async () => actor([]) },
      administration: { registerManualRestart },
      dispatcher: { dispatchValidationRun: vi.fn() },
      generateId: () => ids.successor,
    });

    await expect(service.restartValidation(request, {
      validationRunId: ids.source,
      clientRequestId: ids.client,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(registerManualRestart).not.toHaveBeenCalled();
  });

  it('does not dispatch an idempotent audit replay', async () => {
    const dispatchValidationRun = vi.fn();
    const service = createWorkshopValidationManualRestartRequestService({
      identity: { readActor: async () => actor(['admin']) },
      administration: {
        async registerManualRestart() {
          return {
            value: {
              sourceValidationRunId: ids.source,
              validationRunId: ids.successor,
              action: 'successor_created',
            },
            changed: false,
            dispatch: false,
          };
        },
      },
      dispatcher: { dispatchValidationRun },
      generateId: () => ids.successor,
    });

    await expect(service.restartValidation(request, {
      validationRunId: ids.source,
      clientRequestId: ids.client,
    })).resolves.toMatchObject({ changed: false });
    expect(dispatchValidationRun).not.toHaveBeenCalled();
  });
});
