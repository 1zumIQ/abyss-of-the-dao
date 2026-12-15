import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type * as Effect from 'effect/Effect';
import { translate } from '@daoyuan/i18n/core';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { decryptDiscordSessionToken } from '@daoyuan/auth/session/server';
import {
  claimDpopConsumerAttempt,
  createDpopConsumerAttempt,
  pollDpopConsumerAttempt,
  type DpopAttemptCompletion,
  type DpopAttemptRepository,
  type DpopAttemptState,
} from '@daoyuan/auth/wiki/dpop-consumer';
import {
  claimExternalEmbedAuthAttempt,
  createExternalEmbedAuthAttempt,
  pollExternalEmbedAuthAttempt,
  type ExternalEmbedAttemptCompletion,
  type ExternalEmbedAttemptRepository,
  type ExternalEmbedAttemptState,
} from '@daoyuan/auth/wiki/external-embed';
import { callbackMessages } from './callback-messages';
import { completeDiscordOAuthCallback } from './callback';
import { createOAuthState, oauthStateCookieName } from './oauth-state';
import { runPromise } from '@daoyuan/effect-kit/run';

const config: DiscordOAuthRuntimeConfig = {
  environment: 'production',
  sessionSecret: Buffer.alloc(32, 5),
  primaryCookieName: '__Host-daoyuan-session',
  embedCookieName: '__Host-daoyuan-embed-session',
  oauthCookiePrefix: '__Host-daoyuan-oauth-',
  secureCookies: true,
  authOrigin: 'https://daoyuan.mayuworld.com',
  clientId: '123456789012345678',
  clientSecret: 'discord-secret',
  callbackUrl: 'https://daoyuan.mayuworld.com/api/auth/discord/callback',
};
const CODE = 'discord-authorization-code';
const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'r'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

/**
 * One relay write's failure: before the store committed it, or after, when
 * only the response was lost. `meanwhile` runs between the commit and the loss.
 */
type Fault = Readonly<{ commits: boolean; meanwhile?: () => Promise<unknown> }>;

/** The Upstash client's failure text, which ends with the whole command: key, then arguments. */
function storeFailure(keyAndArgs: readonly string[]): Error {
  return Object.assign(
    new Error(`ERR connection reset, command was: ${JSON.stringify(['evalsha', 'f'.repeat(40), 1, ...keyAndArgs])}`),
    { name: 'UpstashError' },
  );
}

/** Completion writes as the Lua scripts make them, failing as the queued faults say. */
class CompletionWrites {
  readonly faults: Fault[] = [];

  async write(keyAndArgs: readonly string[], commit: () => boolean): Promise<boolean> {
    const fault = this.faults.shift();
    if (fault && !fault.commits) throw storeFailure(keyAndArgs);
    const committed = commit();
    if (!fault) return committed;
    await fault.meanwhile?.();
    throw storeFailure(keyAndArgs);
  }
}

class MemoryDpopAttempts implements DpopAttemptRepository {
  state: DpopAttemptState | null = null;
  readonly writes = new CompletionWrites();
  readonly completions: DpopAttemptCompletion[] = [];

  async create(attempt: BoundDpopAttemptEnvelope, secretDigest: string): Promise<boolean> {
    if (this.state) return false;
    this.state = { status: 'created', attempt, secretDigest };
    return true;
  }

  async claim(attemptId: string): Promise<BoundDpopAttemptEnvelope | null> {
    if (this.state?.status !== 'created' || this.state.attempt.data.attemptId !== attemptId) return null;
    this.state = { ...this.state, status: 'started' };
    return this.state.attempt;
  }

  complete(attempt: BoundDpopAttemptEnvelope, result: DpopAttemptCompletion): Promise<boolean> {
    this.completions.push(result);
    const key = `daoyuan:auth:production:dpop-attempt:v2:${attempt.data.attemptId}`;
    return this.writes.write([key, JSON.stringify(attempt), JSON.stringify(result)], () => {
      if (this.state?.status !== 'started' || JSON.stringify(this.state.attempt) !== JSON.stringify(attempt)) {
        return false;
      }
      this.state = { ...this.state, status: 'completed', result };
      return true;
    });
  }

  async read(): Promise<DpopAttemptState | null> {
    return this.state;
  }

  async consume(): Promise<DpopAttemptState | null> {
    const consumed = this.state;
    this.state = null;
    return consumed;
  }
}

class MemoryExternalAttempts implements ExternalEmbedAttemptRepository {
  readonly attempts = new Map<string, ExternalEmbedAttemptState>();
  readonly writes = new CompletionWrites();
  readonly completions: ExternalEmbedAttemptCompletion[] = [];

  async create(
    attemptId: string,
    secretDigest: string,
    legalVersion: typeof DAOYUAN_WIKI_LEGAL_VERSION,
  ): Promise<boolean> {
    if (this.attempts.has(attemptId)) return false;
    this.attempts.set(attemptId, { status: 'created', secretDigest, legalVersion });
    return true;
  }

  async claim(attemptId: string): Promise<typeof DAOYUAN_WIKI_LEGAL_VERSION | null> {
    const current = this.attempts.get(attemptId);
    if (current?.status !== 'created') return null;
    this.attempts.set(attemptId, { ...current, status: 'started' });
    return current.legalVersion;
  }

  complete(attemptId: string, result: ExternalEmbedAttemptCompletion): Promise<boolean> {
    this.completions.push(result);
    const key = `daoyuan:auth:production:external-embed-attempt:v2:${attemptId}`;
    return this.writes.write([key, JSON.stringify(result)], () => {
      const current = this.attempts.get(attemptId);
      if (current?.status !== 'started') return false;
      this.attempts.set(attemptId, { ...current, status: 'completed', result });
      return true;
    });
  }

  async read(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return this.attempts.get(attemptId) ?? null;
  }

  async consume(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    const consumed = this.attempts.get(attemptId) ?? null;
    this.attempts.delete(attemptId);
    return consumed;
  }
}

type ReportFailure = Parameters<typeof completeDiscordOAuthCallback>[2]['reportFailure'];

/** The polling frame's view: the status the result route answers with. */
type PollStatus = 'pending' | 'succeeded' | 'cancelled' | 'failed' | 'invalid';

function pollStatus(
  polled: { kind: 'pending' | 'invalid' } | { kind: 'completed'; result: { ok: true } | { ok: false; error: 'cancelled' | 'failed' } },
): PollStatus {
  if (polled.kind !== 'completed') return polled.kind;
  return polled.result.ok ? 'succeeded' : polled.result.error;
}

type Relay = Readonly<{
  faults: Fault[];
  reportFailure: Mock<ReportFailure>;
  callback(): Promise<Effect.Success<ReturnType<typeof completeDiscordOAuthCallback>>>;
  /** The same callback with a repository factory that throws, as a missing Redis config does. */
  callbackWithoutStore(): Promise<Effect.Success<ReturnType<typeof completeDiscordOAuthCallback>>>;
  poll(): Promise<PollStatus>;
  attemptId: string;
  /** The grant or session token the callback tried to relay. */
  relayedCredential(): string | undefined;
}>;

function callbackRequest(state: string, token: string): Request {
  const url = new URL(config.callbackUrl);
  url.searchParams.set('state', state);
  url.searchParams.set('code', CODE);
  return new Request(url, { headers: { Cookie: `${oauthStateCookieName(config, state)}=${token}` } });
}

function callbackDependencies(
  repositories: Readonly<{ dpop?: DpopAttemptRepository; external?: ExternalEmbedAttemptRepository }>,
  reportFailure: ReportFailure,
  resolveDpopSubject = () => 'f'.repeat(64),
) {
  const unused = () => { throw new Error('Repository not used by this relay'); };
  return {
    createDpopAttemptRepository: () => repositories.dpop ?? unused(),
    createExternalEmbedAttemptRepository: () => repositories.external ?? unused(),
    createEmbedGrantRepository: unused,
    resolveDpopSubject,
    reportFailure,
    reportWarning: () => undefined,
    noStoreHeaders: { 'Cache-Control': 'private, no-store' },
  };
}

async function openDpopRelay(resolveDpopSubject?: () => string): Promise<Relay> {
  const attempts = new MemoryDpopAttempts();
  const created = await createDpopConsumerAttempt(ATTEMPT, config.authOrigin, attempts);
  await runPromise(claimDpopConsumerAttempt(ATTEMPT.data.attemptId, 'c'.repeat(64), attempts));
  const oauth = await runPromise(createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'embed',
    mode: 'dpop',
    returnTo: '/embed/applause',
    attempt: ATTEMPT,
  }, config));
  const reportFailure = vi.fn<ReportFailure>();
  return {
    faults: attempts.writes.faults,
    reportFailure,
    callback: () => runPromise(completeDiscordOAuthCallback(
      callbackRequest(oauth.value.state, oauth.token),
      config,
      callbackDependencies({ dpop: attempts }, reportFailure, resolveDpopSubject),
    )),
    callbackWithoutStore: () => runPromise(completeDiscordOAuthCallback(
      callbackRequest(oauth.value.state, oauth.token),
      config,
      callbackDependencies({}, reportFailure, resolveDpopSubject),
    )),
    poll: async () => pollStatus(await pollDpopConsumerAttempt(ATTEMPT, created.pollSecret, attempts)),
    attemptId: ATTEMPT.data.attemptId,
    relayedCredential: () => attempts.completions.find((result) => result.ok)?.grant,
  };
}

async function openExternalRelay(): Promise<Relay> {
  const attempts = new MemoryExternalAttempts();
  const returnTo = '/embed/v52/characters/example';
  const created = await createExternalEmbedAuthAttempt(
    returnTo, DAOYUAN_WIKI_LEGAL_VERSION, config.authOrigin, attempts,
  );
  await claimExternalEmbedAuthAttempt(created.attemptId, 'c'.repeat(64), attempts);
  const oauth = await runPromise(createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'embed',
    mode: 'external',
    returnTo,
    attemptId: created.attemptId,
  }, config));
  const reportFailure = vi.fn<ReportFailure>();
  return {
    faults: attempts.writes.faults,
    reportFailure,
    callback: () => runPromise(completeDiscordOAuthCallback(
      callbackRequest(oauth.value.state, oauth.token),
      config,
      callbackDependencies({ external: attempts }, reportFailure),
    )),
    callbackWithoutStore: () => runPromise(completeDiscordOAuthCallback(
      callbackRequest(oauth.value.state, oauth.token),
      config,
      callbackDependencies({}, reportFailure),
    )),
    poll: async () => pollStatus(await pollExternalEmbedAuthAttempt(created.attemptId, created.pollSecret, attempts)),
    attemptId: created.attemptId,
    relayedCredential: () => attempts.completions.find((result) => result.ok)?.sessionToken,
  };
}

function successfulDiscord() {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ access_token: 'issue811-discord-access-token', token_type: 'Bearer', scope: 'identify' }))
    .mockResolvedValueOnce(Response.json({ id: '123456789012345678', username: 'dao_user', global_name: '道友', avatar: null }));
}

function pageTitle(html: string): string | undefined {
  return /<title>([^<]*)<\/title>/u.exec(html)?.[1];
}

const t = (key: keyof typeof callbackMessages.en) => translate(callbackMessages, 'en', key);

const RELAYS = [
  ['DPoP', 'dpop-relay', () => openDpopRelay()],
  ['external Cookie', 'external-relay', openExternalRelay],
] as const;

type Scenario = Readonly<{
  scenario: string;
  faults(relay: Relay, polls: PollStatus[]): Fault[];
  status: number;
  title: keyof typeof callbackMessages.en;
  polls: readonly PollStatus[];
}>;

const SCENARIOS: readonly Scenario[] = [
  {
    scenario: 'a relay write that succeeds',
    faults: () => [],
    status: 200,
    title: 'connected',
    polls: ['succeeded', 'invalid'],
  },
  {
    scenario: 'a relay write that throws before it commits',
    faults: () => [{ commits: false }],
    status: 400,
    title: 'failed',
    polls: ['failed', 'invalid'],
  },
  {
    scenario: 'a relay write that commits and loses its response',
    faults: () => [{ commits: true }],
    status: 200,
    title: 'connected',
    polls: ['succeeded', 'invalid'],
  },
  {
    scenario: 'a lost relay response whose success the poll consumes before the read-back',
    faults: (relay, polls) => [{ commits: true, meanwhile: async () => polls.push(await relay.poll()) }],
    status: 503,
    title: 'unconfirmed',
    polls: ['succeeded', 'invalid', 'invalid'],
  },
  {
    scenario: 'a relay write that throws while the store keeps failing',
    faults: () => [{ commits: false }, { commits: false }],
    status: 503,
    title: 'unconfirmed',
    polls: ['pending', 'pending'],
  },
];

afterEach(() => vi.restoreAllMocks());

describe.each(RELAYS)('%s relay outcome', (_relay, stage, openRelay) => {
  it.each(SCENARIOS)('agrees between the callback page and the poll after $scenario', async (scenario) => {
    const relay = await openRelay();
    const polls: PollStatus[] = [];
    relay.faults.push(...scenario.faults(relay, polls));
    successfulDiscord();

    const result = await relay.callback();
    polls.push(await relay.poll(), await relay.poll());

    expect(result.response.status).toBe(scenario.status);
    expect(pageTitle(await result.response.text())).toBe(t(scenario.title));
    expect(polls).toEqual(scenario.polls);
  });

  it('reports the relay as unconfirmed when its repository factory throws', async () => {
    const relay = await openRelay();
    successfulDiscord();

    const result = await relay.callbackWithoutStore();

    expect(result.response.status).toBe(503);
    expect(pageTitle(await result.response.text())).toBe(t('unconfirmed'));
    expect(relay.reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({ stage, relayOutcome: 'unconfirmed' }),
      expect.objectContaining({ message: 'Repository not used by this relay' }),
    );
    if (stage === 'external-relay') {
      await expect(decryptDiscordSessionToken(result.sessionToken!, config)).resolves.toMatchObject({ username: 'dao_user' });
    }
  });

  it('reports relay writes whose errors echo the stored credential and attempt without them', async () => {
    const relay = await openRelay();
    relay.faults.push({ commits: false }, { commits: false });
    successfulDiscord();

    await relay.callback();

    const reports = relay.reportFailure.mock.calls.map(([facts, error]) => [
      JSON.stringify(facts),
      ...(error instanceof Error ? [error.message, error.stack ?? ''] : [String(error)]),
    ].join('\n'));
    const credential = relay.relayedCredential();
    expect(credential).toBeDefined();
    expect(reports).toHaveLength(2);
    for (const secret of [credential!, relay.attemptId]) expect(reports.join('\n')).not.toContain(secret);
    expect(relay.reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({ stage, errorType: 'UpstashError', relayOutcome: 'unconfirmed' }),
      expect.objectContaining({ message: expect.stringContaining('[Redacted]') }),
    );
  });
});

describe('relay settlement around the relay write', () => {
  it.each([
    ['before it commits', [{ commits: false }]],
    ['while the store keeps failing', [{ commits: false }, { commits: false }]],
  ] as const)('issues the first-party session when the external relay write throws %s', async (_case, faults) => {
    const relay = await openExternalRelay();
    relay.faults.push(...faults);
    successfulDiscord();

    const result = await relay.callback();

    await expect(decryptDiscordSessionToken(result.sessionToken!, config)).resolves.toMatchObject({ username: 'dao_user' });
    expect(await result.response.text()).not.toContain(result.sessionToken!);
  });

  it('settles a DPoP attempt as failed when its grant cannot be minted', async () => {
    const relay = await openDpopRelay(() => 'not-a-consumer-subject');
    successfulDiscord();

    const result = await relay.callback();

    expect(result.response.status).toBe(400);
    expect(relay.reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'dpop-grant' }), expect.any(Error));
    await expect(relay.poll()).resolves.toBe('failed');
  });
});
