import { describe, expect, it } from 'vitest';

import { workshopRegistryMaintenanceSummarySchemaV1 } from './maintenance-transport';

const current = Object.freeze({
  schemaVersion: 1,
  data: {
    environment: 'preview',
    local: {
      initialDrain: { succeededCount: 2, recoveredCount: 1 },
      action: {
        kind: 'card_manifests_changed',
        requestId: '018f3000-0000-7000-8000-000000000001',
        generation: '42',
        recovery: 'recovered',
      },
    },
    relayedPreview: null,
  },
});

describe('Workshop Registry maintenance V1 transport', () => {
  it('decodes the current independent response lineage', () => {
    expect(workshopRegistryMaintenanceSummarySchemaV1.parse(current)).toEqual(current);
  });

  it('rejects future versions and invalid drain accounting', () => {
    expect(workshopRegistryMaintenanceSummarySchemaV1.safeParse({
      ...current,
      schemaVersion: 2,
    }).success).toBe(false);
    expect(workshopRegistryMaintenanceSummarySchemaV1.safeParse({
      ...current,
      data: {
        ...current.data,
        local: {
          ...current.data.local,
          initialDrain: { succeededCount: 1, recoveredCount: 2 },
        },
      },
    }).success).toBe(false);
  });
});
