import * as Effect from 'effect/Effect';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import {
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from 'jose';
import { describe, expect, it, vi } from 'vitest';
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
  readDpopProofHeader,
  verifyDpopGrantExchangeProof,
} from './verifier';
import { runPromise } from '@daoyuan/effect-kit/run';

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

    await expect(runPromise(authenticateDpopConsumerRequest(request, verifierInput)))
      .resolves.toEqual({ kind: 'authenticated', subject: SUBJECT });
    expect(replay.claims).toEqual([{
      policyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.id,
      jkt: fixture.jkt,
      proofId: 'p'.repeat(22),
      ttlSeconds: 71,
    }]);
    await expect(runPromise(authenticateDpopConsumerRequest(request, verifierInput)))
      .resolves.toEqual({ kind: 'unauthorized', reason: 'proof-replayed' });
  });

  it('answers a signing key it cannot derive as unavailable, not as a bad token', async () => {
    const fixture = await createFixture();
    const request = new Request(`https://workshop.internal${ARTIFACT_PATH}`, {
      headers: { Authorization: `DPoP ${fixture.accessToken}`, DPoP: 'aGVhZGVy.cGF5bG9hZA.c2lnbmF0dXJl' },
    });
    await expect(runPromise(authenticateDpopConsumerRequest(request, {
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      tokenConfig: { ...CONFIG, sessionSecret: new Uint8Array(16) },
      publicOrigin: PUBLIC_ORIGIN,
      replay: new MemoryReplayPort(),
      clock: CLOCK,
    }))).resolves.toMatchObject({
      kind: 'unavailable', cause: { _tag: 'DpopServiceUnavailable', stage: 'auth-token-key', reason: 'key-unavailable' },
    });
  });

  it('reads only one bounded proof header', () => {
    const read = (proof?: string) => readDpopProofHeader(new Request(PUBLIC_ORIGIN, {
      headers: proof === undefined ? {} : { DPoP: proof },
    }));
    expect(read('p'.repeat(8_192))).toHaveLength(8_192);
    expect(read('p'.repeat(8_193))).toBeNull();
    expect(read('one, two')).toBeNull();
    expect(read()).toBeNull();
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

    await expect(runPromise(authenticateDpopConsumerRequest(request, {
      policy: WIKI_APPLAUSE_CONSUMER_POLICY,
      tokenConfig: CONFIG,
      publicOrigin: PUBLIC_ORIGIN,
      replay: new MemoryReplayPort(),
      clock: CLOCK,
    }))).resolves.toEqual({ kind: 'unauthorized', reason: 'access-token-claims' });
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
    await expect(runPromise(verifyDpopGrantExchangeProof({
      proof,
      requestUrl,
      expectedJkt: fixture.jkt,
      publicOrigin: PUBLIC_ORIGIN,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      replay,
      clock: CLOCK,
    }))).resolves.toEqual({ kind: 'verified' });

    const resourceProof = await createProof({
      ...fixture,
      jti: 's'.repeat(22),
      method: 'POST',
      htu: `${PUBLIC_ORIGIN}/api/auth/dpop/token`,
      accessToken: fixture.accessToken,
    });
    await expect(runPromise(verifyDpopGrantExchangeProof({
      proof: resourceProof,
      requestUrl,
      expectedJkt: fixture.jkt,
      publicOrigin: PUBLIC_ORIGIN,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      replay: new MemoryReplayPort(),
      clock: CLOCK,
    }))).resolves.toEqual({ kind: 'rejected', reason: 'proof-claims' });
  });

  describe('Ed25519 proofs', () => {
    const EXCHANGE_HTU = `${PUBLIC_ORIGIN}/api/auth/dpop/token`;
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = (jti: string) => ({
      jti, htm: 'POST', htu: EXCHANGE_HTU, iat: Math.floor(NOW.getTime() / 1_000),
    });
    function compact(header: object, key: KeyObject, jti = 'e'.repeat(22)): string {
      const input = `${b64(header)}.${b64(payload(jti))}`;
      return `${input}.${sign(null, Buffer.from(input), key).toString('base64url')}`;
    }
    function okpKey() {
      const { publicKey, privateKey } = generateKeyPairSync('ed25519');
      const { x } = publicKey.export({ format: 'jwk' });
      return { privateKey, jwk: { kty: 'OKP', crv: 'Ed25519', x: x! } };
    }
    const exchange = (proof: string, expectedJkt: string, replay = new MemoryReplayPort()) => runPromise(verifyDpopGrantExchangeProof({
      proof,
      requestUrl: 'https://wiki.internal/api/auth/dpop/token',
      expectedJkt,
      publicOrigin: PUBLIC_ORIGIN,
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      replay,
      clock: CLOCK,
    }));

    it('verifies the fully specified identifier and claims replay once', async () => {
      const { privateKey, jwk } = okpKey();
      const jkt = await calculateJwkThumbprint(jwk, 'sha256');
      const proof = compact({ typ: 'dpop+jwt', alg: 'Ed25519', jwk }, privateKey);
      const replay = new MemoryReplayPort();
      await expect(exchange(proof, jkt, replay)).resolves.toEqual({ kind: 'verified' });
      await expect(exchange(proof, jkt, replay)).resolves.toEqual({ kind: 'rejected', reason: 'proof-replayed' });
    });

    it('authorizes a resource request bound to an Ed25519 thumbprint', async () => {
      const { privateKey, jwk } = okpKey();
      const jkt = await calculateJwkThumbprint(jwk, 'sha256');
      const accessToken = await new SignJWT(createDpopAccessTokenClaims({
        subject: SUBJECT,
        jkt,
        tokenId: 't'.repeat(32),
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
        config: CONFIG,
        now: NOW,
      })).setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
        .sign(deriveDpopAccessTokenKey(CONFIG));
      const input = `${b64({ typ: 'dpop+jwt', alg: 'Ed25519', jwk })}.${b64({
        jti: 'f'.repeat(22),
        htm: 'GET',
        htu: `${PUBLIC_ORIGIN}${ARTIFACT_PATH}`,
        iat: Math.floor(NOW.getTime() / 1_000),
        ath: createHash('sha256').update(accessToken, 'ascii').digest('base64url'),
      })}`;
      const proof = `${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}`;
      await expect(runPromise(authenticateDpopConsumerRequest(new Request(`https://workshop.internal${ARTIFACT_PATH}`, {
        headers: { Authorization: `DPoP ${accessToken}`, DPoP: proof },
      }), {
        policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
        tokenConfig: CONFIG,
        publicOrigin: PUBLIC_ORIGIN,
        replay: new MemoryReplayPort(),
        clock: CLOCK,
      }))).resolves.toMatchObject({ kind: 'authenticated', subject: SUBJECT });
    });

    it('rejects a valid signature from a key other than the bound one', async () => {
      const bound = okpKey();
      const other = okpKey();
      const proof = compact({ typ: 'dpop+jwt', alg: 'Ed25519', jwk: other.jwk }, other.privateKey);
      await expect(exchange(proof, await calculateJwkThumbprint(bound.jwk, 'sha256')))
        .resolves.toEqual({ kind: 'rejected', reason: 'proof-key-mismatch' });
    });

    it('rejects a signature that does not match the declared key', async () => {
      const bound = okpKey();
      const proof = compact({ typ: 'dpop+jwt', alg: 'Ed25519', jwk: bound.jwk }, okpKey().privateKey);
      await expect(exchange(proof, await calculateJwkThumbprint(bound.jwk, 'sha256')))
        .resolves.toEqual({ kind: 'rejected', reason: 'proof-signature' });
    });

    it.each([
      ['ES256 over an Ed25519 key', (jwk: object) => ({ alg: 'ES256', jwk })],
      ['the deprecated EdDSA name', (jwk: object) => ({ alg: 'EdDSA', jwk })],
      ['no algorithm', (jwk: object) => ({ alg: 'none', jwk })],
      ['an Ed25519 name over a P-256 key', () => ({
        alg: 'Ed25519', jwk: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) },
      })],
      ['a private JWK', (jwk: object) => ({ alg: 'Ed25519', jwk: { ...jwk, d: 'A'.repeat(43) } })],
      ['another curve', (jwk: object) => ({ alg: 'Ed25519', jwk: { ...jwk, crv: 'Ed448' } })],
      ['a truncated key', (jwk: object) => ({ alg: 'Ed25519', jwk: { ...jwk, x: 'A'.repeat(42) } })],
      ['a small-order key', (jwk: object) => ({
        alg: 'Ed25519', jwk: { ...jwk, x: Buffer.from([1, ...new Array<number>(31).fill(0)]).toString('base64url') },
      })],
      ['a non-canonical key encoding', (jwk: object) => ({ alg: 'Ed25519', jwk: { ...jwk, x: `${'A'.repeat(42)}B` } })],
    ])('rejects %s', async (_label, header) => {
      const { privateKey, jwk } = okpKey();
      const proof = compact({ typ: 'dpop+jwt', ...header(jwk) }, privateKey);
      await expect(exchange(proof, await calculateJwkThumbprint(jwk, 'sha256')))
        .resolves.toMatchObject({ kind: 'rejected' });
    });

    it('reports a verifier load failure as unavailable, not as an invalid proof', async () => {
      const { privateKey, jwk } = okpKey();
      vi.resetModules();
      vi.doMock('@daoyuan/crypto/ed25519-keys', () => ({
        isStrictEd25519PublicKey: () => Effect.fail(new Error('chunk unavailable')),
      }));
      try {
        const isolated = await import('@daoyuan/auth/server/dpop-consumer');
        await expect(runPromise(isolated.verifyDpopGrantExchangeProof({
          proof: compact({ typ: 'dpop+jwt', alg: 'Ed25519', jwk }, privateKey),
          requestUrl: 'https://wiki.internal/api/auth/dpop/token',
          expectedJkt: await calculateJwkThumbprint(jwk, 'sha256'),
          publicOrigin: PUBLIC_ORIGIN,
          policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
          replay: new MemoryReplayPort(),
          clock: CLOCK,
        }))).rejects.toMatchObject({
          _tag: 'DpopServiceUnavailable', stage: 'auth-proof-key', reason: 'key-unavailable',
        });
      } finally {
        vi.doUnmock('@daoyuan/crypto/ed25519-keys');
      }
    });
  });
});
