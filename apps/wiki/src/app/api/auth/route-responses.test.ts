import {
  AUTH_FAILURE_ID_HEADER,
  DAOYUAN_WIKI_LEGAL_VERSION,
  encodeDpopTokenExchangeRequest,
  AUTH_BROWSER_SCHEMA_VERSION,
  encodeEmbedCookieProbeRequest,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { createHash } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({
  expiresAt: '2026-10-21T00:05:00.000Z',
  pollSecret: 'p'.repeat(43),
  attemptId: 'a'.repeat(32),
  /** Set by a test to fail a route partway through. */
  redeemFailure: undefined as Error | undefined,
  exchangeOutcome: undefined as unknown,
}));

vi.mock('@daoyuan/auth/wiki/dpop-consumer', async (importOriginal) => {
  const contracts = await import('@daoyuan/auth/contracts');
  const attempt = contracts.encodeBoundDpopAttempt({
    attemptId: fixtures.attemptId,
    consumerPolicyId: contracts.WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    jkt: 'j'.repeat(43),
    legalVersion: contracts.DAOYUAN_WIKI_LEGAL_VERSION,
  });
  return {
    ...await importOriginal<typeof import('@daoyuan/auth/wiki/dpop-consumer')>(),
    parseDpopAttemptCreateRequest: async () => attempt,
    createDpopConsumerAttempt: async () => ({
      attempt,
      pollSecret: fixtures.pollSecret,
      expiresAt: fixtures.expiresAt,
      startUrl: `https://daoyuan.mayuworld.com/api/auth/discord/start?mode=dpop&attemptId=${fixtures.attemptId}`,
    }),
    parseDpopAttemptResultRequest: async () => ({ attempt, pollSecret: fixtures.pollSecret }),
    pollDpopConsumerAttempt: async () => ({ kind: 'pending' }),
    exchangeDpopConsumerToken: async () => fixtures.exchangeOutcome ?? ({
      kind: 'success',
      value: {
        consumerPolicyId: contracts.WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        tokenType: 'DPoP',
        accessToken: 'access.payload.signature',
        expiresAt: fixtures.expiresAt,
      },
    }),
  };
});
vi.mock('@daoyuan/auth/wiki/external-embed', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/external-embed')>(),
  parseExternalAuthAttemptCreateRequest: async () => ({ returnTo: '/embed/applause', legalVersion: 'fixture' }),
  createExternalEmbedAuthAttempt: async () => ({
    attemptId: fixtures.attemptId,
    pollSecret: fixtures.pollSecret,
    expiresAt: fixtures.expiresAt,
    startUrl: `https://daoyuan.mayuworld.com/api/auth/discord/start?mode=external&attemptId=${fixtures.attemptId}`,
  }),
  parseExternalAuthAttemptResultRequest: async () => ({ attemptId: fixtures.attemptId, pollSecret: fixtures.pollSecret }),
  pollExternalEmbedAuthAttempt: async () => ({ kind: 'pending' }),
}));
vi.mock('@daoyuan/auth/wiki/embed-session', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/embed-session')>(),
  redeemEmbedGrant: async () => {
    if (fixtures.redeemFailure) throw fixtures.redeemFailure;
    return null;
  },
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeDpopAttemptRepository: () => ({}),
  createRuntimeDpopReplayPort: () => ({}),
  createRuntimeExternalEmbedAttemptRepository: () => ({}),
  createRuntimeEmbedGrantRepository: () => ({}),
}));

import { GET as readAvatar } from './discord/avatar/route';
import { GET as startDiscordAttempt, POST as startDiscordOAuth } from './discord/start/route';
import { POST as pollDpopAttempt } from './dpop/attempt/result/route';
import { POST as createDpopAttempt } from './dpop/attempt/route';
import { POST as exchangeDpopToken } from './dpop/token/route';
import { POST as bootstrapEmbed } from './embed/bootstrap/route';
import { POST as probeEmbedCookie } from './embed/cookie-probe/route';
import { POST as pollExternalAttempt } from './embed/external/attempt/result/route';
import { POST as createExternalAttempt } from './embed/external/attempt/route';
import { DELETE as clearEmbedFallback, PUT as synchronizeEmbedFallback } from './embed/fallback/route';
import { POST as logout } from './logout/route';
import { GET as readSession } from './session/route';

// Shipped Auth route responses: every route keeps the exact status, headers
// and body bytes of its attestation failure, its service failure and its own
// answer. The Discord callback answers failures through its OAuth result page.

const ORIGIN = 'https://daoyuan.mayuworld.com';
const FAILURE_ID = '<failure-id>';

type Envelope = Readonly<{
  status: number;
  headers: Readonly<Record<string, string>>;
  cookies: readonly string[];
  /** HTML pages are pinned by the SHA-256 of their bytes. */
  body: string;
}>;

type RouteCase = Readonly<{
  name: string;
  handler: (request: NextRequest) => Response | Promise<Response>;
  method: string;
  path: string;
  /** Body or form of a request that reaches the route's service work. */
  body?: unknown;
  form?: true;
  attested: boolean;
}>;

const NO_STORE = Object.freeze({
  'cache-control': 'private, no-store',
  'cloudflare-cdn-cache-control': 'no-store',
});
const OAUTH_START_PAGE_HEADERS = Object.freeze({
  ...NO_STORE,
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'content-type': 'text/html; charset=utf-8',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
});
const OAUTH_START_ERROR_PAGE = 'sha256:d4e1c0ba1cafa959380569ae7e353fb7a6f2465e18a4b8537dceaa1be6ed0890';
const OAUTH_START_UNAVAILABLE_PAGE = 'sha256:5bdcd15140cbd96316c7ba35b9530b27e61a377858d2cdc345a0aba6357c83cb';
const CLEARED = Object.freeze({
  primary: '__Host-daoyuan-session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Secure; HttpOnly; SameSite=none',
  embed: '__Host-daoyuan-embed-session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Secure; HttpOnly; SameSite=none; Partitioned',
  probe: '__Host-daoyuan-embed-cookie-probe-cccccccccccccccc=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Secure; HttpOnly; SameSite=none; Partitioned',
});

function json(status: number, data: unknown, schemaVersion = 2, headers: Readonly<Record<string, string>> = {}): Envelope {
  return {
    status,
    headers: { ...NO_STORE, 'content-type': 'application/json', ...headers },
    cookies: [],
    body: JSON.stringify({ schemaVersion, data }),
  };
}

function empty(status: number, cookies: readonly string[] = []): Envelope {
  return {
    status,
    headers: { ...NO_STORE, ...(cookies.length === 0 ? {} : { 'x-middleware-set-cookie': cookies.join(',') }) },
    cookies,
    body: '',
  };
}

function withCookies(envelope: Envelope, cookies: readonly string[]): Envelope {
  return { ...envelope, headers: { ...envelope.headers, 'x-middleware-set-cookie': cookies.join(',') }, cookies };
}

const FAILURE_HEADER = { [AUTH_FAILURE_ID_HEADER.toLowerCase()]: FAILURE_ID };
const FORBIDDEN = json(403, { error: 'FORBIDDEN' });
const UNAVAILABLE = json(503, { error: 'AUTH_UNAVAILABLE' }, 2, FAILURE_HEADER);
const INVALID_REQUEST = json(400, { error: 'INVALID_REQUEST' });
const ATTEMPT = {
  schemaVersion: 2,
  data: {
    attemptId: 'a'.repeat(32),
    consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    jkt: 'j'.repeat(43),
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
  },
};
const START_URL = `${ORIGIN}/api/auth/discord/start`;

type Expected = Readonly<{
  forbidden?: Envelope;
  unavailable: Readonly<{ operation: string; stage: string; response?: Envelope }>;
  answer: Envelope;
}>;

const EXPECTED: Readonly<Record<string, Expected>> = {
  'GET session': {
    unavailable: { operation: 'read_session', stage: 'config' },
    answer: json(200, { authenticated: false, reason: 'cookie-missing' }),
  },
  'POST logout': {
    unavailable: { operation: 'logout', stage: 'config' },
    answer: empty(204, [CLEARED.primary, CLEARED.embed]),
  },
  'GET discord/avatar': {
    unavailable: { operation: 'read_discord_avatar', stage: 'config' },
    answer: empty(401),
  },
  'POST discord/start': {
    unavailable: { operation: 'start_discord_oauth', stage: 'config' },
    answer: INVALID_REQUEST,
  },
  'POST discord/start form': {
    forbidden: { status: 403, headers: OAUTH_START_PAGE_HEADERS, cookies: [], body: OAUTH_START_ERROR_PAGE },
    unavailable: {
      operation: 'start_discord_oauth',
      stage: 'config',
      response: {
        status: 503,
        headers: { ...OAUTH_START_PAGE_HEADERS, ...FAILURE_HEADER },
        cookies: [],
        body: OAUTH_START_UNAVAILABLE_PAGE,
      },
    },
    answer: { status: 400, headers: OAUTH_START_PAGE_HEADERS, cookies: [], body: OAUTH_START_ERROR_PAGE },
  },
  'GET discord/start': {
    unavailable: { operation: 'start_discord_attempt', stage: 'config' },
    answer: INVALID_REQUEST,
  },
  'POST dpop/attempt': {
    unavailable: { operation: 'create_dpop_attempt', stage: 'config' },
    answer: json(201, {
      attempt: ATTEMPT,
      pollSecret: 'p'.repeat(43),
      expiresAt: '2026-10-21T00:05:00.000Z',
      startUrl: `${START_URL}?mode=dpop&attemptId=${'a'.repeat(32)}`,
    }),
  },
  'POST dpop/attempt/result': {
    unavailable: { operation: 'poll_dpop_attempt', stage: 'config' },
    answer: json(200, { status: 'pending' }),
  },
  'POST dpop/token': {
    unavailable: {
      operation: 'exchange_dpop_token',
      stage: 'exchange',
      response: json(503, { error: 'service-unavailable' }, 2, FAILURE_HEADER),
    },
    answer: json(200, {
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      tokenType: 'DPoP',
      accessToken: 'access.payload.signature',
      expiresAt: '2026-10-21T00:05:00.000Z',
    }),
  },
  'POST embed/bootstrap': {
    unavailable: { operation: 'bootstrap_embed_session', stage: 'config' },
    answer: json(401, { error: 'UNAUTHORIZED' }),
  },
  'POST embed/cookie-probe': {
    unavailable: { operation: 'probe_embed_cookie', stage: 'config' },
    answer: withCookies(json(200, { operation: 'confirmed', cookieRoundTrip: 'unavailable' }, 1), [CLEARED.probe]),
  },
  'POST embed/external/attempt': {
    unavailable: { operation: 'create_external_embed_attempt', stage: 'config' },
    answer: json(201, {
      attemptId: 'a'.repeat(32),
      pollSecret: 'p'.repeat(43),
      expiresAt: '2026-10-21T00:05:00.000Z',
      startUrl: `${START_URL}?mode=external&attemptId=${'a'.repeat(32)}`,
    }),
  },
  'POST embed/external/attempt/result': {
    unavailable: { operation: 'poll_external_embed_attempt', stage: 'config' },
    answer: json(200, { status: 'pending' }),
  },
  'PUT embed/fallback': {
    unavailable: { operation: 'synchronize_embed_fallback', stage: 'config' },
    answer: empty(401),
  },
  'DELETE embed/fallback': {
    unavailable: { operation: 'clear_embed_fallback', stage: 'config' },
    answer: empty(204, [CLEARED.embed]),
  },
};

function request({ method, path, body, form, attested }: RouteCase): NextRequest {
  return new NextRequest(`${ORIGIN}/api/auth/${path}`, {
    method,
    headers: {
      ...(attested ? { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' } : {}),
      ...(body === undefined ? {} : {
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      }),
      DPoP: 'proof.header.signature',
    },
    ...(body === undefined ? {} : {
      body: form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body),
    }),
  });
}

function routeCase(name: string): RouteCase {
  const found = routes.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Unknown route case ${name}`);
  return found;
}

function failureReport(output: { mock: { calls: unknown[][] } }) {
  expect(output.mock.calls).toHaveLength(1);
  return JSON.parse(String(output.mock.calls[0]?.[0])) as { failureId: string; operation: string; stage: string };
}

async function envelope(response: Response, failureId?: string): Promise<Envelope> {
  const headers: Record<string, string> = {};
  for (const [name, value] of response.headers) {
    if (name === 'set-cookie') continue;
    headers[name] = failureId !== undefined && value === failureId ? FAILURE_ID : value;
  }
  const body = await response.text();
  return {
    status: response.status,
    headers,
    cookies: response.headers.getSetCookie(),
    body: headers['content-type']?.startsWith('text/html')
      ? `sha256:${createHash('sha256').update(body).digest('hex')}`
      : body,
  };
}

function configure(valid: boolean): void {
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
  vi.stubEnv('DAOYUAN_AUTH_ORIGIN', ORIGIN);
  vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', valid ? Buffer.alloc(32, 3).toString('base64') : 'invalid-secret-value');
  vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', valid ? '123456789012345678' : '');
  vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', valid ? 'discord-secret' : '');
}

const embedBootstrap = { schemaVersion: AUTH_BROWSER_SCHEMA_VERSION, data: { grant: 'g'.repeat(32) } };
const tokenExchange = encodeDpopTokenExchangeRequest({
  grant: 'grant.payload.signature',
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
});

const routes: readonly RouteCase[] = [
  { name: 'GET session', handler: readSession, method: 'GET', path: 'session', attested: false },
  { name: 'POST logout', handler: logout, method: 'POST', path: 'logout', attested: true },
  { name: 'GET discord/avatar', handler: readAvatar, method: 'GET', path: 'discord/avatar', attested: false },
  { name: 'POST discord/start', handler: startDiscordOAuth, method: 'POST', path: 'discord/start', body: {}, attested: true },
  { name: 'POST discord/start form', handler: startDiscordOAuth, method: 'POST', path: 'discord/start', body: {}, form: true, attested: true },
  { name: 'GET discord/start', handler: startDiscordAttempt, method: 'GET', path: 'discord/start', attested: false },
  { name: 'POST dpop/attempt', handler: createDpopAttempt, method: 'POST', path: 'dpop/attempt', body: {}, attested: true },
  { name: 'POST dpop/attempt/result', handler: pollDpopAttempt, method: 'POST', path: 'dpop/attempt/result', body: {}, attested: true },
  { name: 'POST dpop/token', handler: exchangeDpopToken, method: 'POST', path: 'dpop/token', body: tokenExchange, attested: false },
  { name: 'POST embed/bootstrap', handler: bootstrapEmbed, method: 'POST', path: 'embed/bootstrap', body: embedBootstrap, attested: true },
  {
    name: 'POST embed/cookie-probe',
    handler: probeEmbedCookie,
    method: 'POST',
    path: 'embed/cookie-probe',
    body: encodeEmbedCookieProbeRequest({ operation: 'confirm', challenge: 'c'.repeat(43) }),
    attested: true,
  },
  { name: 'POST embed/external/attempt', handler: createExternalAttempt, method: 'POST', path: 'embed/external/attempt', body: {}, attested: true },
  { name: 'POST embed/external/attempt/result', handler: pollExternalAttempt, method: 'POST', path: 'embed/external/attempt/result', body: {}, attested: true },
  { name: 'PUT embed/fallback', handler: synchronizeEmbedFallback, method: 'PUT', path: 'embed/fallback', attested: true },
  { name: 'DELETE embed/fallback', handler: clearEmbedFallback, method: 'DELETE', path: 'embed/fallback', attested: true },
];

afterEach(() => {
  fixtures.redeemFailure = undefined;
  fixtures.exchangeOutcome = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Auth route responses', () => {
  it.each(routes.filter(({ attested }) => attested))('rejects an unattested $name before any work', async (route) => {
    configure(false);
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await route.handler(request({ ...route, attested: false }));

    expect(await envelope(response)).toEqual(EXPECTED[route.name]?.forbidden ?? FORBIDDEN);
    expect(output).not.toHaveBeenCalled();
  });

  it.each(routes)('answers a $name service failure with its correlated failure ID', async (route) => {
    configure(false);
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await route.handler(request(route));

    const record = failureReport(output);
    const { response: expected = UNAVAILABLE, ...report } = EXPECTED[route.name]!.unavailable;
    expect({ operation: record.operation, stage: record.stage }).toEqual(report);
    expect(await envelope(response, record.failureId)).toEqual(expected);
  });

  it.each(routes)('keeps the $name answer', async (route) => {
    configure(true);

    const response = await route.handler(request(route));

    expect(await envelope(response)).toEqual(EXPECTED[route.name]!.answer);
  });

  it('reports the step that failed partway through a route', async () => {
    configure(true);
    fixtures.redeemFailure = new Error('grant store unavailable');
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bootstrap = routeCase('POST embed/bootstrap');

    const response = await bootstrap.handler(request(bootstrap));

    const record = failureReport(output);
    expect({ operation: record.operation, stage: record.stage })
      .toEqual({ operation: 'bootstrap_embed_session', stage: 'redeem_grant' });
    expect(await envelope(response, record.failureId)).toEqual(UNAVAILABLE);
  });

  it('answers a reported token exchange outage like a thrown one', async () => {
    configure(true);
    fixtures.exchangeOutcome = { kind: 'error', error: 'service-unavailable', cause: new Error('security store unavailable') };
    using output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exchange = routeCase('POST dpop/token');

    const response = await exchange.handler(request(exchange));

    const record = failureReport(output);
    expect({ operation: record.operation, stage: record.stage })
      .toEqual({ operation: 'exchange_dpop_token', stage: 'exchange' });
    expect(await envelope(response, record.failureId)).toEqual(EXPECTED['POST dpop/token']!.unavailable.response);
  });
});
