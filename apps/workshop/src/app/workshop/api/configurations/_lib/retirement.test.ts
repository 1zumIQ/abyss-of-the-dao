import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  workshopConfigurationReadRetired,
  workshopConfigurationReadRetiredHead,
  workshopConfigurationReadRetirementResponseCodec,
  workshopConfigurationWriteRetired,
  workshopConfigurationWriteRetirementResponseCodec,
} from './retirement';

const enabledEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
});

function expectPrivateNoStoreHeaders(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('x-robots-tag')).toBe(
    'noindex, nofollow, noarchive',
  );
}

describe('Workshop configuration retirement responses', () => {
  it('returns independent stable versioned 410 read and write responses', async () => {
    const readResponse = workshopConfigurationReadRetired(enabledEnvironment);
    const writeResponse = workshopConfigurationWriteRetired(enabledEnvironment);

    expect(readResponse.status).toBe(410);
    expect(writeResponse.status).toBe(410);
    expectPrivateNoStoreHeaders(readResponse);
    expectPrivateNoStoreHeaders(writeResponse);
    expect(
      workshopConfigurationWriteRetirementResponseCodec.safeDecode(
        await writeResponse.json(),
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
    expect(
      workshopConfigurationReadRetirementResponseCodec.safeDecode(
        await readResponse.json(),
      ),
    ).toEqual({
      success: true,
      data: {
        schemaVersion: 1,
        data: {
          code: 'CONFIGURATION_READS_RETIRED',
          message: 'Server-side Workshop configurations are no longer available',
        },
      },
    });
  });

  it('writes only current versions and rejects cross-lineage or future data', () => {
    expect(workshopConfigurationWriteRetirementResponseCodec.encode({
      code: 'CONFIGURATION_WRITES_RETIRED',
      message: 'Server-side Workshop configurations no longer accept changes',
    })).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
      },
    });
    expect(workshopConfigurationReadRetirementResponseCodec.encode({
      code: 'CONFIGURATION_READS_RETIRED',
      message: 'Server-side Workshop configurations are no longer available',
    })).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_READS_RETIRED',
        message: 'Server-side Workshop configurations are no longer available',
      },
    });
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
    expect(workshopConfigurationReadRetirementResponseCodec.decode({
      schemaVersion: 1,
      ignoredRoot: true,
      data: {
        code: 'CONFIGURATION_READS_RETIRED',
        message: 'Server-side Workshop configurations are no longer available',
        ignoredData: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_READS_RETIRED',
        message: 'Server-side Workshop configurations are no longer available',
      },
    });
    for (const codec of [
      workshopConfigurationReadRetirementResponseCodec,
      workshopConfigurationWriteRetirementResponseCodec,
    ]) {
      expect(codec.safeDecode({ schemaVersion: 2, data: {} }).success).toBe(false);
    }
    expect(workshopConfigurationReadRetirementResponseCodec.safeDecode({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
      },
    }).success).toBe(false);
    expect(workshopConfigurationWriteRetirementResponseCodec.safeDecode({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_READS_RETIRED',
        message: 'Server-side Workshop configurations are no longer available',
      },
    }).success).toBe(false);
  });

  it('reads the shipped frozen v1 retirement bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 writer; the retirement codecs are
    // single-version, so each fixture pins the current reader against those bytes.
    expect(decodeFrozenBytes(
      workshopConfigurationWriteRetirementResponseCodec,
      '{"schemaVersion":1,"data":{"code":"CONFIGURATION_WRITES_RETIRED","message":"Server-side Workshop configurations no longer accept changes"}}',
    )).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_WRITES_RETIRED',
        message: 'Server-side Workshop configurations no longer accept changes',
      },
    });
    expect(decodeFrozenBytes(
      workshopConfigurationReadRetirementResponseCodec,
      '{"schemaVersion":1,"data":{"code":"CONFIGURATION_READS_RETIRED","message":"Server-side Workshop configurations are no longer available"}}',
    )).toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_READS_RETIRED',
        message: 'Server-side Workshop configurations are no longer available',
      },
    });
  });

  it('returns a bodyless HEAD with the exact GET status and headers', async () => {
    const getResponse = workshopConfigurationReadRetired(enabledEnvironment);
    const head = workshopConfigurationReadRetiredHead(enabledEnvironment);

    expect(head.status).toBe(getResponse.status);
    expect([...head.headers]).toEqual([...getResponse.headers]);
    expect(head.body).toBeNull();
    await expect(head.text()).resolves.toBe('');
  });

  it('continues to fail closed when the Workshop zone is disabled', async () => {
    const environment = {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
    };

    for (const response of [
      workshopConfigurationReadRetired(environment),
      workshopConfigurationWriteRetired(environment),
    ]) {
      expect(response.status).toBe(404);
      expectPrivateNoStoreHeaders(response);
      await expect(response.json()).resolves.toEqual({
        schemaVersion: 1,
        data: {
          code: 'NOT_FOUND',
          message: 'The requested Workshop configuration endpoint does not exist',
          issues: [],
        },
      });
    }

    const head = workshopConfigurationReadRetiredHead(environment);
    expect(head.status).toBe(404);
    expectPrivateNoStoreHeaders(head);
    expect(head.body).toBeNull();
  });
});
