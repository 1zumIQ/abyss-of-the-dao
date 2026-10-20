import { createHash } from 'node:crypto';

import {
  DPOP_ACCESS_TOKEN_TYPE,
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

export const NOW = new Date('2026-07-24T08:00:00.000Z');
export const SUBJECT = 'a'.repeat(64);
const SESSION_SECRET = Uint8Array.from(
  { length: 32 },
  (_, index) => index + 1,
);
export const ENVIRONMENT = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.from(SESSION_SECRET).toString('base64'),
  DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
});
const TOKEN_CONFIG = Object.freeze({
  environment: 'preview' as const,
  sessionSecret: SESSION_SECRET,
});
export const ARTIFACT_PATH =
  '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';

export class MemoryReplayPort implements DpopConsumerReplayPort {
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

export async function createRequest(input: Readonly<{
  policy?: DpopConsumerPolicy;
  path?: string;
  method?: 'GET' | 'HEAD';
  proofMethod?: 'GET' | 'HEAD';
  proofPath?: string;
  proofId?: string;
}> = {}): Promise<Request> {
  const policy = input.policy ?? WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY;
  const method = input.method ?? 'GET';
  const path = input.path ?? ARTIFACT_PATH;
  const credential = await createCredential(policy);
  const proof = await new SignJWT({
    jti: input.proofId ?? 'p'.repeat(22),
    htm: input.proofMethod ?? method,
    htu: `${ENVIRONMENT.DAOYUAN_AUTH_ORIGIN}${
      input.proofPath ?? path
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
  return new Request(`https://workshop.internal${path}`, {
    method,
    headers: {
      Authorization: `DPoP ${credential.accessToken}`,
      DPoP: proof,
    },
  });
}

