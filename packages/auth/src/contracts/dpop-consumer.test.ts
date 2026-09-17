import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  DPOP_CONSUMER_SCHEMA_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  decodeBoundDpopAttempt,
  decodeDpopAttemptCreateResponse,
  decodeDpopAttemptResultRequest,
  decodeDpopAttemptResultResponse,
  decodeDpopTokenExchangeError,
  decodeDpopTokenExchangeRequest,
  decodeDpopTokenExchangeSuccess,
  encodeBoundDpopAttempt,
  encodeDpopAttemptCreateResponse,
  encodeDpopAttemptResultRequest,
  encodeDpopAttemptResultResponse,
  encodeDpopTokenExchangeError,
  encodeDpopTokenExchangeRequest,
  encodeDpopTokenExchangeSuccess,
  isDpopConsumerRequest,
  isWikiApplauseConsumerRequest,
} from './dpop-consumer';
import { DAOYUAN_WIKI_LEGAL_VERSION } from './legal';

const ATTEMPT = {
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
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
      grant: 'grant.header.signature',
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
    expect(decodeDpopAttemptResultResponse({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION,
      data: {
        status: 'succeeded',
        attempt: encodeBoundDpopAttempt(ATTEMPT),
        accessToken: 'legacy.header.signature',
        expiresAt: '2026-07-23T08:05:00.000Z',
      },
    })).toBeNull();
  });

  it('round-trips the browser-safe grant exchange success and typed failures', () => {
    const grant = 'grant.header.signature';
    const accessToken = 'access.header.signature';
    const request = encodeDpopTokenExchangeRequest({
      grant,
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    });
    const success = encodeDpopTokenExchangeSuccess({
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      tokenType: 'DPoP',
      accessToken,
      expiresAt: '2026-07-24T08:05:00.000Z',
    });
    const failure = encodeDpopTokenExchangeError({ error: 'reauth-required' });

    expect(decodeDpopTokenExchangeRequest(request)).toEqual(request.data);
    expect(decodeDpopTokenExchangeSuccess(success)).toEqual(success.data);
    expect(decodeDpopTokenExchangeError(failure)).toEqual(failure.data);
    expect(decodeDpopTokenExchangeRequest({
      schemaVersion: 1,
      data: {
        ...request.data,
        audience: 'client-controlled',
      },
    })).toBeNull();
    expect(decodeDpopTokenExchangeError({
      schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION + 1,
      data: failure.data,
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

  it.each([
    ['GET', '/workshop/api/registry/packages/pkg/releases/v1/artifact', true],
    ['HEAD', '/workshop/api/registry/packages/pkg/releases/v1/artifact', true],
    ['POST', '/workshop/api/registry/packages/pkg/releases/v1/artifact', false],
    ['GET', '/workshop/api/registry/packages/pkg/releases/v1/artifact?raw=1', false],
    ['GET', '/workshop/api/registry/packages/pkg/releases/v1/files', false],
  ] as const)('pins %s %s to the Workshop policy', (method, path, expected) => {
    expect(isDpopConsumerRequest(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      method,
      path,
    )).toBe(expected);
  });
});

describe('frozen DPoP consumer v2 Envelope bytes', () => {
  const FROZEN_ATTEMPT_ENVELOPE_JSON =
    '{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}}';

  it('pins the shipped attempt binding bytes', () => {
    expect(decodeFrozenBytes({ decode: decodeBoundDpopAttempt }, FROZEN_ATTEMPT_ENVELOPE_JSON))
      .toEqual(ATTEMPT);
  });

  it('pins the shipped attempt create/result exchange bytes', () => {
    expect(decodeFrozenBytes(
      { decode: decodeDpopAttemptCreateResponse },
      '{"schemaVersion":2,"data":{"attempt":{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}},"pollSecret":"ppppppppppppppppppppppppppppppppppppppppppp","expiresAt":"2026-07-23T08:05:00.000Z","startUrl":"https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}',
    )).toMatchObject({
      attempt: { schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION, data: ATTEMPT },
      pollSecret: POLL_SECRET,
      expiresAt: '2026-07-23T08:05:00.000Z',
    });

    expect(decodeFrozenBytes(
      { decode: decodeDpopAttemptResultRequest },
      '{"schemaVersion":2,"data":{"attempt":{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}},"pollSecret":"ppppppppppppppppppppppppppppppppppppppppppp"}}',
    )).toMatchObject({
      attempt: { schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION, data: ATTEMPT },
      pollSecret: POLL_SECRET,
    });

    expect(decodeFrozenBytes(
      { decode: decodeDpopAttemptResultResponse },
      '{"schemaVersion":2,"data":{"status":"succeeded","attempt":{"schemaVersion":2,"data":{"attemptId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","consumerPolicyId":"wiki.applause.v1","jkt":"jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj","legalVersion":"2026-08-28"}},"grant":"grant.header.signature"}}',
    )).toMatchObject({
      status: 'succeeded',
      attempt: { schemaVersion: DPOP_CONSUMER_SCHEMA_VERSION, data: ATTEMPT },
      grant: 'grant.header.signature',
    });

    expect(decodeFrozenBytes(
      { decode: decodeDpopAttemptResultResponse },
      '{"schemaVersion":2,"data":{"status":"pending"}}',
    )).toEqual({ status: 'pending' });
  });

  it('pins the shipped grant exchange request, success, and failure bytes', () => {
    expect(decodeFrozenBytes(
      { decode: decodeDpopTokenExchangeRequest },
      '{"schemaVersion":2,"data":{"grant":"grant.header.signature","consumerPolicyId":"workshop.artifact-download.v1"}}',
    )).toEqual({
      grant: 'grant.header.signature',
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    });

    expect(decodeFrozenBytes(
      { decode: decodeDpopTokenExchangeSuccess },
      '{"schemaVersion":2,"data":{"consumerPolicyId":"workshop.artifact-download.v1","tokenType":"DPoP","accessToken":"access.header.signature","expiresAt":"2026-07-24T08:05:00.000Z"}}',
    )).toMatchObject({
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      tokenType: 'DPoP',
      accessToken: 'access.header.signature',
      expiresAt: '2026-07-24T08:05:00.000Z',
    });

    expect(decodeFrozenBytes(
      { decode: decodeDpopTokenExchangeError },
      '{"schemaVersion":2,"data":{"error":"reauth-required"}}',
    )).toEqual({ error: 'reauth-required' });
  });
});
