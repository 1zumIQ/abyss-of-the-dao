import { createHash } from 'node:crypto';
import { calculateJwkThumbprint, decodeJwt, decodeProtectedHeader, importJWK, jwtVerify, type JWK } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';

import { createDefaultDpopConsumerPort } from './dpop-adapter';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const insecureContextCrypto = () => vi.stubGlobal('crypto', {
  getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto),
});

describe('browser DPoP consumer adapter', () => {
  it('creates an Ed25519 key and a verifiable proof without SubtleCrypto', async () => {
    const accessToken = 'a'.repeat(32);
    insecureContextCrypto();
    const port = createDefaultDpopConsumerPort({
      fetch: vi.fn(),
      now: () => Date.parse('2026-07-23T08:00:00.000Z'),
    });
    expect(port.isSupported()).toBe(true);
    const created = await port.createKey();
    if (created.kind !== 'success' || !('privateKeySeed' in created.value.key)) {
      throw new Error('Expected a fallback key');
    }
    const proof = await port.createProof(created.value.key, {
      method: 'post', url: 'https://wiki.example/api/auth/dpop/token?x=1', accessToken,
    });
    if (proof.kind !== 'success') throw new Error('Expected a proof');
    vi.unstubAllGlobals();

    const { key: { publicJwk, privateKeySeed }, jkt } = created.value;
    expect(publicJwk).toEqual({ crv: 'Ed25519', kty: 'OKP', x: expect.stringMatching(/^[\w-]{43}$/u) });
    expect(jkt).toBe(await calculateJwkThumbprint(publicJwk as JWK, 'sha256'));
    expect(decodeProtectedHeader(proof.value)).toEqual({ typ: 'dpop+jwt', alg: 'Ed25519', jwk: publicJwk });
    await jwtVerify(proof.value, await importJWK(publicJwk as JWK, 'Ed25519'), {
      algorithms: ['Ed25519'], currentDate: new Date('2026-07-23T08:00:00.000Z'),
    });
    expect(decodeJwt(proof.value)).toMatchObject({
      htm: 'POST',
      htu: 'https://wiki.example/api/auth/dpop/token',
      ath: createHash('sha256').update(accessToken).digest('base64url'),
    });
    expect(proof.value).not.toContain(Buffer.from(privateKeySeed).toString('base64url'));
  });

  it('prefers the native key whenever it is available', async () => {
    const port = createDefaultDpopConsumerPort({ fetch: vi.fn(), now: Date.now });
    const created = await port.createKey();
    expect(created.kind === 'success' && 'privateKey' in created.value.key).toBe(true);
  });

  it('selects the fallback for an unsupported algorithm, not for another native failure', async () => {
    const port = createDefaultDpopConsumerPort({ fetch: vi.fn(), now: Date.now });
    const generateKey = vi.spyOn(nativeSubtleForTest(), 'generateKey');
    generateKey.mockRejectedValueOnce(new DOMException('Unrecognized name', 'NotSupportedError'));
    const unsupported = await port.createKey();
    expect(unsupported.kind === 'success' && 'privateKeySeed' in unsupported.value.key).toBe(true);
    generateKey.mockRejectedValueOnce(new DOMException('private device error', 'OperationError'));
    const failed = await port.createKey();
    expect(failed).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'terminal', stage: 'credential-establishment', reason: 'invalid-credential',
        diagnostics: { error: { _tag: 'CryptoOperationError', operation: 'generate-key', reason: 'CRYPTO_OPERATION_FAILED' } },
      },
    });
    // The operation is evidence; the browser's own text is not ours to report.
    expect(failed.kind === 'failure' && failed.failure.diagnostics?.error).not.toHaveProperty('cause');
  });

  it('does not sign with a native key where native signing is missing', async () => {
    const port = createDefaultDpopConsumerPort({ fetch: vi.fn(), now: Date.now });
    const created = await port.createKey();
    if (created.kind !== 'success') throw new Error('Expected a native key');
    insecureContextCrypto();
    await expect(port.createProof(created.value.key, { method: 'GET', url: 'https://wiki.example/api' }))
      .resolves.toMatchObject({ kind: 'failure', failure: { kind: 'capability-unavailable' } });
  });

  it('keeps the private P-256 key non-exportable and computes the RFC 7638 jkt', async () => {
    const port = createDefaultDpopConsumerPort({
      fetch: vi.fn(),
      now: () => Date.parse('2026-07-23T08:00:00.000Z'),
    });

    expect(port.isSupported()).toBe(true);
    const created = await port.createKey();
    expect(created.kind).toBe('success');
    if (created.kind !== 'success') return;

    expect('privateKey' in created.value.key && created.value.key.privateKey.extractable).toBe(false);
    expect('privateKeySeed' in created.value.key).toBe(false);
    if (!('privateKey' in created.value.key)) return;
    const { crv, kty, x, y } = created.value.key.publicJwk;
    const canonical = JSON.stringify({ crv, kty, x, y });
    expect(created.value.jkt).toBe(
      createHash('sha256').update(canonical).digest('base64url'),
    );
  });

  it('creates a fresh ES256 proof bound to method, URI and access token', async () => {
    const port = createDefaultDpopConsumerPort({
      fetch: vi.fn(),
      now: () => Date.parse('2026-07-23T08:00:00.000Z'),
    });
    const created = await port.createKey();
    if (created.kind !== 'success') throw new Error('Expected a DPoP key');

    const first = await port.createProof(created.value.key, {
      accessToken: 'access-token-value',
      method: 'get',
      url: 'https://wiki.example/api/v1/characters/applause/quota?characterId=52#ignored',
    });
    const second = await port.createProof(created.value.key, {
      accessToken: 'access-token-value',
      method: 'GET',
      url: 'https://wiki.example/api/v1/characters/applause/quota?characterId=52',
    });
    expect(first.kind).toBe('success');
    expect(second.kind).toBe('success');
    if (first.kind !== 'success' || second.kind !== 'success') return;

    const header = decodeProtectedHeader(first.value);
    const payload = decodeJwt(first.value);
    expect(header).toMatchObject({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: {
        kty: 'EC',
        crv: 'P-256',
      },
    });
    expect(header.jwk).toEqual(created.value.key.publicJwk);
    expect(header.jwk).not.toHaveProperty('d');
    expect(payload).toMatchObject({
      htm: 'GET',
      htu: 'https://wiki.example/api/v1/characters/applause/quota',
      iat: Date.parse('2026-07-23T08:00:00.000Z') / 1_000,
      ath: createHash('sha256').update('access-token-value').digest('base64url'),
    });
    expect(payload.jti).not.toBe(decodeJwt(second.value).jti);

    const publicKey = await importJWK(created.value.key.publicJwk, 'ES256');
    await expect(jwtVerify(first.value, publicKey, {
      algorithms: ['ES256'],
    })).resolves.toBeDefined();
  });

  it('invokes the browser fetch port without an adapter-object receiver', async () => {
    const fetchRequest = vi.fn(function fetchRequest(this: unknown) {
      expect(this).toBeUndefined();
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    const port = createDefaultDpopConsumerPort({
      fetch: fetchRequest,
      now: Date.now,
    });

    await expect(port.request('https://wiki.example/api')).resolves.toMatchObject({
      status: 204,
    });
  });

  it('does not downgrade crypto or signing failures into a successful credential', async () => {
    vi.stubGlobal('crypto', undefined);
    const unavailable = createDefaultDpopConsumerPort({
      fetch: vi.fn(),
      now: Date.now,
    });
    expect(unavailable.isSupported()).toBe(false);
    await expect(unavailable.createKey()).resolves.toEqual({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'verified-host-unsupported',
      },
    });
  });
});
