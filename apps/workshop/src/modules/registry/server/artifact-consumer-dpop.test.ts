import { createHash } from 'node:crypto';

import {
  DPOP_ACCESS_TOKEN_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  createDpopAccessTokenClaims,
  createDpopProofReplayKey,
  deriveDpopAccessTokenKey,
  type DpopConsumerPolicy,
  type DpopConsumerReplayClaim,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from 'jose';
import { describe, expect, it, vi } from 'vitest';

import {
  createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort,
} from './artifact-consumer-dpop';

const NOW = new Date('2026-07-24T08:00:00.000Z');
const SUBJECT = 'a'.repeat(64);
const SESSION_SECRET = Uint8Array.from(
  { length: 32 },
  (_, index) => index + 1,
);
const ENVIRONMENT = Object.freeze({
  VERCEL_ENV: 'preview',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.from(SESSION_SECRET).toString('base64'),
  DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
});
const TOKEN_CONFIG = Object.freeze({
  environment: 'preview' as const,
  sessionSecret: SESSION_SECRET,
});
const ARTIFACT_PATH =
  '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';

class MemoryReplayPort implements DpopConsumerReplayPort {
  readonly claims: DpopConsumerReplayClaim[] = [];
  readonly #claimed = new Set<string>();

  async claimProof(claim: DpopConsumerReplayClaim): Promise<boolean> {
    this.claims.push(claim);
    const key = createDpopProofReplayKey('preview', claim);
    if (this.#claimed.has(key)) return false;
    this.#claimed.add(key);
    return true;
  }
}

async function createCredential(policy: DpopConsumerPolicy) {
  const pair = await generateKeyPair('ES256', { extractable: true });
  const publicJwk = await exportJWK(pair.publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  const claims = createDpopAccessTokenClaims({
    subject: SUBJECT,
    jkt,
    tokenId: 't'.repeat(32),
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    policy,
    config: TOKEN_CONFIG,
    now: NOW,
  });
  const accessToken = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
    .sign(deriveDpopAccessTokenKey(TOKEN_CONFIG));
  return { ...pair, publicJwk, accessToken };
}

async function createRequest(input: Readonly<{
  policy?: DpopConsumerPolicy;
  method?: 'GET' | 'HEAD';
  proofMethod?: 'GET' | 'HEAD';
  proofPath?: string;
  proofId?: string;
}> = {}): Promise<Request> {
  const policy = input.policy ?? WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY;
  const method = input.method ?? 'GET';
  const credential = await createCredential(policy);
  const proof = await new SignJWT({
    jti: input.proofId ?? 'p'.repeat(22),
    htm: input.proofMethod ?? method,
    htu: `${ENVIRONMENT.DAOYUAN_AUTH_ORIGIN}${
      input.proofPath ?? ARTIFACT_PATH
    }`,
    iat: Math.floor(NOW.getTime() / 1_000),
    ath: createHash('sha256')
      .update(credential.accessToken, 'ascii')
      .digest('base64url'),
  })
    .setProtectedHeader({
      alg: 'ES256',
      typ: 'dpop+jwt',
      jwk: credential.publicJwk,
    })
    .sign(credential.privateKey);
  return new Request(`https://workshop.internal${ARTIFACT_PATH}`, {
    method,
    headers: {
      Authorization: `DPoP ${credential.accessToken}`,
      DPoP: proof,
    },
  });
}

describe('Workshop artifact DPoP composition', () => {
  it('accepts the exact shared Workshop policy once and claims replay', async () => {
    const replay = new MemoryReplayPort();
    const verifier = createArtifactConsumerDpopVerifier({
      environment: ENVIRONMENT,
      replay,
      clock: { now: () => NOW },
    });
    const request = await createRequest();
    const resource = { method: 'GET', canonicalPath: ARTIFACT_PATH } as const;

    await expect(verifier(request, resource)).resolves.toEqual({
      kind: 'authenticated',
      subject: SUBJECT,
    });
    expect(replay.claims).toEqual([expect.objectContaining({
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
      proofId: 'p'.repeat(22),
      ttlSeconds: 71,
    })]);
    await expect(verifier(request, resource)).resolves.toEqual({
      kind: 'unauthenticated',
    });
  });

  it.each([
    ['applause token', { policy: WIKI_APPLAUSE_CONSUMER_POLICY }],
    ['method drift', { method: 'HEAD', proofMethod: 'GET' }],
    ['resource drift', { proofPath: `${ARTIFACT_PATH}/other` }],
  ] as const)('rejects %s before artifact authority', async (_label, overrides) => {
    const verifier = createArtifactConsumerDpopVerifier({
      environment: ENVIRONMENT,
      replay: new MemoryReplayPort(),
      clock: { now: () => NOW },
    });
    const request = await createRequest(overrides);

    await expect(verifier(request, {
      method: request.method as 'GET' | 'HEAD',
      canonicalPath: ARTIFACT_PATH,
    })).resolves.toEqual({ kind: 'unauthenticated' });
  });

  it('fails closed when the shared Auth origin is unavailable', () => {
    expect(() => createArtifactConsumerDpopVerifier({
      environment: {
        ...ENVIRONMENT,
        DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example/',
      },
      replay: new MemoryReplayPort(),
    })).toThrow('Artifact DPoP runtime is unavailable');
  });
});

describe('Workshop artifact DPoP replay port', () => {
  const claim = Object.freeze({
    policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
    jkt: 'j'.repeat(43),
    proofId: 'p'.repeat(22),
    ttlSeconds: 71,
  });

  it('uses the shared replay key and decodes the atomic Redis result', async () => {
    const setIfAbsent = vi.fn()
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(null);
    const replay = createArtifactDpopReplayPort({
      environment: 'preview',
      store: { setIfAbsent },
    });

    await expect(replay.claimProof(claim)).resolves.toBe(true);
    await expect(replay.claimProof(claim)).resolves.toBe(false);
    expect(setIfAbsent).toHaveBeenNthCalledWith(
      1,
      createDpopProofReplayKey('preview', claim),
      '1',
      71,
    );
  });

  it('fails closed on malformed Redis output or an invalid TTL', async () => {
    const replay = createArtifactDpopReplayPort({
      environment: 'preview',
      store: { setIfAbsent: vi.fn().mockResolvedValue('unexpected') },
    });

    await expect(replay.claimProof(claim)).rejects.toThrow();
    await expect(replay.claimProof({ ...claim, ttlSeconds: 301 }))
      .rejects.toThrow('Artifact DPoP replay claim is invalid');
  });
});
