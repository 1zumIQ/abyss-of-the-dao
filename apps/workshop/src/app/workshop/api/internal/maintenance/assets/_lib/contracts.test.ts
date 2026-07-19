import { describe, expect, it } from '@jest/globals';

import { workshopAssetMaintenanceSummarySchemaV1 } from './contracts';

const emptyExecution = {
  expiry: {
    batchesRun: 1,
    claimedCount: 0,
    completedCount: 0,
    failedCount: 0,
    hasMore: false,
  },
  garbageCollection: {
    batchesRun: 1,
    claimedCount: 0,
    completedCount: 0,
    failedCount: 0,
    hasMore: false,
  },
} as const;

describe('Workshop asset maintenance transport contract', () => {
  it('normalizes additive summary fields and rejects future versions', () => {
    const summary = {
      schemaVersion: 1 as const,
      data: {
        environment: 'preview' as const,
        local: emptyExecution,
        relayedPreview: null,
      },
    };
    expect(workshopAssetMaintenanceSummarySchemaV1.parse({
      ...summary,
      extension: true,
      data: { ...summary.data, extension: true },
    })).toEqual(summary);
    expect(workshopAssetMaintenanceSummarySchemaV1.safeParse({
      ...summary,
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
