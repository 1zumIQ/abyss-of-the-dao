import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATION_UPGRADE_PLAN_BYTES,
  MAX_WORKSHOP_CONFIGURATION_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
  workshopConfigurationErrorResponseEnvelopeSchemaV1,
  workshopConfigurationListQueryDataSchemaV1,
  workshopConfigurationQuotaSchemaV1,
} from './contracts';

describe('Workshop configuration bounded transport contracts', () => {
  it('gives upgrade plans a separate intent, closure, and diff budget', () => {
    expect(MAX_WORKSHOP_CONFIGURATION_UPGRADE_PLAN_BYTES).toBeGreaterThanOrEqual(
      3 * MAX_WORKSHOP_CONFIGURATION_BYTES,
    );
  });

  it('applies list defaults and rejects out-of-range page sizes', () => {
    expect(workshopConfigurationListQueryDataSchemaV1.parse({})).toEqual({
      cursor: null,
      limit: DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
    });
    expect(workshopConfigurationListQueryDataSchemaV1.safeParse({ limit: 1 }).success)
      .toBe(true);
    expect(workshopConfigurationListQueryDataSchemaV1.safeParse({
      limit: MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
    }).success).toBe(true);
    expect(workshopConfigurationListQueryDataSchemaV1.safeParse({ limit: 0 }).success)
      .toBe(false);
    expect(workshopConfigurationListQueryDataSchemaV1.safeParse({
      limit: MAX_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE + 1,
    }).success).toBe(false);
  });

  it('requires quota exceeded state to match the owner-wide usage', () => {
    const boundary = {
      activeConfigurationCount: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
      persistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
      maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
      maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
      exceeded: false,
    } as const;
    expect(workshopConfigurationQuotaSchemaV1.safeParse(boundary).success).toBe(true);
    expect(workshopConfigurationQuotaSchemaV1.safeParse({
      ...boundary,
      activeConfigurationCount: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE + 1,
    }).success).toBe(false);
    expect(workshopConfigurationQuotaSchemaV1.safeParse({
      ...boundary,
      persistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES + 1,
      exceeded: true,
    }).success).toBe(true);
  });

  it('normalizes additive error fields and rejects future response versions', () => {
    const response = {
      schemaVersion: 1 as const,
      data: {
        code: 'INVALID_REQUEST' as const,
        message: 'Invalid request',
        issues: [],
      },
    };
    expect(workshopConfigurationErrorResponseEnvelopeSchemaV1.parse({
      ...response,
      extension: true,
      data: { ...response.data, extension: true },
    })).toEqual(response);
    expect(workshopConfigurationErrorResponseEnvelopeSchemaV1.safeParse({
      ...response,
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
