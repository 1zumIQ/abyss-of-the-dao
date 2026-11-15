import { describe, expect, it } from 'vitest';

import {
  decodeWorkshopTavernApplyWorkerRequest,
  decodeWorkshopTavernApplyWorkerResponse,
  encodeWorkshopTavernApplyWorkerRequest,
  encodeWorkshopTavernApplyWorkerResponse,
  workshopTavernApplyWorkerErrorResponseSchema,
} from './tavern-apply-protocol';
import { projectWorkshopWorkerException } from './worker-exception';

describe('Workshop Tavern apply Worker error contract', () => {
  const base = {
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'error',
    requestId: 'request_0123456789',
    sessionRevision: 1,
  } as const;

  it('round-trips a request and rejects unknown fields and wrapped messages', () => {
    const encoded = encodeWorkshopTavernApplyWorkerRequest({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'create-apply-plan',
      requestId: 'request_0123456789',
      snapshotId: 'snapshot_0123456789',
      sessionRevision: 1,
    });

    expect(decodeWorkshopTavernApplyWorkerRequest(structuredClone(encoded))).toEqual(encoded);
    expect(() => decodeWorkshopTavernApplyWorkerRequest({ ...encoded, extra: true })).toThrow();
    expect(() => decodeWorkshopTavernApplyWorkerRequest({ schemaVersion: 1, data: encoded })).toThrow();
  });

  it('requires one stable reason exactly for plan-invalid responses', () => {
    expect(workshopTavernApplyWorkerErrorResponseSchema.safeParse({
      ...base,
      code: 'plan-invalid',
      reason: 'builtin-regex-change-invalid',
    }).success).toBe(true);
    expect(workshopTavernApplyWorkerErrorResponseSchema.safeParse({
      ...base,
      code: 'plan-invalid',
    }).success).toBe(false);
    expect(workshopTavernApplyWorkerErrorResponseSchema.safeParse({
      ...base,
      code: 'not-ready',
      reason: 'proposal-plan-invalid',
    }).success).toBe(false);
  });
});


it('carries the failure ID and exception chain as text and rejects a cloned Error', () => {
  const exception = new Error('Plan projection failed', { cause: new TypeError('Invalid entry shape') });
  const failureId = '01890d57-02d8-4cc1-98a1-1234567890ab';
  const current = encodeWorkshopTavernApplyWorkerResponse({
    source: 'daoyuan-workshop-tavern-apply-worker', type: 'error',
    requestId: 'request_0123456789', sessionRevision: 1,
    code: 'plan-invalid', reason: 'plan-contract-invalid', failureId,
    exception: projectWorkshopWorkerException(exception),
  });
  const decoded = decodeWorkshopTavernApplyWorkerResponse(structuredClone(current));
  expect(decoded).toMatchObject({
    type: 'error', code: 'plan-invalid', failureId,
    exception: {
      name: 'Error', message: exception.message,
      causes: [{ name: 'TypeError', message: 'Invalid entry shape' }], omittedCauseCount: 0,
    },
  });
  expect(() => decodeWorkshopTavernApplyWorkerResponse({ ...current, extra: true })).toThrow();
  // A cloned Error is not the bounded exception text.
  expect(() => decodeWorkshopTavernApplyWorkerResponse({ ...current, exception })).toThrow();
});
