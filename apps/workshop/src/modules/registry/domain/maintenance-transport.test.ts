import { describe, expect, it } from 'vitest';

import {
  workshopRegistryMaintenanceSummaryCodec,
  workshopRegistryMaintenanceSummarySchemaV1,
} from './maintenance-transport';

const current = Object.freeze({
  schemaVersion: 1,
  data: {
    environment: 'preview',
    local: {
      initialDrain: { succeededCount: 2, recoveredCount: 1, hasMore: false },
      action: {
        kind: 'card_manifests_changed',
        requestId: '018f3000-0000-7000-8000-000000000001',
        generation: '42',
        recovery: 'recovered',
      },
    },
    relayedPreview: null,
  },
} as const);

describe('Workshop Registry maintenance v1 transport', () => {
  it('writes and decodes only the current v1 response lineage', () => {
    expect(workshopRegistryMaintenanceSummarySchemaV1.parse(current)).toEqual(current);
    expect(workshopRegistryMaintenanceSummaryCodec.encode(current.data)).toEqual(current);
  });

  it('rejects future versions and invalid v1 drain semantics', () => {
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      schemaVersion: 2,
    }).success).toBe(false);
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      data: {
        ...current.data,
        local: {
          ...current.data.local,
          initialDrain: { succeededCount: 1, recoveredCount: 2, hasMore: false },
        },
      },
    }).success).toBe(false);
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      data: {
        ...current.data,
        local: {
          ...current.data.local,
          initialDrain: { succeededCount: 3, recoveredCount: 0, hasMore: true },
        },
      },
    }).success).toBe(false);
  });

  it('rejects unknown fields at the current-only transport boundary', () => {
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      unexpectedRoot: true,
    }).success).toBe(false);
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      data: {
        ...current.data,
        unexpectedData: true,
      },
    }).success).toBe(false);
  });
});
