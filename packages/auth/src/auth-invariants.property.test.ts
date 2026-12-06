import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  AUTH_RETURN_TO_MAX_CHARS,
  normalizeAuthReturnTo,
} from '@daoyuan/auth/contracts';
import {
  DPOP_PROOF_CLOCK_SKEW_SECONDS,
  DPOP_PROOF_MAX_AGE_SECONDS,
  DPOP_PROOF_REPLAY_TTL_SECONDS,
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  matchesDpopConsumerResource,
} from '@daoyuan/auth/server/dpop-consumer';

/**
 * Property suite for Bug Classes P03 & P04 (Auth returnTo open-redirect safety
 * & DPoP resource/clock-skew/replay policy invariants).
 * Historical fix commits guarded: fd2e37e4f, b98ad9fe7, ba05be38f, c47383054, af5b98758.
 */

const safeSegmentArb = fc.stringMatching(/^[A-Za-z0-9._~-]{1,24}$/u);

describe('Auth returnTo safety & DPoP consumer resource/replay invariants', () => {
  it('guarantees normalizeAuthReturnTo is idempotent, same-origin only, and never emits open redirects', () => {
    const adversarialArb = fc.oneof(
      fc.string({ maxLength: 96 }),
      fc.constantFrom(
        '',
        '//evil.example/path',
        '/\\evil.example',
        'https://evil.example/workshop',
        'javascript:alert(1)',
        '/%2f%2fevil.example',
        '/workshop?tab=mods#top',
        `/${'a'.repeat(AUTH_RETURN_TO_MAX_CHARS + 5)}`,
      ),
      fc
        .tuple(
          fc.array(safeSegmentArb, { minLength: 1, maxLength: 4 }),
          fc.constantFrom('', '?a=1&b=2', '?q=a+b'),
          fc.constantFrom('', '#section'),
        )
        .map(([segments, search, hash]) => `/${segments.join('/')}${search}${hash}`),
    );

    fc.assert(
      fc.property(adversarialArb, (raw) => {
        const normalized = normalizeAuthReturnTo(raw, 'https://daoyuan.mayuworld.com');
        if (normalized === null) return;

        expect(normalized.startsWith('/')).toBe(true);
        expect(normalized.startsWith('//')).toBe(false);
        expect(normalized.includes('\\')).toBe(false);
        expect(normalized.length).toBeLessThanOrEqual(AUTH_RETURN_TO_MAX_CHARS);
        expect(new URL(normalized, 'https://daoyuan.mayuworld.com').origin).toBe(
          'https://daoyuan.mayuworld.com',
        );
        expect(normalizeAuthReturnTo(normalized, 'https://daoyuan.mayuworld.com')).toBe(normalized);
      }),
      { numRuns: 250, seed: 20261220 },
    );
  });

  it('proves DPoP replay TTL strictly covers the full [iat - skew, iat + maxAge + skew] acceptance window', () => {
    const fullAcceptanceSpan = DPOP_PROOF_MAX_AGE_SECONDS + 2 * DPOP_PROOF_CLOCK_SKEW_SECONDS;
    expect(DPOP_PROOF_REPLAY_TTL_SECONDS).toBeGreaterThan(fullAcceptanceSpan);
    expect(WIKI_APPLAUSE_CONSUMER_POLICY.proofReplayTtlSeconds).toBeGreaterThan(
      WIKI_APPLAUSE_CONSUMER_POLICY.proofMaxAgeSeconds
        + 2 * WIKI_APPLAUSE_CONSUMER_POLICY.proofClockSkewSeconds,
    );
    expect(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.proofReplayTtlSeconds).toBeGreaterThan(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.proofMaxAgeSeconds
        + 2 * WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.proofClockSkewSeconds,
    );
  });

  it('enforces exact DPoP resource method, query-forbiddance, fragment rejection, and path-traversal rejection', () => {
    const paramArb = fc.stringMatching(/^[a-z0-9._-]{1,20}$/u).filter((s) => s !== '.' && s !== '..');
    fc.assert(
      fc.property(
        paramArb,
        paramArb,
        fc.constantFrom('GET', 'get', 'HEAD', 'POST', 'DELETE', 'PUT'),
        (packageId, version, method) => {
          const artifactPath = `/workshop/api/registry/packages/${packageId}/releases/${version}/artifact`;
          const upper = method.toUpperCase();
          expect(
            matchesDpopConsumerResource(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, method, artifactPath),
          ).toBe(upper === 'GET' || upper === 'HEAD');

          // Query strings and fragments are forbidden on artifact download endpoints.
          expect(
            matchesDpopConsumerResource(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'GET', `${artifactPath}?foo=1`),
          ).toBe(false);
          expect(
            matchesDpopConsumerResource(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'GET', `${artifactPath}#frag`),
          ).toBe(false);

          // Path traversal must never pass.
          expect(
            matchesDpopConsumerResource(
              WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
              'GET',
              `/workshop/api/registry/packages/${packageId}/releases/../${version}/artifact`,
            ),
          ).toBe(false);

          // Applause write forbids query; quota read allows resource-defined query.
          expect(
            matchesDpopConsumerResource(WIKI_APPLAUSE_CONSUMER_POLICY, 'POST', '/api/v1/characters/applause?x=1'),
          ).toBe(false);
          expect(
            matchesDpopConsumerResource(WIKI_APPLAUSE_CONSUMER_POLICY, 'GET', '/api/v1/characters/applause/quota?v=1'),
          ).toBe(true);
        },
      ),
      { numRuns: 150, seed: 20261221 },
    );
  });
});
