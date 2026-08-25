import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernApplyWorkerSchemaVersion,
  workshopTavernApplyWorkerRequestCodec,
  workshopTavernApplyWorkerErrorResponseSchemaV1,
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
    expect(workshopTavernApplyWorkerErrorResponseSchemaV1.safeParse({
      ...base,
      code: 'plan-invalid',
      reason: 'builtin-regex-change-invalid',
    }).success).toBe(true);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV1.safeParse({
      ...base,
      code: 'plan-invalid',
    }).success).toBe(false);
    expect(workshopTavernApplyWorkerErrorResponseSchemaV1.safeParse({
      ...base,
      code: 'not-ready',
      reason: 'proposal-plan-invalid',
    }).success).toBe(false);
  });
});
