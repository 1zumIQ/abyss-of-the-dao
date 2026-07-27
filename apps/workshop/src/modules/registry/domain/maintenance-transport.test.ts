import { describe, expect, it } from 'vitest';

import {
  workshopRegistryMaintenanceSummaryCodec,
  workshopRegistryMaintenanceSummarySchemaV2,
} from './maintenance-transport';

const current = Object.freeze({
  schemaVersion: 2,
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

describe('Workshop Registry maintenance V2 transport', () => {
  it('writes and decodes only the current V2 response lineage', () => {
    expect(workshopRegistryMaintenanceSummarySchemaV2.parse(current)).toEqual(current);
    expect(workshopRegistryMaintenanceSummaryCodec.encode(current.data)).toEqual(current);
  });

  it('migrates the historical V1 response explicitly', () => {
    expect(workshopRegistryMaintenanceSummaryCodec.decode({
      schemaVersion: 1,
      data: {
        environment: 'production',
        local: {
          initialDrain: { succeededCount: 2, recoveredCount: 1 },
          action: { kind: 'none', reason: 'descriptor_fresh' },
        },
        relayedPreview: {
          initialDrain: { succeededCount: 4, recoveredCount: 0 },
          action: { kind: 'none', reason: 'current' },
        },
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        environment: 'production',
        local: {
          initialDrain: { succeededCount: 2, recoveredCount: 1, hasMore: false },
          action: { kind: 'none', reason: 'descriptor_fresh' },
        },
        relayedPreview: {
          initialDrain: { succeededCount: 4, recoveredCount: 0, hasMore: true },
          action: { kind: 'none', reason: 'current' },
        },
      },
    });
  });

  it('rejects future versions and invalid V2 drain semantics', () => {
    expect(workshopRegistryMaintenanceSummaryCodec.safeDecode({
      ...current,
      schemaVersion: 3,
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
});
