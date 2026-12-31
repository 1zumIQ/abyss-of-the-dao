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
  DPOP_GRANT_TYPE,
} from '@daoyuan/auth/contracts';
import {
  createDpopGrantClaims,
  deriveDpopGrantKey,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import type { SiteRequestLimiter } from '@daoyuan/redis/server';
import { mintDpopConsumerGrant } from './grant';
import { exchangeDpopConsumerToken } from './token-exchange';
import { runPromise } from '@daoyuan/effect-kit/run';

const NOW = new Date('2026-07-24T08:00:00.000Z');
const CONFIG = {
  environment: 'preview',
  sessionSecret: Uint8Array.from({ length: 32 }, (_, index) => index + 1),
  authOrigin: 'https://preview.daoyuan.example',
} as const;
const SUBJECT = 'a'.repeat(64);

function exchangePorts() {
  const claimed = new Set<string>();
  return {
    replay: {
      claimProof: vi.fn<DpopConsumerReplayPort['claimProof']>(async ({ policyId, jkt, proofId }) => {
        const key = `${policyId}:${jkt}:${proofId}`;
        if (claimed.has(key)) return false;
        claimed.add(key);
        return true;
      }),
    },
    admitSiteRequest: vi.fn<SiteRequestLimiter>(async () => ({ allowed: true })),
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
    : await runPromise(mintDpopConsumerGrant(attempt, SUBJECT, CONFIG, NOW));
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
    const ports = exchangePorts();
    const result = await runPromise(exchangeDpopConsumerToken(
      request(await proof(value)),
      {
        grant: value.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      ports,
      NOW,
    ));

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
    expect(ports.replay.claimProof).toHaveBeenCalledWith({
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      jkt: value.jkt,
      proofId: 'proof_jti_1234567890123456',
      ttlSeconds: 71,
    });
    expect(ports.admitSiteRequest.mock.calls).toEqual([[SUBJECT]]);
  });

  it('rejects a replay and an ath-bearing resource proof as invalid proof', async () => {
    const value = await fixture();
    const ports = exchangePorts();
    const proofValue = await proof(value);
    const input = {
      grant: value.grant,
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    } as const;

    await expect(runPromise(exchangeDpopConsumerToken(
      request(proofValue),
      input,
      CONFIG,
      ports,
      NOW,
    ))).resolves.toMatchObject({ kind: 'success' });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(proofValue),
      input,
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(value, {
        jti: 'fresh_proof_123456789012345',
        ath: 'x'.repeat(43),
      })),
      input,
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
    expect(ports.admitSiteRequest).toHaveBeenCalledOnce();
  });

  it('does not charge for missing proofs, invalid grants or unauthorized policies', async () => {
    const value = await fixture([WIKI_APPLAUSE_CONSUMER_POLICY_ID]);
    const input = {
      grant: value.grant,
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    } as const;
    const ports = exchangePorts();

    await expect(runPromise(exchangeDpopConsumerToken(
      request(),
      input,
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({ kind: 'error', error: 'invalid-dpop-proof' });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(value)),
      { ...input, grant: 'invalid.grant.signature' },
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({ kind: 'error', error: 'reauth-required' });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(value)),
      input,
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({ kind: 'error', error: 'consumer-not-authorized' });
    expect(ports.admitSiteRequest).not.toHaveBeenCalled();
  });

  it('uses the same subject for both policies and returns the shared retry delay', async () => {
    const allowed = await fixture([
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ]);
    const ports = exchangePorts();
    ports.admitSiteRequest.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 17,
    });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(allowed)),
      { grant: allowed.grant, consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID },
      CONFIG,
      ports,
      NOW,
    ))).resolves.toMatchObject({ kind: 'success' });
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(allowed, { jti: 'workshop_1234567890123456' })),
      {
        grant: allowed.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      ports,
      NOW,
    ))).resolves.toEqual({
      kind: 'error',
      error: 'rate-limited',
      retryAfterSeconds: 17,
    });
    expect(ports.admitSiteRequest.mock.calls).toEqual([[SUBJECT], [SUBJECT]]);
  });

  it.each(['replay', 'admission'] as const)('fails closed when %s is unavailable', async (stage) => {
    const allowed = await fixture();
    const ports = exchangePorts();
    const cause = new Error('unavailable');
    if (stage === 'replay') ports.replay.claimProof.mockRejectedValue(cause);
    else ports.admitSiteRequest.mockRejectedValue(cause);
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(allowed, {
        jti: 'unavailable_123456789012345',
      })),
      {
        grant: allowed.grant,
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      },
      CONFIG,
      ports,
      NOW,
    ))).resolves.toMatchObject({
      kind: 'error',
      error: 'service-unavailable',
      cause: stage === 'replay' ? { _tag: 'DpopServiceUnavailable', stage: 'auth-replay-store', cause } : cause,
    });
    if (stage === 'replay') expect(ports.admitSiteRequest).not.toHaveBeenCalled();
  });

  it('answers a signing key it cannot derive as unavailable, not as a login to repeat', async () => {
    const value = await fixture();
    await expect(runPromise(exchangeDpopConsumerToken(
      request(await proof(value)),
      { grant: value.grant, consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID },
      { ...CONFIG, sessionSecret: new Uint8Array(16) },
      exchangePorts(),
      NOW,
    ))).resolves.toMatchObject({
      kind: 'error', error: 'service-unavailable', cause: { stage: 'auth-token-key', reason: 'key-unavailable' },
    });
  });
});
