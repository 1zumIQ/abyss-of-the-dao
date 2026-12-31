import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  decodeExternalAuthAttemptCreateRequest,
  externalAuthAttemptCreateResponseCodec,
  decodeExternalAuthAttemptResultRequest,
  externalAuthAttemptResultResponseCodec,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthAttemptResultResponse,
} from './external-embed-auth';
import { EXTERNAL_AUTH_SCHEMA_VERSION } from './external-auth/messages';
import { DAOYUAN_WIKI_LEGAL_VERSION } from './legal';

const attemptId = 'a'.repeat(32);
const pollSecret = 's'.repeat(43);

describe('external embed Auth HTTP contracts', () => {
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
});
