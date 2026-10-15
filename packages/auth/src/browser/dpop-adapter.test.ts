import { createHash, webcrypto } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from 'jose';
import { describe, expect, it, vi } from 'vitest';

import { createDefaultDpopConsumerPort } from './dpop-adapter';

describe('browser DPoP consumer adapter', () => {
  it('keeps the private P-256 key non-exportable and computes the RFC 7638 jkt', async () => {
    const port = createDefaultDpopConsumerPort({
      crypto: webcrypto as unknown as Crypto,
      fetch: vi.fn(),
      now: () => Date.parse('2026-07-23T08:00:00.000Z'),
    });

    expect(port.isSupported()).toBe(true);
    const created = await port.createKey();
    expect(created.kind).toBe('success');
    if (created.kind !== 'success') return;

    expect(created.value.key.privateKey.extractable).toBe(false);
    const { crv, kty, x, y } = created.value.key.publicJwk;
    const canonical = JSON.stringify({ crv, kty, x, y });
    expect(created.value.jkt).toBe(
      createHash('sha256').update(canonical).digest('base64url'),
    );
  });

  it('creates a fresh ES256 proof bound to method, URI and access token', async () => {
    const port = createDefaultDpopConsumerPort({
      crypto: webcrypto as unknown as Crypto,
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
      crypto: webcrypto as unknown as Crypto,
      fetch: fetchRequest,
      now: Date.now,
    });

    await expect(port.request('https://wiki.example/api')).resolves.toMatchObject({
      status: 204,
    });
  });

  it('does not downgrade crypto or signing failures into a successful credential', async () => {
    const unavailable = createDefaultDpopConsumerPort({
      crypto: undefined,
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
