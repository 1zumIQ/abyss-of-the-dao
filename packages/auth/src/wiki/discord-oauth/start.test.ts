import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import type { DpopAttemptRepository } from '@daoyuan/auth/wiki/dpop-consumer';
import type { ExternalEmbedAttemptRepository } from '@daoyuan/auth/wiki/external-embed';
import { decryptOAuthState } from './oauth-state';
import { startDiscordOAuthAttempt } from './start';
import { runPromise } from '@daoyuan/effect-kit/run';

const config: DiscordOAuthRuntimeConfig = {
  environment: 'production',
  sessionSecret: Buffer.alloc(32, 7),
  primaryCookieName: '__Host-daoyuan-session',
  embedCookieName: '__Host-daoyuan-embed-session',
  oauthCookiePrefix: '__Host-daoyuan-oauth-',
  secureCookies: true,
  authOrigin: 'https://daoyuan.mayuworld.com',
  clientId: '123456789012345678',
  clientSecret: 'discord-secret',
  callbackUrl: 'https://daoyuan.mayuworld.com/api/auth/discord/callback',
};
const ATTEMPT_ID = 'a'.repeat(32);
const RETURN_TO = '/embed/v52/characters/example';
const DPOP_ATTEMPT = encodeBoundDpopAttempt({
  attemptId: ATTEMPT_ID,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

/** How the next claim fails: before the store commits it, or after, losing only its reply. */
type ClaimFault = 'before-commit' | 'lost-reply';

/**
 * One attempt as the claim scripts keep it: `created` becomes `started` once,
 * bound to the claim digest, and `started` answers only that digest.
 */
class StoredAttempt {
  status: 'created' | 'started' = 'created';
  claimDigest?: string;
  expired = false;
  readonly faults: ClaimFault[] = [];

  claim(attemptId: string, claimDigest: string): boolean {
    const fault = this.faults.shift();
    if (fault === 'before-commit') throw storeTimeout();
    const claimed = attemptId === ATTEMPT_ID && !this.expired && (
      this.status === 'created' || this.claimDigest === claimDigest
    );
    if (claimed) {
      this.status = 'started';
      this.claimDigest = claimDigest;
    }
    if (fault === 'lost-reply') throw storeTimeout();
    return claimed;
  }
}

function storeTimeout(): Error {
  return new DOMException('The operation was aborted due to timeout', 'TimeoutError');
}

function repositories(attempt: StoredAttempt) {
  const unused = () => Promise.reject(new Error('Not used by the start'));
  const external: ExternalEmbedAttemptRepository = {
    create: unused,
    complete: unused,
    read: unused,
    consume: unused,
    claim: async (attemptId, claimDigest) => (
      attempt.claim(attemptId, claimDigest) ? DAOYUAN_WIKI_LEGAL_VERSION : null
    ),
  };
  const dpop: DpopAttemptRepository = {
    create: unused,
    complete: unused,
    read: unused,
    consume: unused,
    claim: async (attemptId, claimDigest) => (attempt.claim(attemptId, claimDigest) ? DPOP_ATTEMPT : null),
  };
  return {
    createDpopAttemptRepository: () => dpop,
    createExternalEmbedAttemptRepository: () => external,
  };
}

type Mode = 'external' | 'dpop';
type BrowserCookie = Readonly<{ name: string; value: string }>;

/** The start URL the attempt owner issued, opened by a browser holding `cookie`. */
function start(mode: Mode, attempt: StoredAttempt, cookie?: BrowserCookie) {
  const url = new URL('/api/auth/discord/start', config.authOrigin);
  url.searchParams.set('mode', mode);
  if (mode === 'external') {
    url.searchParams.set('surface', 'embed');
    url.searchParams.set('returnTo', RETURN_TO);
  }
  url.searchParams.set('attemptId', ATTEMPT_ID);
  const request = new Request(url, cookie ? { headers: { Cookie: `${cookie.name}=${cookie.value}` } } : {});
  return runPromise(startDiscordOAuthAttempt(request, config, repositories(attempt), () => undefined));
}

const BINDINGS = {
  external: { mode: 'external', surface: 'embed', returnTo: RETURN_TO, attemptId: ATTEMPT_ID },
  dpop: { mode: 'dpop', surface: 'embed', returnTo: '/embed/applause', attempt: DPOP_ATTEMPT },
} as const;

/** The Discord redirect binds a PKCE challenge and state that this start's state Cookie holds for the attempt. */
async function expectBoundRedirect(
  mode: Mode,
  started: Awaited<ReturnType<typeof start>>,
): Promise<void> {
  if (started.kind !== 'started') throw new Error(`Expected a started attempt, got ${started.kind}`);
  const state = await runPromise(decryptOAuthState(started.stateCookie.value, config));
  expect(state).toMatchObject({ ...BINDINGS[mode], legalVersion: DAOYUAN_WIKI_LEGAL_VERSION });
  const redirect = new URL(started.authorizeUrl);
  expect(redirect.searchParams.get('state')).toBe(state.state);
  expect(redirect.searchParams.get('code_challenge'))
    .toBe(createHash('sha256').update(state.verifier, 'ascii').digest('base64url'));
}

describe.each(['external', 'dpop'] as const)('Discord start of a bound %s attempt', (mode) => {
  it('binds fresh PKCE state to the attempt it claims and refuses another browser', async () => {
    const attempt = new StoredAttempt();

    await expectBoundRedirect(mode, await start(mode, attempt));
    await expect(start(mode, attempt)).resolves.toEqual({ kind: 'invalid' });
  });

  it.each(['before-commit', 'lost-reply'] as const)(
    'lets the same browser start again after a claim timed out (%s)',
    async (fault) => {
      const attempt = new StoredAttempt();
      attempt.faults.push(fault);

      const unsettled = await start(mode, attempt);
      if (unsettled.kind !== 'unsettled') throw new Error(`Expected an unsettled start, got ${unsettled.kind}`);
      expect(unsettled.error).toMatchObject({ name: 'TimeoutError' });
      expect(attempt.status).toBe(fault === 'lost-reply' ? 'started' : 'created');

      const retried = await start(mode, attempt, unsettled.claimCookie);
      await expectBoundRedirect(mode, retried);
      expect(retried).toMatchObject({ claimCookieName: unsettled.claimCookie.name });
    },
  );

  it('keeps a claim whose reply was lost closed to other browsers', async () => {
    const attempt = new StoredAttempt();
    attempt.faults.push('lost-reply');
    const unsettled = await start(mode, attempt);
    if (unsettled.kind !== 'unsettled') throw new Error(`Expected an unsettled start, got ${unsettled.kind}`);

    await expect(start(mode, attempt)).resolves.toEqual({ kind: 'invalid' });
    await expect(start(mode, attempt, { ...unsettled.claimCookie, value: 't'.repeat(43) }))
      .resolves.toEqual({ kind: 'invalid' });
  });

  it('refuses the recovering browser once the attempt has expired', async () => {
    const attempt = new StoredAttempt();
    attempt.faults.push('lost-reply');
    const unsettled = await start(mode, attempt);
    if (unsettled.kind !== 'unsettled') throw new Error(`Expected an unsettled start, got ${unsettled.kind}`);

    attempt.expired = true;
    await expect(start(mode, attempt, unsettled.claimCookie)).resolves.toEqual({ kind: 'invalid' });
  });
});
