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
  it.each([
    {
      kind: 'read',
      respond: workshopConfigurationReadRetired,
      codec: workshopConfigurationReadRetirementResponseCodec,
      frozenBytes: '{"schemaVersion":1,"data":{"code":"CONFIGURATION_READS_RETIRED","message":"Server-side Workshop configurations are no longer available"}}',
      otherLineage: '{"schemaVersion":1,"data":{"code":"CONFIGURATION_WRITES_RETIRED","message":"Server-side Workshop configurations no longer accept changes"}}',
    },
    {
      kind: 'write',
      respond: workshopConfigurationWriteRetired,
      codec: workshopConfigurationWriteRetirementResponseCodec,
      frozenBytes: '{"schemaVersion":1,"data":{"code":"CONFIGURATION_WRITES_RETIRED","message":"Server-side Workshop configurations no longer accept changes"}}',
      otherLineage: '{"schemaVersion":1,"data":{"code":"CONFIGURATION_READS_RETIRED","message":"Server-side Workshop configurations are no longer available"}}',
    },
  ])('preserves the shipped $kind response and its versioned reader', async ({
    respond, codec, frozenBytes, otherLineage,
  }) => {
    const frozen = decodeFrozenBytes<
      ReturnType<typeof workshopConfigurationReadRetirementResponseCodec.decode>
      | ReturnType<typeof workshopConfigurationWriteRetirementResponseCodec.decode>
    >(codec, frozenBytes);
    const response = respond(enabledEnvironment);

    expect(response.status).toBe(410);
    expectPrivateNoStoreHeaders(response);
    await expect(response.json()).resolves.toEqual(frozen);
    expect(codec.decode({
      ...frozen,
      ignoredRoot: true,
      data: { ...frozen.data, ignoredData: true },
    })).toEqual(frozen);
    expect(codec.safeDecode({ ...frozen, schemaVersion: 2 }).success).toBe(false);
    expect(codec.safeDecode(JSON.parse(otherLineage)).success).toBe(false);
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
