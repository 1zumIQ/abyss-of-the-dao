import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  decodeExternalAuthCapabilityRequest,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthCapabilityRequest,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenRequest,
} from './messages';

const attemptId = 'a'.repeat(32);
const bridgeId = 'b'.repeat(22);

describe('external embed Auth bridge contracts', () => {
  it('round-trips a capability request without a bridge ID or credential', () => {
    const request = encodeExternalAuthCapabilityRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'request-external-auth-capability',
    });

    expect(request).toEqual({
      schemaVersion: 2,
      data: {
        source: 'daoyuan-auth-frame',
        type: 'request-external-auth-capability',
      },
    });
    expect(decodeExternalAuthCapabilityRequest(request)).toEqual(request.data);
    expect(decodeExternalAuthHostCapability(request)).toBeNull();
    expect(decodeExternalAuthOpenRequest(request)).toBeNull();
    expect(decodeExternalAuthCapabilityRequest({
      ...request,
      extra: true,
      data: { ...request.data, extra: true },
    })).toEqual(request.data);
  });

  it.each([
    null,
    '{broken',
    { source: EXTERNAL_AUTH_FRAME_SOURCE, type: 'request-external-auth-capability' },
    { schemaVersion: 1, data: { source: EXTERNAL_AUTH_FRAME_SOURCE, type: 'request-external-auth-capability' } },
    { schemaVersion: 3, data: { source: EXTERNAL_AUTH_FRAME_SOURCE, type: 'request-external-auth-capability' } },
    { schemaVersion: 2, data: { type: 'request-external-auth-capability' } },
    { schemaVersion: 2, data: { source: EXTERNAL_AUTH_FRAME_SOURCE } },
    { schemaVersion: 2, data: { source: EXTERNAL_AUTH_HOST_SOURCE, type: 'request-external-auth-capability' } },
    { schemaVersion: 2, data: { source: EXTERNAL_AUTH_FRAME_SOURCE, type: 1 } },
  ])('rejects malformed or unsupported capability request %j', (value) => {
    expect(decodeExternalAuthCapabilityRequest(value)).toBeNull();
  });

  it('round-trips capability and open messages without secrets', () => {
    const capability = encodeExternalAuthHostCapability({
      source: EXTERNAL_AUTH_HOST_SOURCE,
      type: 'external-auth-capability',
      bridgeId,
    });
    const request = encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId,
      href: `https://daoyuan.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
    });

    expect(decodeExternalAuthHostCapability(capability)).toEqual(capability.data);
    expect(decodeExternalAuthOpenRequest(request)).toEqual(request.data);
    expect(JSON.stringify(request)).not.toContain('pollSecret');
  });

  it('fails closed for wrong direction, additions, and future versions', () => {
    const capability = encodeExternalAuthHostCapability({
      source: EXTERNAL_AUTH_HOST_SOURCE,
      type: 'external-auth-capability',
      bridgeId,
    });
    expect(decodeExternalAuthOpenRequest(capability)).toBeNull();
    expect(decodeExternalAuthHostCapability({
      ...capability,
      data: { ...capability.data, extra: true },
    })).toBeNull();
    expect(decodeExternalAuthHostCapability({
      ...capability,
      schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION + 1,
    })).toBeNull();
  });
});

describe('frozen external embed Auth v2 bytes', () => {
  it('pins the shipped bridge capability and open-request bytes', () => {
    expect(decodeFrozenBytes(
      { decode: decodeExternalAuthHostCapability },
      '{"schemaVersion":2,"data":{"source":"daoyuan-auth-host","type":"external-auth-capability","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb"}}',
    )).toEqual({
      source: EXTERNAL_AUTH_HOST_SOURCE,
      type: 'external-auth-capability',
      bridgeId,
    });

    expect(decodeFrozenBytes(
      { decode: decodeExternalAuthOpenRequest },
      '{"schemaVersion":2,"data":{"source":"daoyuan-auth-frame","type":"open-external-auth","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb","href":"https://daoyuan.example/api/auth/discord/start?surface=embed&mode=external"}}',
    )).toEqual({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId,
      href: 'https://daoyuan.example/api/auth/discord/start?surface=embed&mode=external',
    });
  });
});
