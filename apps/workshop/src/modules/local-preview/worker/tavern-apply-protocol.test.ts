import { describe, expect, it } from 'vitest';

import {
  workshopTavernApplyWorkerErrorResponseSchemaV1,
} from './tavern-apply-protocol';

describe('Workshop Tavern apply Worker error contract', () => {
  const base = {
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'error',
    requestId: 'request_0123456789',
    sessionRevision: 1,
  } as const;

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
