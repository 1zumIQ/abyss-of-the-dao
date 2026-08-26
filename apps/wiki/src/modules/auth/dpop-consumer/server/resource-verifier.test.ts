import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
} from 'jose';
import { describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import {
  mintDpopConsumerAccessToken,
} from './access-token';
import type {
  DpopSecurityRepository,
} from './dpop-security-repository';
import { WIKI_APPLAUSE_CONSUMER_POLICY } from './consumer-policy';
import {
  authenticateDpopConsumerRequest,
} from './resource-verifier';

const NOW = new Date('2026-07-23T08:00:00.000Z');
const CONFIG = {
  environment: 'development' as AuthEnvironment,
  sessionSecret: Buffer.alloc(32, 4),
  authOrigin: 'https://wiki.example',
};
const SUBJECT = 'b'.repeat(64);

function securityRepository(): DpopSecurityRepository {
  return {
    claimProof: vi.fn(async () => true),
    consumeRequest: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
    consumeExchange: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
  };
}

async function credential() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const publicJwk = await exportJWK(publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  const minted = await mintDpopConsumerAccessToken(
    WIKI_APPLAUSE_CONSUMER_POLICY,
    SUBJECT,
    jkt,
    DAOYUAN_WIKI_LEGAL_VERSION,
    CONFIG,
    NOW,
  );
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
    const repository = securityRepository();
    const result = await authenticateDpopConsumerRequest(
      request(value, await proof(value)),
      CONFIG,
      repository,
      NOW,
    );

    expect(result).toEqual({
      kind: 'authenticated',
      subject: SUBJECT,
      policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    });
    expect(repository.claimProof).toHaveBeenCalledWith(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      value.jkt,
      'proof_jti_1234567890123456',
      71,
    );
    expect(repository.consumeRequest).toHaveBeenCalledWith(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      SUBJECT,
      120,
      60,
    );
  });

  it('binds htu to the canonical public origin behind a local reverse proxy', async () => {
    const value = await credential();
    const repository = securityRepository();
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
      policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    });
  });

  it.each([
    ['method', { method: 'POST' }, { htm: 'GET' }],
    ['path', { path: '/api/v1/characters/applause' }, {}],
    ['htu', {}, { htu: 'https://wiki.example/api/v1/characters/applause' }],
    ['ath', {}, { ath: 'x'.repeat(43) }],
    ['future iat', {}, { iat: NOW.getTime() / 1_000 + 10 }],
    ['stale iat', {}, { iat: NOW.getTime() / 1_000 - 70 }],
  ] as const)('rejects a %s mismatch', async (_name, requestInput, proofOverrides) => {
    const value = await credential();
    const repository = securityRepository();
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value, proofOverrides), requestInput),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized' });
    expect(repository.consumeRequest).not.toHaveBeenCalled();
  });

  it('rejects a proof signed by another key and a replayed jti', async () => {
    const value = await credential();
    const other = await credential();
    const repository = securityRepository();

    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(other), { accessToken: value.accessToken }),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized' });

    vi.mocked(repository.claimProof).mockResolvedValueOnce(false);
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value)),
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'unauthorized' });
  });

  it('returns a typed rate-limit result and fails unavailable on security-store errors', async () => {
    const value = await credential();
    const rateLimited = securityRepository();
    vi.mocked(rateLimited.consumeRequest).mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 17,
    });
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value)),
      CONFIG,
      rateLimited,
      NOW,
    )).resolves.toEqual({
      kind: 'rate-limited',
      retryAfterSeconds: 17,
    });

    const unavailable = securityRepository();
    vi.mocked(unavailable.claimProof).mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(authenticateDpopConsumerRequest(
      request(value, await proof(value, { jti: 'another_proof_jti_1234567890' })),
      CONFIG,
      unavailable,
      NOW,
    )).resolves.toEqual({ kind: 'unavailable' });
  });
});
