import { createHash } from 'node:crypto';
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from 'jose';
import { describe, expect, it } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
} from './policy';
import type {
  DpopConsumerReplayClaim,
  DpopConsumerReplayPort,
} from './ports';
import {
  DPOP_ACCESS_TOKEN_TYPE,
  createDpopAccessTokenClaims,
  deriveDpopAccessTokenKey,
  type DpopTokenKeyConfig,
} from './tokens';
import {
  authenticateDpopConsumerRequest,
  verifyDpopGrantExchangeProof,
} from './verifier';

const NOW = new Date('2026-07-24T08:00:00.000Z');
const SUBJECT = 'a'.repeat(64);
const CONFIG: DpopTokenKeyConfig = {
  environment: 'preview',
  sessionSecret: Uint8Array.from({ length: 32 }, (_, index) => index + 1),
};
const CLOCK = { now: () => NOW };
const PUBLIC_ORIGIN = 'https://preview.daoyuan.example';
const ARTIFACT_PATH =
  '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';

class MemoryReplayPort implements DpopConsumerReplayPort {
  readonly claims: DpopConsumerReplayClaim[] = [];
  readonly #claimed = new Set<string>();

  async claimProof(claim: DpopConsumerReplayClaim): Promise<boolean> {
    this.claims.push(claim);
    const key = `${claim.policyId}:${claim.jkt}:${claim.proofId}`;
    if (this.#claimed.has(key)) return false;
    this.#claimed.add(key);
    return true;
  }
}

async function createFixture() {
  const pair = await generateKeyPair('ES256', { extractable: true });
  const publicJwk = await exportJWK(pair.publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  const accessClaims = createDpopAccessTokenClaims({
    subject: SUBJECT,
    jkt,
    tokenId: 't'.repeat(32),
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
    config: CONFIG,
    now: NOW,
  });
  const accessToken = await new SignJWT(accessClaims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
    .sign(deriveDpopAccessTokenKey(CONFIG));
  return { ...pair, publicJwk, jkt, accessToken };
}

async function createProof(input: Readonly<{
  privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  publicJwk: Awaited<ReturnType<typeof exportJWK>>;
  jti: string;
  method: string;
  htu: string;
  accessToken?: string;
}>): Promise<string> {
  const payload = {
    jti: input.jti,
    htm: input.method,
    htu: input.htu,
    iat: Math.floor(NOW.getTime() / 1_000),
    ...(input.accessToken
      ? {
          ath: createHash('sha256')
            .update(input.accessToken, 'ascii')
            .digest('base64url'),
        }
      : {}),
  };
  return new SignJWT(payload)
    .setProtectedHeader({
      alg: 'ES256',
      typ: 'dpop+jwt',
      jwk: input.publicJwk,
    })
    .sign(input.privateKey);
}

describe('shared DPoP proof verifier', () => {
  it('verifies a Workshop resource token/proof and claims replay exactly once', async () => {
    const fixture = await createFixture();
    const replay = new MemoryReplayPort();
    const proof = await createProof({
      ...fixture,
      jti: 'p'.repeat(22),
      method: 'GET',
      htu: `${PUBLIC_ORIGIN}${ARTIFACT_PATH}`,
      accessToken: fixture.accessToken,
    });
    const request = new Request(`https://workshop.internal${ARTIFACT_PATH}`, {
      headers: {
        Authorization: `DPoP ${fixture.accessToken}`,
        DPoP: proof,
      },
    });
    const verifierInput = {
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      tokenConfig: CONFIG,
      publicOrigin: PUBLIC_ORIGIN,
      replay,
      clock: CLOCK,
    } as const;

    await expect(authenticateDpopConsumerRequest(request, verifierInput))
      .resolves.toMatchObject({
        kind: 'authenticated',
        subject: SUBJECT,
        policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
      });
    expect(replay.claims).toEqual([{
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
      jkt: fixture.jkt,
      proofId: 'p'.repeat(22),
      ttlSeconds: 71,
    }]);
    await expect(authenticateDpopConsumerRequest(request, verifierInput))
      .resolves.toEqual({ kind: 'unauthorized' });
  });

  it('keeps policy audiences and resources isolated', async () => {
    const fixture = await createFixture();
    const proof = await createProof({
      ...fixture,
      jti: 'q'.repeat(22),
      method: 'GET',
      htu: `${PUBLIC_ORIGIN}/api/v1/characters/applause/quota`,
      accessToken: fixture.accessToken,
    });
    const request = new Request(
      'https://wiki.internal/api/v1/characters/applause/quota',
      {
        headers: {
          Authorization: `DPoP ${fixture.accessToken}`,
          DPoP: proof,
        },
      },
    );

    await expect(authenticateDpopConsumerRequest(request, {
      policy: WIKI_APPLAUSE_CONSUMER_POLICY,
      tokenConfig: CONFIG,
      publicOrigin: PUBLIC_ORIGIN,
      replay: new MemoryReplayPort(),
      clock: CLOCK,
    })).resolves.toEqual({ kind: 'unauthorized' });
  });

  it('verifies an ath-free exchange proof and rejects resource proof shape', async () => {
    const fixture = await createFixture();
    const replay = new MemoryReplayPort();
    const requestUrl = 'https://wiki.internal/api/auth/dpop/token';
    const proof = await createProof({
      ...fixture,
      jti: 'r'.repeat(22),
      method: 'POST',
      htu: `${PUBLIC_ORIGIN}/api/auth/dpop/token`,
      accessToken: undefined,
    });
    await expect(verifyDpopGrantExchangeProof({
      proof,
      requestUrl,
      expectedJkt: fixture.jkt,
      publicOrigin: PUBLIC_ORIGIN,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      replay,
      clock: CLOCK,
    })).resolves.toMatchObject({ kind: 'verified', jkt: fixture.jkt });

    const resourceProof = await createProof({
      ...fixture,
      jti: 's'.repeat(22),
      method: 'POST',
      htu: `${PUBLIC_ORIGIN}/api/auth/dpop/token`,
      accessToken: fixture.accessToken,
    });
    await expect(verifyDpopGrantExchangeProof({
      proof: resourceProof,
      requestUrl,
      expectedJkt: fixture.jkt,
      publicOrigin: PUBLIC_ORIGIN,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      replay: new MemoryReplayPort(),
      clock: CLOCK,
    })).resolves.toEqual({ kind: 'invalid' });
  });
});
