import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernApplyWorkerSchemaVersion,
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerResponseCodec,
  workshopTavernApplyWorkerErrorResponseSchemaV3,
} from './tavern-apply-protocol';
import { projectWorkshopWorkerException } from './worker-exception';

describe('Workshop Tavern apply Worker error contract', () => {
  const base = {
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'error',
    requestId: 'request_0123456789',
    sessionRevision: 1,
  } as const;

  it('round-trips only the current v1 Worker envelope', () => {
    const encoded = workshopTavernApplyWorkerRequestCodec.encode({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'create-apply-plan',
      requestId: 'request_0123456789',
      snapshotId: 'snapshot_0123456789',
      sessionRevision: 1,
    });

    expect(WorkshopTavernApplyWorkerSchemaVersion).toBe(1);
    expect(workshopTavernApplyWorkerRequestCodec.decode(encoded)).toEqual(encoded);
    expect(workshopTavernApplyWorkerRequestCodec.safeDecode({
      ...encoded,
      schemaVersion: 3,
    }).success).toBe(false);
    expect(workshopTavernApplyWorkerRequestCodec.safeDecode({
      ...encoded,
      schemaVersion: 99,
    }).success).toBe(false);
  });

  it('requires one stable reason exactly for plan-invalid responses', () => {
    expect(workshopTavernApplyWorkerErrorResponseSchemaV3.safeParse({
      ...base,
      code: 'plan-invalid',
      reason: 'builtin-regex-change-invalid',
    }).success).toBe(true);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV3.safeParse({
      ...base,
      code: 'plan-invalid',
    }).success).toBe(false);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV3.safeParse({
      ...base,
      code: 'not-ready',
      reason: 'proposal-plan-invalid',
    }).success).toBe(false);
  });
});


it('carries the failure ID and exception chain in current v3 replies and rejects other builds', () => {
  const exception = new Error('Plan projection failed', { cause: new TypeError('Invalid entry shape') });
  const failureId = '01890d57-02d8-4cc1-98a1-1234567890ab';
  const current = workshopTavernApplyWorkerResponseCodec.encode({
    source: 'daoyuan-workshop-tavern-apply-worker', type: 'error',
    requestId: 'request_0123456789', sessionRevision: 1,
    code: 'plan-invalid', reason: 'plan-contract-invalid', failureId,
    exception: projectWorkshopWorkerException(exception),
  });
  const decoded = workshopTavernApplyWorkerResponseCodec.decode(structuredClone(current));
  expect(current.schemaVersion).toBe(3);
  expect(decoded.data).toMatchObject({
    type: 'error', code: 'plan-invalid', failureId,
    exception: {
      name: 'Error', message: exception.message,
      causes: [{ name: 'TypeError', message: 'Invalid entry shape' }], omittedCauseCount: 0,
    },
  });
  for (const schemaVersion of [2, 99]) {
    expect(workshopTavernApplyWorkerResponseCodec.safeDecode({ ...current, schemaVersion }).success).toBe(false);
  }
  // A v2 reply's cloned Error is not this version's exception.
  expect(workshopTavernApplyWorkerResponseCodec.safeDecode({
    ...current, data: { ...current.data, exception },
  }).success).toBe(false);
});
