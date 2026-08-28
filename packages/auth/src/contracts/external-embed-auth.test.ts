import { describe, expect, it } from 'vitest';
import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptCreateResponse,
  decodeExternalAuthAttemptResultRequest,
  decodeExternalAuthAttemptResultResponse,
  decodeExternalAuthHostCapability,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptResultResponse,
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
    expect(decodeExternalAuthAttemptCreateResponse(createResponse)).toEqual(createResponse.data);
    expect(decodeExternalAuthAttemptResultRequest(resultRequest)).toEqual(resultRequest.data);
    expect(decodeExternalAuthAttemptResultResponse(resultResponse)).toEqual(resultResponse.data);
  });

  it('rejects bare, malformed, extended, and future-version values', () => {
    expect(decodeExternalAuthAttemptCreateRequest({ returnTo: '/embed/applause' })).toBeNull();
    expect(decodeExternalAuthAttemptCreateRequest({
      schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
      data: { returnTo: '/v52', extra: true },
    })).toBeNull();
    expect(decodeExternalAuthAttemptCreateRequest({
      schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
      data: { returnTo: '/embed/../api/auth/session' },
    })).toBeNull();
    expect(decodeExternalAuthAttemptResultRequest({
      schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
      data: { attemptId, pollSecret: 'short' },
    })).toBeNull();
    expect(decodeExternalAuthAttemptResultResponse({
      schemaVersion: 99,
      data: { status: 'succeeded' },
    })).toBeNull();
  });
});

describe('external embed Auth bridge contracts', () => {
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
