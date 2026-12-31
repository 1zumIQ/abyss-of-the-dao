import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
} from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { readAuthSessionRuntimeConfig } from '@/platform/auth/server';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  derivePseudonymousConsumerSubject,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  authenticateDpopConsumerRequest,
  mintDpopConsumerAccessToken,
} from '@daoyuan/auth/wiki/dpop-consumer';

import {
  getApplauseRuntimeServices,
  resetApplauseRuntimeForTests,
  createWikiApplauseHandlers as createApplauseHandlers,
} from '@/platform/applause';
import { createServerFailureRecord, type ServerFailureRecord } from '@daoyuan/monitoring/failure-record';
import { runPromise } from '@daoyuan/effect-kit/run';

const NOW = new Date('2026-07-23T08:00:00.000Z');
const CONFIG = {
  environment: 'development' as AuthEnvironment,
  sessionSecret: Buffer.alloc(32, 4),
  authOrigin: 'https://wiki.example',
};
const DISCORD_SUBJECT = '123456789012345678';
const SUBJECT_SECRET = Buffer.alloc(32, 9);
const SUBJECT = derivePseudonymousConsumerSubject(DISCORD_SUBJECT, {
  environment: CONFIG.environment,
  hmacSecret: SUBJECT_SECRET,
});

const { setIfAbsentWithExpiry, admit } = vi.hoisted(() => ({
  setIfAbsentWithExpiry: vi.fn(),
  admit: vi.fn(),
}));

vi.mock('@/platform/redis/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/redis/server')>(),
  createWikiRedisStore: () => ({
    setIfAbsentWithExpiry,
    createScript: () => ({ async execute() { throw new Error('Unexpected applause storage call'); } }),
  }),
}));

vi.mock('@daoyuan/redis/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/redis/server')>(),
  createUpstashSiteRateLimiter: () => admit,
}));

function replayPort(): DpopConsumerReplayPort {
  return { claimProof: vi.fn(async () => true) };
}

async function credential() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const publicJwk = await exportJWK(publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  const minted = await runPromise(mintDpopConsumerAccessToken(
    WIKI_APPLAUSE_CONSUMER_POLICY,
    SUBJECT,
    jkt,
    DAOYUAN_WIKI_LEGAL_VERSION,
    CONFIG,
    NOW,
  ));
  return { accessToken: minted.accessToken, privateKey, publicJwk, jkt };
}

async function proof(
  input: Awaited<ReturnType<typeof credential>>,
  overrides: Partial<{
    htm: string;
    htu: string;
    iat: number;
    jti: string;
    ath: string;
  }> = {},
): Promise<string> {
  const claims = {
    htm: 'GET',
    htu: 'https://wiki.example/api/v1/characters/applause/quota',
    iat: NOW.getTime() / 1_000,
    jti: 'proof_jti_1234567890123456',
    ath: createHash('sha256').update(input.accessToken).digest('base64url'),
    ...overrides,
  };
  return new SignJWT(claims)
    .setProtectedHeader({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: input.publicJwk,
    })
    .sign(input.privateKey);
}

function request(
  credentialValue: Awaited<ReturnType<typeof credential>>,
  proofValue: string,
  input: {
    method?: string;
    origin?: string;
    path?: string;
    accessToken?: string;
  } = {},
): Request {
  return new Request(
    `${input.origin ?? 'https://wiki.example'}${input.path ?? '/api/v1/characters/applause/quota?characterId=52'}`,
    {
      method: input.method ?? 'GET',
      headers: {
        Authorization: `DPoP ${input.accessToken ?? credentialValue.accessToken}`,
        DPoP: proofValue,
      },
    },
  );
}

describe('DPoP protected applause resource verifier', () => {
  it('accepts an exact registered request and binds token, key, proof and replay state', async () => {
    const value = await credential();
    const repository = replayPort();
    const result = await authenticateDpopConsumerRequest(
      request(value, await proof(value)),
      CONFIG,
      repository,
      NOW,
    );

    expect(result).toEqual({
      kind: 'authenticated',
      subject: SUBJECT,
    });
    expect(repository.claimProof).toHaveBeenCalledWith({
      policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      jkt: value.jkt,
      proofId: 'proof_jti_1234567890123456',
      ttlSeconds: 71,
    });
  });

  it('binds htu to the canonical public origin behind a local reverse proxy', async () => {
    const value = await credential();
    const repository = replayPort();
    const result = await authenticateDpopConsumerRequest(
      request(value, await proof(value), {
        origin: 'http://localhost:49462',
      }),
      CONFIG,
      repository,
      NOW,
    );

    expect(result).toEqual({
      kind: 'authenticated',
      subject: SUBJECT,
    });
  });

  it.each([
    ['method', { method: 'POST' }, { htm: 'GET' }, 'request-not-allowed'],
    ['path', { path: '/api/v1/characters/applause' }, {}, 'request-not-allowed'],
    ['htu', {}, { htu: 'https://wiki.example/api/v1/characters/applause' }, 'proof-url'],
    ['ath', {}, { ath: 'x'.repeat(43) }, 'proof-token-hash'],
    ['future iat', {}, { iat: NOW.getTime() / 1_000 + 10 }, 'proof-stale'],
    ['stale iat', {}, { iat: NOW.getTime() / 1_000 - 70 }, 'proof-stale'],
  ] as const)('rejects a %s mismatch', async (_name, requestInput, proofOverrides, reason) => {
    const value = await credential();
    const repository = replayPort();
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value, proofOverrides), requestInput),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized', reason });
    expect(repository.claimProof).not.toHaveBeenCalled();
  });

  it('rejects a proof signed by another key and a replayed jti', async () => {
    const value = await credential();
    const other = await credential();
    const repository = replayPort();

    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(other, {
        ath: createHash('sha256').update(value.accessToken).digest('base64url'),
      })),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized', reason: 'proof-key-mismatch' });

    vi.mocked(repository.claimProof).mockResolvedValueOnce(false);
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value)),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized', reason: 'proof-replayed' });
  });

});

describe('Applause authentication diagnostics through runtime composition', () => {
  // The runtime checks DPoP tokens and proofs, minted at NOW, against this clock.
  const runtimeServices = () => getApplauseRuntimeServices({ now: () => NOW });

  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
    vi.stubEnv('DAOYUAN_DEPLOYMENT_ENV', 'development');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', CONFIG.sessionSecret.toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', CONFIG.authOrigin);
    vi.stubEnv('CONSUMER_SUBJECT_HMAC_SECRET', SUBJECT_SECRET.toString('base64'));
    vi.stubEnv('KV_REST_API_URL', 'https://private.redis.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'private-redis-token');
    setIfAbsentWithExpiry.mockReset().mockResolvedValue(true);
    admit.mockReset().mockResolvedValue({ allowed: true });
    resetApplauseRuntimeForTests();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetApplauseRuntimeForTests();
  });

  it('shares the verified Cookie subject with DPoP across quota and writes', async () => {
    const runtime = runtimeServices();
    const readQuota = vi.spyOn(runtime.repository, 'readQuota').mockResolvedValue({
      appliedDelta: 27, characters: [], redisNowMs: NOW.getTime(),
      resetAtMs: Date.parse('2026-07-23T16:00:00.000Z'),
    });
    const apply = vi.spyOn(runtime.repository, 'apply');
    admit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 17 });
    const handler = createApplauseHandlers({
      getRuntimeServices: () => runtime,
      now: () => NOW,
      isAttestedBrowserWrite: () => true,
      // Pin the 1% RATE_LIMITED log sampling off; this test asserts the
      // response contract, not logging.
      random: () => 1,
    });
    const config = readAuthSessionRuntimeConfig();
    const session = await createDiscordSessionToken({
      id: DISCORD_SUBJECT, username: 'fixture_user', displayName: 'Fixture User', avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const quota = await handler.quotaGet(new Request(`${CONFIG.authOrigin}/api/v1/characters/applause/quota`, {
      headers: { Cookie: `${config.primaryCookieName}=${session.token}` },
    }));
    expect(quota.status).toBe(204);
    expect(readQuota).toHaveBeenCalledWith(SUBJECT, undefined);

    const credentialValue = await credential();
    const path = '/api/v1/characters/applause';
    const write = await handler.post(request(
      credentialValue,
      await proof(credentialValue, { htm: 'POST', htu: `${CONFIG.authOrigin}${path}` }),
      { method: 'POST', path },
    ));
    expect(write.status).toBe(429);
    expect(write.headers.get('Retry-After')).toBe('17');
    expect(admit.mock.calls).toEqual([[SUBJECT], [SUBJECT]]);
    expect(setIfAbsentWithExpiry).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  });

  it.each([
    ['auth-replay-store', setIfAbsentWithExpiry],
    ['auth-rate-limit', admit],
  ] as const)('carries %s failures to safe API diagnostics', async (stage, fail) => {
    const privateToken = 'applause-redis-token-test-sentinel';
    const failure = Object.assign(new DOMException('Security store timed out', 'TimeoutError'), {
      token: privateToken,
      stack: 'TimeoutError: Security store timed out\n    at /private/tmp/security-store.ts:1:1',
    });
    fail.mockRejectedValue(failure);
    const runtime = runtimeServices();
    const readQuota = vi.spyOn(runtime.repository, 'readQuota');
    const logs: ServerFailureRecord[] = [];
    const handler = createApplauseHandlers({
      getRuntimeServices: () => runtime,
      now: () => NOW,
      logFailure: (record, error) => logs.push(createServerFailureRecord('wiki', record, error)),
    });
    const value = await credential();
    const response = await handler.quotaGet(request(value, await proof(value), {
      path: '/api/v1/characters/applause/quota',
    }));
    expect(response.status).toBe(503);
    const raised = expect.objectContaining({
      message: 'Security store timed out', stack: failure.stack, properties: { token: '[Redacted]' },
    });
    expect(logs).toEqual([expect.objectContaining({
      operation: 'read_applause_quota', stage, reason: 'timeout',
      exception: stage === 'auth-replay-store'
        ? expect.objectContaining({ name: 'DpopServiceUnavailable', cause: raised })
        : raised,
    })]);
    expect(JSON.stringify(logs)).not.toContain(privateToken);
    expect(JSON.stringify(logs)).not.toContain(value.accessToken);
    expect(readQuota).not.toHaveBeenCalled();
    if (stage === 'auth-replay-store') expect(admit).not.toHaveBeenCalled();
  });

  it.each([undefined, 'DPoP invalid-token'])(
    'classifies missing authentication config before cookie or DPoP verification', async (authorization) => {
      vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', undefined);
      await expect(getApplauseRuntimeServices().authenticateAccount(new Request('https://wiki.example/api/v1/characters/applause/quota', {
        headers: authorization ? { Authorization: authorization } : {},
      }))).resolves.toMatchObject({ unavailable: true, stage: 'config', reason: 'invalid-config', cause: expect.any(Error) });
    },
  );
});
