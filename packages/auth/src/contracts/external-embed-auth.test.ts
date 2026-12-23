import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  decodeExternalAuthAttemptCreateRequest,
  externalAuthAttemptCreateResponseCodec,
  decodeExternalAuthAttemptResultRequest,
  externalAuthAttemptResultResponseCodec,
  decodeExternalAuthCapabilityRequest,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthCapabilityRequest,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenRequest,
  isExternalAuthEmbedReturnTo,
} from './external-embed-auth';
import { DAOYUAN_WIKI_LEGAL_VERSION } from './legal';

const attemptId = 'a'.repeat(32);
const pollSecret = 's'.repeat(43);
const bridgeId = 'b'.repeat(22);

describe('external embed Auth HTTP contracts', () => {
  it.each([
    '/embed/v52/characters/example?tab=profile#detail',
    '/workshop',
    '/workshop/drafts/active?tab=assets#entry',
  ])('accepts the canonical external-auth return path %s', (returnTo) => {
    expect(isExternalAuthEmbedReturnTo(returnTo)).toBe(true);
  });

  it.each([
    '/embed',
    '/workshops',
    '/workshop-evil',
    '/workshop/../api/auth/session',
    '/workshop\\settings',
    '//wiki.example/workshop',
    'https://wiki.example/workshop',
  ])('rejects the external-auth return path %s', (returnTo) => {
    expect(isExternalAuthEmbedReturnTo(returnTo)).toBe(false);
  });

  it('round-trips only current strict envelopes', () => {
    const createRequest = encodeExternalAuthAttemptCreateRequest({
      returnTo: '/embed/v52/characters/example?tab=profile#detail',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const createResponse = encodeExternalAuthAttemptCreateResponse({
      attemptId,
      pollSecret,
      expiresAt: '2026-07-21T08:05:00.000Z',
      startUrl: `https://daoyuan.example/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
    });
    const resultRequest = encodeExternalAuthAttemptResultRequest({ attemptId, pollSecret });
    const resultResponse = encodeExternalAuthAttemptResultResponse({ status: 'succeeded' });

    expect(decodeExternalAuthAttemptCreateRequest(createRequest)).toEqual(createRequest.data);
    expect(externalAuthAttemptCreateResponseCodec.decode(createResponse).data).toEqual(createResponse.data);
    expect(decodeExternalAuthAttemptResultRequest(resultRequest)).toEqual(resultRequest.data);
    expect(externalAuthAttemptResultResponseCodec.decode(resultResponse).data).toEqual(resultResponse.data);
  });

  it('rejects bare, malformed, extended, and future-version values', () => {
    const valid = encodeExternalAuthAttemptCreateRequest({
      returnTo: '/embed/applause',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });

    expect(decodeExternalAuthAttemptCreateRequest(valid)).toEqual(valid.data);
    expect(decodeExternalAuthAttemptCreateRequest(valid.data)).toBeNull();
    expect(decodeExternalAuthAttemptCreateRequest({
      ...valid,
      data: { ...valid.data, extra: true },
    })).toBeNull();
    for (const returnTo of ['/v52', '/embed/../api/auth/session']) {
      expect(decodeExternalAuthAttemptCreateRequest({
        ...valid,
        data: { ...valid.data, returnTo },
      })).toBeNull();
    }
    expect(decodeExternalAuthAttemptResultRequest({
      schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
      data: { attemptId, pollSecret: 'short' },
    })).toBeNull();
    expect(externalAuthAttemptResultResponseCodec.safeDecode({
      schemaVersion: 99,
      data: { status: 'succeeded' },
    }).success).toBe(false);
  });
});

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
  it('pins the shipped attempt HTTP bytes', () => {
    // The six original external-auth envelopes shipped only schemaVersion 2;
    // freezing them keeps additive fields from rejecting served bytes.
    expect(decodeFrozenBytes(
      { decode: decodeExternalAuthAttemptCreateRequest },
      '{"schemaVersion":2,"data":{"returnTo":"/embed/v52/characters/example?tab=profile#detail","legalVersion":"2026-08-28"}}',
    )).toEqual({
      returnTo: '/embed/v52/characters/example?tab=profile#detail',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });

    expect(decodeFrozenBytes(
      { decode: (value: unknown) => externalAuthAttemptCreateResponseCodec.decode(value).data },
      '{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","pollSecret":"sssssssssssssssssssssssssssssssssssssssssss","expiresAt":"2026-07-21T08:05:00.000Z","startUrl":"https://daoyuan.example/api/auth/discord/start?surface=embed&mode=external&attemptId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}',
    )).toMatchObject({
      attemptId,
      pollSecret,
      expiresAt: '2026-07-21T08:05:00.000Z',
    });

    expect(decodeFrozenBytes(
      { decode: decodeExternalAuthAttemptResultRequest },
      '{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","pollSecret":"sssssssssssssssssssssssssssssssssssssssssss"}}',
    )).toEqual({ attemptId, pollSecret });

    expect(decodeFrozenBytes(
      { decode: (value: unknown) => externalAuthAttemptResultResponseCodec.decode(value).data },
      '{"schemaVersion":2,"data":{"status":"succeeded"}}',
    )).toEqual({ status: 'succeeded' });
  });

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
