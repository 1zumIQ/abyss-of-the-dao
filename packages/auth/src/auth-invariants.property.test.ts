import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  AUTH_RETURN_TO_MAX_CHARS,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeDiscordAuthStartRequest,
  encodeDiscordAuthStartRequest,
  isExternalAuthEmbedReturnTo,
  normalizeAuthReturnTo,
  type DiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { embedProbeCookieName } from '@daoyuan/auth/wiki/session';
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

const returnToArb = fc.oneof(
  fc.string({ maxLength: 64 }),
  fc
    .tuple(
      fc.constantFrom('/embed/', '/workshop', '/workshop/', '/wiki/', '//', '/\\', '/embed/../'),
      fc.array(safeSegmentArb, { maxLength: 3 }),
      fc.constantFrom('', '?a=1', '?q=a b', '#top', '?%zz'),
    )
    .map(([prefix, segments, suffix]) => `${prefix}${segments.join('/')}${suffix}`),
);

function cookieConfig(secureCookies: boolean): AuthSessionRuntimeConfig {
  return {
    environment: secureCookies ? 'production' : 'development',
    sessionSecret: new Uint8Array(32).fill(3),
    primaryCookieName: secureCookies ? '__Host-daoyuan-session' : 'daoyuan-session-development',
    embedCookieName: secureCookies ? '__Host-daoyuan-embed-session' : 'daoyuan-embed-session-development',
    oauthCookiePrefix: secureCookies ? '__Host-daoyuan-oauth-' : 'daoyuan-oauth-development-',
    secureCookies,
  };
}

describe('Auth start, external return path and embed probe Cookie contracts', () => {
  it('round-trips every accepted Discord start request with its return path normalized, and binds embeds to a request-bound popup', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('settings', 'prompt', 'embed'),
        fc.constantFrom('popup', 'redirect'),
        fc.option(fc.stringMatching(/^[A-Za-z0-9_-]{16,64}$/u), { nil: undefined }),
        returnToArb,
        (surface, mode, requestId, returnTo) => {
          const request = {
            surface,
            mode,
            returnTo,
            legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
            ...(requestId === undefined ? {} : { requestId }),
          } as DiscordAuthStartRequest;
          const normalized = normalizeAuthReturnTo(returnTo);
          const embedAllowed = surface !== 'embed' || (mode === 'popup' && requestId !== undefined);
          let encoded: ReturnType<typeof encodeDiscordAuthStartRequest>;
          try {
            encoded = encodeDiscordAuthStartRequest(request);
          } catch {
            expect(normalized === null || !embedAllowed).toBe(true);
            return;
          }
          expect(embedAllowed).toBe(true);
          expect(normalized).not.toBeNull();
          expect(decodeDiscordAuthStartRequest(JSON.parse(JSON.stringify(encoded)))).toEqual({
            ...request,
            returnTo: normalized,
          });
        },
      ),
      { numRuns: 300, seed: 20261222 },
    );
  });

  it('accepts an external-auth return path only as a canonical same-origin Embed or Workshop path', () => {
    fc.assert(
      fc.property(returnToArb, (value) => {
        if (!isExternalAuthEmbedReturnTo(value)) return;
        expect(value.startsWith('//')).toBe(false);
        expect(value.includes('\\')).toBe(false);
        const url = new URL(value, 'https://daoyuan.invalid');
        expect(url.origin).toBe('https://daoyuan.invalid');
        expect(`${url.pathname}${url.search}${url.hash}`).toBe(value);
        expect(
          url.pathname.startsWith('/embed/') || url.pathname === '/workshop' || url.pathname.startsWith('/workshop/'),
        ).toBe(true);
      }),
      { numRuns: 300, seed: 20261223 },
    );
  });

  it('names each embed probe Cookie after its challenge, apart from other probes and the session Cookies', () => {
    const challengeArb = fc.stringMatching(/^[A-Za-z0-9_-]{43}$/u);
    fc.assert(
      fc.property(fc.boolean(), challengeArb, challengeArb, (secureCookies, left, right) => {
        const config = cookieConfig(secureCookies);
        const leftName = embedProbeCookieName(config, left);
        const rightName = embedProbeCookieName(config, right);
        // RFC 6265 cookie-name is an RFC 7230 token.
        expect(leftName).toMatch(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u);
        expect(leftName.startsWith('__Host-')).toBe(secureCookies);
        expect(leftName === rightName).toBe(left.slice(0, 16) === right.slice(0, 16));
        expect([config.primaryCookieName, config.embedCookieName]).not.toContain(leftName);
        expect(leftName.startsWith(config.oauthCookiePrefix)).toBe(false);
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });
});
