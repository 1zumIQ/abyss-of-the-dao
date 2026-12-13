import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
  encodeDpopAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import {
  parseDpopAttemptCreateRequest,
  parseDpopAttemptResultRequest,
} from './dpop-request';
import { runPromise } from '@daoyuan/effect-kit/run';

const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function jsonRequest(body: unknown, headers?: Record<string, string>): Request {
  return new Request('https://wiki.example/api/auth/dpop/attempt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('DPoP attempt HTTP parsing', () => {
  it('decodes only current bounded Envelopes', async () => {
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest(ATTEMPT))))
      .resolves.toEqual(ATTEMPT);
    await expect(runPromise(parseDpopAttemptResultRequest(jsonRequest(
      encodeDpopAttemptResultRequest({
        attempt: ATTEMPT,
        pollSecret: 'p'.repeat(43),
      }),
    )))).resolves.toEqual({
      attempt: ATTEMPT,
      pollSecret: 'p'.repeat(43),
    });
  });

  it.each([
    ['audience', 'attacker-audience'],
    ['scope', 'admin'],
    ['tokenTtlSeconds', 86_400],
    ['paths', ['/*']],
    ['quota', { accountDaily: 1_000_000 }],
    ['rateLimit', { maxRequests: 1_000_000 }],
  ])('rejects a client policy override field %s', async (field, value) => {
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest({
      ...ATTEMPT,
      data: {
        ...ATTEMPT.data,
        [field]: value,
      },
    })))).resolves.toBeNull();
  });

  it('rejects flat, future, compressed and oversized requests', async () => {
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest(ATTEMPT.data))))
      .resolves.toBeNull();
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest({
      schemaVersion: 99,
      data: ATTEMPT.data,
    })))).resolves.toBeNull();
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest(
      ATTEMPT,
      { 'Content-Encoding': 'gzip' },
    )))).resolves.toBeNull();
    await expect(runPromise(parseDpopAttemptCreateRequest(jsonRequest(
      ATTEMPT,
      { 'Content-Length': '9000' },
    )))).resolves.toBeNull();
  });
});
