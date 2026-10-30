import { supportsNativeCrypto } from '@daoyuan/crypto/native';
import { generateNonextractableP256KeyPair, signP256 } from '@daoyuan/crypto/p256';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { z } from 'zod';

import type {
  AuthDpopConsumerPort,
  AuthDpopKeyHandle,
  AuthHttpResult,
} from './ports';

type DpopAdapterOptions = Readonly<{
  fetch: typeof globalThis.fetch;
  now: () => number;
}>;

const publicP256JwkSchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
});

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

function utf8ToBase64Url(value: string): string {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

async function sha256(value: string): Promise<string> {
  const digest = await digestSha256(new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

function randomJti(): string {
  return bytesToBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

function signingFailure<Value>(): AuthHttpResult<Value> {
  return {
    kind: 'failure',
    failure: {
      kind: 'terminal',
      stage: 'credential-establishment',
      reason: 'invalid-credential',
    },
  };
}

function unavailable<Value>(): AuthHttpResult<Value> {
  return {
    kind: 'failure',
    failure: {
      kind: 'capability-unavailable',
      reason: 'verified-host-unsupported',
    },
  };
}

function isCryptoSupported(): boolean {
  return supportsNativeCrypto({
    subtle: ['generateKey', 'exportKey', 'sign', 'digest'],
    random: ['getRandomValues'],
  });
}

function proofHtu(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export function createDefaultDpopConsumerPort(
  options: DpopAdapterOptions = {
    fetch: globalThis.fetch,
    now: Date.now,
  },
): AuthDpopConsumerPort {
  const fetchRequest = options.fetch;
  return Object.freeze({
    isSupported() {
      return isCryptoSupported();
    },
    async createKey(): ReturnType<AuthDpopConsumerPort['createKey']> {
      if (!isCryptoSupported()) return unavailable();
      try {
        const generated = await generateNonextractableP256KeyPair();
        const parsed = publicP256JwkSchema.safeParse(generated.publicJwk);
        if (!parsed.success) return signingFailure();
        const publicJwk = Object.freeze({
          crv: parsed.data.crv,
          kty: parsed.data.kty,
          x: parsed.data.x,
          y: parsed.data.y,
        });
        const canonical = JSON.stringify(publicJwk);
        return {
          kind: 'success',
          value: {
            key: Object.freeze({
              privateKey: generated.privateKey,
              publicJwk,
            }),
            jkt: await sha256(canonical),
          },
        };
      } catch {
        return signingFailure();
      }
    },
    async createProof(key: AuthDpopKeyHandle, input) {
      if (!isCryptoSupported()) return unavailable();
      const htu = proofHtu(input.url);
      if (
        !htu
        || !Number.isFinite(options.now())
        || (
          input.accessToken !== undefined
          && (input.accessToken.length < 1 || input.accessToken.length > 4_096)
        )
      ) return signingFailure();
      try {
        const header = utf8ToBase64Url(JSON.stringify({
          typ: 'dpop+jwt',
          alg: 'ES256',
          jwk: key.publicJwk,
        }));
        const payload = utf8ToBase64Url(JSON.stringify({
          jti: randomJti(),
          htm: input.method.toUpperCase(),
          htu,
          iat: Math.floor(options.now() / 1_000),
          ...(input.accessToken === undefined
            ? {}
            : { ath: await sha256(input.accessToken) }),
        }));
        const signingInput = `${header}.${payload}`;
        const signature = await signP256(key.privateKey, new TextEncoder().encode(signingInput));
        if (signature.byteLength !== 64) return signingFailure();
        return {
          kind: 'success',
          value: `${signingInput}.${bytesToBase64Url(signature)}`,
        };
      } catch {
        return signingFailure();
      }
    },
    request(input, init) {
      return fetchRequest(input, init);
    },
  });
}
