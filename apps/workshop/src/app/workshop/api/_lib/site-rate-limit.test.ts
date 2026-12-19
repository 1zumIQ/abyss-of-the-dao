import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { derivePseudonymousConsumerSubject } from '@daoyuan/auth/server/dpop-consumer';
import { parseAuthSessionRuntimeConfigSchema } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { ENVIRONMENT } from '@daoyuan/auth/testing/dpop-consumer-request';
import { createSanitizedWorkshopFailure, workshopFailureFingerprint } from '@daoyuan/workshop-observability/failure';
import { enrichWorkshopFailureContext } from '@daoyuan/workshop-observability/server/failure-phase';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ports = vi.hoisted(() => ({
  admit: vi.fn<typeof import('@/platform/providers/site-rate-limit').admitWorkshopSiteRequest>(),
  database: vi.fn(),
  readProfile: vi.fn(async () => null),
  operatorProfile: vi.fn(),
}));

vi.mock('@/platform/providers/site-rate-limit', () => ({ admitWorkshopSiteRequest: ports.admit }));
vi.mock('@/platform/database', () => ({ withWorkshopDb: ports.database }));
vi.mock('@daoyuan/workshop-governance/identity/server/drizzle-read-only-profile-persistence', async (original) => ({
  ...await original<typeof import('@daoyuan/workshop-governance/identity/server/drizzle-read-only-profile-persistence')>(),
  createDrizzleReadOnlyProfilePersistence: () => ({
    findProfile: ports.readProfile,
    withReadOnlyProfile: ports.readProfile,
  }),
}));
vi.mock('@daoyuan/workshop-governance/identity/server/operator-profile', async (original) => ({
  ...await original<typeof import('@daoyuan/workshop-governance/identity/server/operator-profile')>(),
  createDrizzleWorkshopOperatorReadOnlyActors: () => ({
    readActor: ports.readProfile,
    withReadOnlyActor: ports.readProfile,
  }),
  createDrizzleWorkshopOperatorProfileReader: () => ({ readAdministrator: ports.operatorProfile }),
}));

import { GET as dashboard } from '../authoring/dashboard/packages/route';
import { PUT as saveDraftBasic } from '../drafts/[draftId]/basic/route';
import { GET as operatorWhoami } from '../operator/whoami/route';
import { GET as reviewQueue } from '../review/submissions/route';
import { GET as adminPackages } from '../admin/packages/route';
import { workshopPageRequestIdentity } from '../../_lib/private-page-request';
import { workshopReadOnlyRequestIdentity } from '../../_lib/read-only-request-identity';

const origin = ENVIRONMENT.DAOYUAN_AUTH_ORIGIN;
const hmacSecret = Buffer.alloc(32, 7);
const discordId = '123456789012345678';
const subject = derivePseudonymousConsumerSubject(discordId, { hmacSecret, environment: 'preview' });
const dashboardPath = '/workshop/api/authoring/dashboard/packages';
const reviewQueuePath = '/workshop/api/review/submissions';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftPath = `/workshop/api/drafts/${draftId}/basic`;

async function cookieHeader(source: 'primary' | 'embed' = 'primary') {
  const config = parseAuthSessionRuntimeConfigSchema(ENVIRONMENT).config;
  if (!config) throw new Error('Fixture session configuration is invalid');
  const { token } = await createDiscordSessionToken({
    id: discordId, username: 'fixture', displayName: 'Fixture', avatarHash: null,
  }, config, DAOYUAN_WIKI_LEGAL_VERSION);
  return `${source === 'primary' ? config.primaryCookieName : config.embedCookieName}=${token}`;
}

beforeEach(() => {
  for (const [key, value] of Object.entries(ENVIRONMENT)) vi.stubEnv(key, value);
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('PUBLIC_SITE_ORIGIN', origin);
  vi.stubEnv('CONSUMER_SUBJECT_HMAC_SECRET', hmacSecret.toString('base64'));
  vi.stubEnv('DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING', JSON.stringify({
    schemaVersion: 1,
    data: { active: { keyVersion: 1, key: Buffer.alloc(32, 1).toString('base64') }, retained: [] },
  }));
  vi.stubEnv('DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY', JSON.stringify({
    schemaVersion: 1,
    data: { keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') },
  }));
  vi.clearAllMocks();
  ports.admit.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

describe('Workshop business API site quota', () => {
  it('uses one verified subject across authoring and review, and stops before the denied read', async () => {
    const cookie = await cookieHeader();
    ports.admit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({
      allowed: false, retryAfterSeconds: 13,
    });

    const first = await dashboard(new Request(origin + dashboardPath, { headers: { Cookie: cookie } }));
    expect(first.status).toBe(200);

    const second = await reviewQueue(new Request(origin + reviewQueuePath, { headers: { Cookie: cookie } }));
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBe('13');
    expect(second.headers.get('cache-control')).toBe('private, no-store');
    expect(await second.json()).toMatchObject({ schemaVersion: 1, data: { code: 'RATE_LIMITED' } });
    expect(ports.admit.mock.calls.map(([identity]) => identity)).toEqual([subject, subject]);
    expect(ports.readProfile).toHaveBeenCalledOnce();
  });

  it('shares the operator bucket between business routes and whoami without consuming a user bucket', async () => {
    const operatorToken = Buffer.alloc(32, 8).toString('base64url');
    vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_TOKEN', operatorToken);
    vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID', '01890d57-02d8-7cc1-98a1-123456789abc');
    ports.admit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({
      allowed: false, retryAfterSeconds: 13,
    });
    const headers = { Authorization: `Bearer ${operatorToken}` };

    await dashboard(new Request(origin + dashboardPath, { headers }));
    const denied = await operatorWhoami(new Request(origin + '/workshop/api/operator/whoami', { headers }));
    expect(denied.status).toBe(429);
    expect(ports.operatorProfile).not.toHaveBeenCalled();
    expect(ports.admit).toHaveBeenCalledTimes(2);
    const [operatorSubject, whoamiSubject] = ports.admit.mock.calls.map(([identity]) => identity);
    expect(operatorSubject).toMatch(/^[a-f0-9]{64}$/u);
    expect(whoamiSubject).toBe(operatorSubject);
    expect(operatorSubject).not.toBe(subject);
  });

  it('keeps anonymous and forged Cookie requests out of Redis', async () => {
    await dashboard(new Request(origin + dashboardPath));
    const cookie = await cookieHeader();
    await dashboard(new Request(origin + dashboardPath, { headers: { Cookie: `${cookie}invalid` } }));

    expect(ports.admit).not.toHaveBeenCalled();
  });

  it('does not charge an embed session rejected by the existing administration gate', async () => {
    const response = await adminPackages(new Request(origin + '/workshop/api/admin/packages', {
      headers: { Cookie: await cookieHeader('embed') },
    }));
    expect(response.status).toBe(401);
    expect(ports.admit).not.toHaveBeenCalled();
  });

  it('charges once when multiple operations resolve the actor of the same HTTP request', async () => {
    const request = new Request(origin + dashboardPath, { headers: { Cookie: await cookieHeader() } });
    ports.admit.mockResolvedValue({ allowed: true });

    await Promise.all([
      workshopReadOnlyRequestIdentity.readActor(request),
      workshopReadOnlyRequestIdentity.readActor(request),
    ]);

    expect(ports.admit).toHaveBeenCalledExactlyOnceWith(subject, process.env);
  });

  it('keeps authenticated page reads outside the API allowance', async () => {
    await workshopPageRequestIdentity.readActor(new Request(origin + '/workshop/authoring', {
      headers: { Cookie: await cookieHeader() },
    }));
    expect(ports.readProfile).toHaveBeenCalledOnce();
    expect(ports.admit).not.toHaveBeenCalled();
  });

  it('preserves cross-origin write rejection and fails unavailable before a legitimate mutation', async () => {
    const cookie = await cookieHeader();
    const context = { params: Promise.resolve({ draftId }) };
    const request = (source: string) => new Request(origin + draftPath, {
      method: 'PUT',
      headers: { Origin: source, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schemaVersion: 1,
        data: { expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: [] },
      }),
    });

    expect((await saveDraftBasic(request('https://different.example'), context)).status).toBe(403);
    expect(ports.admit).not.toHaveBeenCalled();

    ports.admit.mockRejectedValueOnce(new Error('Redis unavailable'));
    const response = await saveDraftBasic(request(origin), context);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(ports.admit).toHaveBeenCalledExactlyOnceWith(subject, process.env);
    expect(ports.database).not.toHaveBeenCalled();
  });
});

describe('Workshop business API site quota on a slow or failing Redis', () => {
  const redisToken = 'quota-redis-token';
  // Each entry point names the port its business work reaches after admission.
  const entryPoints = [
    ['read', ports.readProfile, async () => dashboard(new Request(origin + dashboardPath, {
      headers: { Cookie: await cookieHeader() },
    }))],
    ['mutation', ports.database, async () => saveDraftBasic(new Request(origin + draftPath, {
      method: 'PUT',
      headers: { Origin: origin, Cookie: await cookieHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schemaVersion: 1,
        data: { expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: [] },
      }),
    }), { params: Promise.resolve({ draftId }) })],
  ] as const;

  /** Upstash REST answers per HTTP attempt; a reply admits the first request of a window. */
  function stubUpstash(...attempts: Array<'reply' | 'network failure' | 'no reply' | 'redis error'>) {
    const fetch = vi.fn((_url: unknown, init: RequestInit) => {
      const attempt = attempts.shift() ?? 'reply';
      if (attempt === 'reply') return Promise.resolve(Response.json({ result: [1, 120] }));
      if (attempt === 'redis error') return Promise.resolve(Response.json({ error: 'WRONGPASS invalid password' }));
      if (attempt === 'network failure') return Promise.reject(new TypeError('network failure'));
      return new Promise<never>((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
      });
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  const failures: NonNullable<ReturnType<typeof createSanitizedWorkshopFailure>>[] = [];
  let provider: typeof import('@/platform/providers/site-rate-limit');
  /** Runs the Redis attempt deadlines when a test moves time. */
  let clock: TestRunner | undefined;

  /** Admits through the real limiter, whose attempt deadlines run on a virtual clock. */
  function useVirtualClock(): TestRunner {
    const test = makeTestRunner();
    clock = test;
    ports.admit.mockImplementation((identity, environment) => provider.admitWorkshopSiteRequest(
      identity, environment, { runner: test.runner },
    ));
    return test;
  }

  beforeEach(async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://workshop-quota.example');
    vi.stubEnv('KV_REST_API_TOKEN', redisToken);
    provider = await vi.importActual<typeof import('@/platform/providers/site-rate-limit')>(
      '@/platform/providers/site-rate-limit',
    );
    ports.admit.mockImplementation(provider.admitWorkshopSiteRequest);
    failures.length = 0;
    installWorkshopFailureReporter((error, context) => {
      const failure = createSanitizedWorkshopFailure(
        error, 'cloudflare-worker', enrichWorkshopFailureContext(error, context), 'production',
      );
      if (failure) failures.push(failure);
      return failure;
    });
  });

  afterEach(async () => {
    await clock?.dispose();
    clock = undefined;
    installWorkshopFailureReporter(() => undefined);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(entryPoints)('admits the %s after one dropped Redis attempt', async (_kind, business, send) => {
    const fetch = stubUpstash('network failure', 'reply');

    await send();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(business).toHaveBeenCalled();
    expect(failures).not.toContainEqual(expect.objectContaining({ operation: 'admit_site_request' }));
  });

  it.each(entryPoints)('fails the %s closed with an actionable 503 when Redis never replies', async (_kind, business, send) => {
    const test = useVirtualClock();
    const fetch = stubUpstash('no reply', 'no reply');

    const pending = send();
    for (const attempt of [1, 2]) {
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(attempt));
      // The attempt's deadline is the only sleep on the clock.
      await test.advance(await test.nextWakeUp());
    }
    const response = await pending;

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ schemaVersion: 1, data: expect.objectContaining({ code: 'SERVICE_UNAVAILABLE' }) });
    expect(body).not.toMatch(new RegExp(`${redisToken}|workshop-quota|TimeoutError|site_rate_limit`, 'u'));
    expect(failures).toMatchObject([{
      operation: 'admit_site_request',
      // The kind says no attempt got a reply; the 2 s phase spans both 1 s attempts.
      error: { kind: 'SiteRateLimitUnavailable', phase: 'site_rate_limit', classification: 'network_timeout', durationMs: 2_000 },
    }]);
    expect(business).not.toHaveBeenCalled();
  });

  it('groups a Redis error reply after a dropped attempt with the direct reply, not with stalls', async () => {
    const [, , send] = entryPoints[0];
    const fingerprints: string[][] = [];
    for (const attempts of [['redis error'], ['network failure', 'redis error']] as const) {
      stubUpstash(...attempts);
      failures.length = 0;
      expect((await send()).status).toBe(503);
      expect(failures).toHaveLength(1);
      fingerprints.push(workshopFailureFingerprint(failures[0]!));
    }

    expect(fingerprints[1]).toEqual(fingerprints[0]);
    expect(fingerprints[1]).not.toContain('SiteRateLimitUnavailable');
  });
});
