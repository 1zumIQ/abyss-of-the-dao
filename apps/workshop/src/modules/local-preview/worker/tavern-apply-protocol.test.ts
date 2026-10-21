import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernApplyWorkerSchemaVersion,
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerResponseCodec,
  workshopTavernApplyWorkerErrorResponseSchemaV2,
} from './tavern-apply-protocol';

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
    expect(workshopTavernApplyWorkerErrorResponseSchemaV2.safeParse({
      ...base,
      code: 'plan-invalid',
      reason: 'builtin-regex-change-invalid',
    }).success).toBe(true);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV2.safeParse({
      ...base,
      code: 'plan-invalid',
    }).success).toBe(false);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV2.safeParse({
      ...base,
      code: 'not-ready',
      reason: 'proposal-plan-invalid',
    }).success).toBe(false);
  });
});


it('preserves cloned diagnostic causes in current v2 replies and rejects other builds', () => {
  const exception = new Error('Plan projection failed', { cause: new TypeError('Invalid entry shape') });
  const current = workshopTavernApplyWorkerResponseCodec.encode({
    source: 'daoyuan-workshop-tavern-apply-worker', type: 'error',
    requestId: 'request_0123456789', sessionRevision: 1,
    code: 'plan-invalid', reason: 'plan-contract-invalid', exception,
  });
  const decoded = workshopTavernApplyWorkerResponseCodec.decode(structuredClone(current));
  expect(current.schemaVersion).toBe(2);
  expect(decoded.data).toMatchObject({
    type: 'error', code: 'plan-invalid',
    exception: { message: exception.message, cause: { message: 'Invalid entry shape' } },
  });
  for (const schemaVersion of [1, 99]) {
    expect(workshopTavernApplyWorkerResponseCodec.safeDecode({ ...current, schemaVersion }).success).toBe(false);
  }
});
