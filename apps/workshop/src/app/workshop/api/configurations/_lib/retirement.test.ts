import { describe, expect, it } from 'vitest';

import {
  workshopConfigurationWriteRetired,
  workshopConfigurationWriteRetirementResponseCodec,
} from './retirement';

const enabledEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
});

describe('Workshop configuration write retirement response', () => {
  it('returns a stable versioned 410 response with private security headers', async () => {
    const response = workshopConfigurationWriteRetired(enabledEnvironment);

    expect(response.status).toBe(410);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(
      workshopConfigurationWriteRetirementResponseCodec.safeDecode(
        await response.json(),
      ),
    ).toEqual({
      success: true,
      data: {
        schemaVersion: 1,
        data: {
          code: 'CONFIGURATION_WRITES_RETIRED',
          message: 'Server-side Workshop configurations no longer accept changes',
        },
      },
    });
  });

  it('strips additive current fields and rejects unknown future versions', () => {
    expect(workshopConfigurationWriteRetirementResponseCodec.decode({
      schemaVersion: 1,
      ignoredRoot: true,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
        ignoredData: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
      },
    });
    expect(workshopConfigurationWriteRetirementResponseCodec.safeDecode({
      schemaVersion: 2,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
      },
    }).success).toBe(false);
  });

  it('continues to fail closed when the Workshop zone is disabled', async () => {
    const response = workshopConfigurationWriteRetired({
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'NOT_FOUND' },
    });
  });
});
