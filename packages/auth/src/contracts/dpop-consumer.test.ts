import { describe, expect, it } from 'vitest';

import {
  DPOP_CONSUMER_SCHEMA_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  decodeBoundDpopAttempt,
  decodeDpopAttemptCreateResponse,
  decodeDpopAttemptResultRequest,
  decodeDpopAttemptResultResponse,
  encodeBoundDpopAttempt,
  encodeDpopAttemptCreateResponse,
  encodeDpopAttemptResultRequest,
  encodeDpopAttemptResultResponse,
  isWikiApplauseConsumerRequest,
} from './dpop-consumer';

const ATTEMPT = {
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
} as const;
const POLL_SECRET = 'p'.repeat(43);

describe('DPoP consumer contracts', () => {
  it('uses the same current Envelope for HTTP, Redis and OAuth state binding', () => {
    const encoded = encodeBoundDpopAttempt(ATTEMPT);

    expect(encoded).toEqual({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
      data: ATTEMPT,
    });
    expect(decodeBoundDpopAttempt(encoded)).toEqual(ATTEMPT);
    expect(decodeBoundDpopAttempt({
      ...encoded,
      ignoredEnvelopeField: true,
      data: {
        ...encoded.data,
        ignoredDataField: true,
      },
    })).toEqual(ATTEMPT);
  });

  it('round-trips create and one-time result polling without flattening the binding', () => {
    const binding = encodeBoundDpopAttempt(ATTEMPT);
    const created = encodeDpopAttemptCreateResponse({
      attempt: binding,
      pollSecret: POLL_SECRET,
      expiresAt: '2026-07-23T08:05:00.000Z',
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${ATTEMPT.attemptId}`,
    });
    const resultRequest = encodeDpopAttemptResultRequest({
      attempt: binding,
      pollSecret: POLL_SECRET,
    });
    const succeeded = encodeDpopAttemptResultResponse({
      status: 'succeeded',
      attempt: binding,
      accessToken: 'token-value-long-enough',
      expiresAt: '2026-07-23T08:05:00.000Z',
    });

    expect(decodeDpopAttemptCreateResponse(created)).toEqual(created.data);
    expect(decodeDpopAttemptResultRequest(resultRequest)).toEqual(resultRequest.data);
    expect(decodeDpopAttemptResultResponse(succeeded)).toEqual(succeeded.data);
    expect(decodeDpopAttemptResultResponse(
      encodeDpopAttemptResultResponse({ status: 'pending' }),
    )).toEqual({ status: 'pending' });
  });

  it('fails closed for flat, damaged and unknown future attempt Envelopes', () => {
    expect(decodeBoundDpopAttempt({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
      ...ATTEMPT,
    })).toBeNull();
    expect(decodeBoundDpopAttempt({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
      data: { ...ATTEMPT, jkt: 'not-a-thumbprint' },
    })).toBeNull();
    expect(decodeBoundDpopAttempt({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION + 1,
      data: ATTEMPT,
    })).toBeNull();
    expect(decodeDpopAttemptResultResponse({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION + 1,
      data: { status: 'pending' },
    })).toBeNull();
  });

  it.each([
    ['POST', '/api/v1/characters/applause', true],
    ['GET', '/api/v1/characters/applause/quota', true],
    ['HEAD', '/api/v1/characters/applause/quota?characterId=52', true],
    ['GET', '/api/v1/characters/applause', false],
    ['POST', '/api/v1/characters/applause/quota', false],
    ['GET', '/api/v1/characters/applause/rankings', false],
    ['GET', '/workshop/api/authoring/drafts', false],
  ] as const)('pins %s %s to the first consumer policy', (method, path, expected) => {
    expect(isWikiApplauseConsumerRequest(method, path)).toBe(expected);
  });
});
