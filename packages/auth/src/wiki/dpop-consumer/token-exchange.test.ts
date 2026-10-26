import {
  SignJWT,
  calculateJwkThumbprint,
  decodeJwt,
  exportJWK,
  generateKeyPair,
} from 'jose';
import { describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import {
  DPOP_GRANT_TYPE,
  createDpopGrantClaims,
  deriveDpopGrantKey,
} from '@daoyuan/auth/server/dpop-consumer';
import { mintDpopConsumerGrant } from './grant';
import type { DpopSecurityRepository } from './dpop-security-repository';
import { exchangeDpopConsumerToken } from './token-exchange';

const NOW = new Date('2026-07-24T08:00:00.000Z');
const CONFIG = {
  environment: 'preview',
  sessionSecret: Uint8Array.from({ length: 32 }, (_, index) => index + 1),
  authOrigin: 'https://preview.daoyuan.example',
} as const;
const SUBJECT = 'a'.repeat(64);

function securityRepository(): DpopSecurityRepository {
  const claimed = new Set<string>();
  return {
    claimProof: vi.fn(async (policyId, jkt, proofId) => {
      const key = `${policyId}:${jkt}:${proofId}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    }),
    consumeRequest: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
    consumeExchange: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
  };
}

async function fixture(
  consumerPolicyIds?: readonly (
    | typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID
    | typeof WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID
  )[],
) {
  const keys = await generateKeyPair('ES256', { extractable: true });
  const publicJwk = await exportJWK(keys.publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  const attempt = encodeBoundDpopAttempt({
    attemptId: 'a'.repeat(32),
    consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    jkt,
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
  });
  const grant = consumerPolicyIds
      ? await new SignJWT(createDpopGrantClaims({
        subject: SUBJECT,
        jkt,
        consumerPolicyIds,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        config: CONFIG,
        now: NOW,
      }))
        .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE })
        .sign(deriveDpopGrantKey(CONFIG))
    : await mintDpopConsumerGrant(attempt, SUBJECT, CONFIG, NOW);
  return { ...keys, publicJwk, jkt, grant };
}

async function proof(
  value: Awaited<ReturnType<typeof fixture>>,
  input: Partial<{
    jti: string;
    htm: string;
    htu: string;
    iat: number;
    ath: string;
  }> = {},
): Promise<string> {
  return new SignJWT({
    jti: 'proof_jti_1234567890123456',
    htm: 'POST',
    htu: `${CONFIG.authOrigin}/api/auth/dpop/token`,
    iat: NOW.getTime() / 1_000,
    ...input,
  })
    .setProtectedHeader({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: value.publicJwk,
    })
    .sign(value.privateKey);
}

function request(proofValue?: string): Request {
  return new Request('https://wiki.internal/api/auth/dpop/token', {
    method: 'POST',
    headers: proofValue ? { DPoP: proofValue } : undefined,
  });
}

describe('Wiki DPoP grant exchange', () => {
  it('verifies possession and frozen/current policy before minting one short token', async () => {
    const value = await fixture();
    const repository = securityRepository();
    const result = await exchangeDpopConsumerToken(
      request(await proof(value)),
      {
        grant: value.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      repository,
      NOW,
    );

    expect(result.kind).toBe('success');
    if (result.kind !== 'success') return;
    expect(result.value).toMatchObject({
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      tokenType: 'DPoP',
      expiresAt: '2026-07-24T08:05:00.000Z',
    });
    expect(decodeJwt(result.value.accessToken)).toMatchObject({
      sub: SUBJECT,
      cnf: { jkt: value.jkt },
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      exp: NOW.getTime() / 1_000 + 300,
    });
    expect(repository.claimProof).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      value.jkt,
      'proof_jti_1234567890123456',
      71,
    );
    expect(repository.consumeExchange).toHaveBeenCalledWith(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      SUBJECT,
      120,
      60,
    );
  });

  it('rejects a replay and an ath-bearing resource proof as invalid proof', async () => {
    const value = await fixture();
    const repository = securityRepository();
    const proofValue = await proof(value);
    const input = {
      grant: value.grant,
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    } as const;

    await expect(exchangeDpopConsumerToken(
      request(proofValue),
      input,
      CONFIG,
      repository,
      NOW,
    )).resolves.toMatchObject({ kind: 'success' });
    await expect(exchangeDpopConsumerToken(
      request(proofValue),
      input,
      CONFIG,
      repository,
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
    await expect(exchangeDpopConsumerToken(
      request(await proof(value, {
        jti: 'fresh_proof_123456789012345',
        ath: 'x'.repeat(43),
      })),
      input,
      CONFIG,
      securityRepository(),
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
  });

  it('maps invalid grants, frozen allowlists, rate limits and store failures exactly', async () => {
    const value = await fixture([WIKI_APPLAUSE_CONSUMER_POLICY_ID]);
    const input = {
      grant: value.grant,
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    } as const;

    await expect(exchangeDpopConsumerToken(
      request(),
      input,
      CONFIG,
      securityRepository(),
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
    await expect(exchangeDpopConsumerToken(
      request(await proof(value)),
      { ...input, grant: 'invalid.grant.signature' },
      CONFIG,
      securityRepository(),
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'reauth-required' });
    await expect(exchangeDpopConsumerToken(
      request(await proof(value)),
      input,
      CONFIG,
      securityRepository(),
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'consumer-not-authorized' });

    const allowed = await fixture();
    const limited = securityRepository();
    vi.mocked(limited.consumeExchange).mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 17,
    });
    await expect(exchangeDpopConsumerToken(
      request(await proof(allowed)),
      {
        grant: allowed.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      limited,
      NOW,
    )).resolves.toEqual({
      kind: 'error',
      error: 'rate-limited',
      retryAfterSeconds: 17,
    });

    const unavailable = securityRepository();
    const cause = new Error('unavailable');
    vi.mocked(unavailable.claimProof).mockRejectedValue(cause);
    await expect(exchangeDpopConsumerToken(
      request(await proof(allowed, {
        jti: 'unavailable_123456789012345',
      })),
      {
        grant: allowed.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      unavailable,
      NOW,
    )).resolves.toEqual({ kind: 'error', error: 'service-unavailable', cause });
  });
});
