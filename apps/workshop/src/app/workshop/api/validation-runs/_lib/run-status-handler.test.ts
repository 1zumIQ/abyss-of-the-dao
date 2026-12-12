import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  WorkshopValidationError,
  type ValidationRunReadModelV1,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@daoyuan/validation/server/author-transport';

const mocks = vi.hoisted(() => ({
  readValidationRun: vi.fn(),
  withReadOnlyActor: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: {
    readActor: vi.fn(),
    withReadOnlyActor: mocks.withReadOnlyActor,
  },
}));

vi.mock('@/platform/validation/run-read', () => ({
  readCurrentWorkshopValidationRun: mocks.readValidationRun,
}));

import {
  expectPrivateNoStore,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { handleWorkshopValidationRunStatus } from './run-status-handler';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'read-only-transaction' });
const draftId = '01890d57-02d8-7cc1-98a1-123456789abd';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const queuedRun: ValidationRunReadModelV1 = {
  validationRunId,
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789abf',
  draftId,
  revision: 7,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: '2026-08-22.v1',
  staleReasons: [],
  isStale: false,
  status: 'queued',
  queuedAt: '2026-08-22T00:00:00.000Z',
  canSubmit: false,
};
const request = workshopRequest(
  `/workshop/api/validation-runs/${validationRunId}`,
);
const params = () => Promise.resolve({ runId: validationRunId });

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  mocks.readValidationRun.mockResolvedValue(queuedRun);
  mocks.withReadOnlyActor.mockImplementation(async (_request, callback) => ({
    actor,
    result: await callback(actor, transaction),
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Workshop Validation run status handler', () => {
  it('reads a run without requiring browser mutation metadata', async () => {
    const response = await handleWorkshopValidationRunStatus(request, params());

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorValidationRunTransport(queuedRun),
    });
    expect(mocks.readValidationRun).toHaveBeenCalledWith(
      actor,
      transaction,
      validationRunId,
    );
  });

  it('projects missing identity and inaccessible runs as not found', async () => {
    mocks.withReadOnlyActor.mockResolvedValueOnce(null);
    const unauthenticated = await handleWorkshopValidationRunStatus(request, params());

    mocks.readValidationRun.mockRejectedValueOnce(new WorkshopValidationError(
      'VALIDATION_RUN_NOT_FOUND',
      'The requested Workshop validation run does not exist',
    ));
    const inaccessible = await handleWorkshopValidationRunStatus(request, params());

    expect(unauthenticated.status).toBe(404);
    expect(inaccessible.status).toBe(404);
  });

  it('rejects invalid path and query input before the run query', async () => {
    const invalidPath = await handleWorkshopValidationRunStatus(
      request,
      Promise.resolve({ runId: 'not-a-v7', extra: 'value' }),
    );
    const invalidQuery = await handleWorkshopValidationRunStatus(
      new Request(`${request.url}?unexpected=1`),
      params(),
    );

    expect(invalidPath.status).toBe(404);
    expect(invalidQuery.status).toBe(400);
    expect(mocks.readValidationRun).not.toHaveBeenCalled();
  });
});
