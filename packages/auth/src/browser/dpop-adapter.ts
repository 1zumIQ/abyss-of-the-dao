import { supportsEd25519KeyGeneration } from '@daoyuan/crypto/ed25519-keys';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { supportsNativeCrypto } from '@daoyuan/crypto/native';
import { generateNonextractableP256KeyPair } from '@daoyuan/crypto/p256';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { z } from 'zod';

import {
  createFallbackDpopKeyMaterial,
  dpopJwkThumbprint,
  dpopProofAlgorithm,
  publicP256JwkSchema,
  signWithDpopKey,
} from './dpop-keys';
import type {
  AuthDpopConsumerPort,
  AuthDpopKeyHandle,
  AuthHttpResult,
} from './ports';

const UTF8_ENCODER = new TextEncoder();

type AuthDpopKeyBinding = Readonly<{
  key: AuthDpopKeyHandle;
  jkt: string;
}>;

type DpopAdapterOptions = Readonly<{
  fetch: typeof globalThis.fetch;
  now: () => number;
}>;

function utf8ToBase64Url(value: string): string {
  return encodeBase64Url(UTF8_ENCODER.encode(value));
}

async function sha256(value: string): Promise<string> {
  const digest = await digestSha256(UTF8_ENCODER.encode(value));
  return encodeBase64Url(new Uint8Array(digest));
}

function randomJti(): string {
  return encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16)));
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

function hasNativeKeys(): boolean {
  return supportsNativeCrypto({
    subtle: ['generateKey', 'exportKey', 'sign', 'digest'],
    random: ['getRandomValues'],
  });
}

function isCryptoSupported(): boolean {
  return hasNativeKeys() || supportsEd25519KeyGeneration();
}

/** Null when this runtime rejects the algorithm, the only native failure that selects the fallback. */
async function createNativeKey(): Promise<AuthDpopKeyBinding | null> {
  try {
    const generated = await generateNonextractableP256KeyPair();
    // A native export also carries `ext` and `key_ops`, which the stored key never keeps.
    const parsed = z.object(publicP256JwkSchema.shape).parse(generated.publicJwk);
    const publicJwk = Object.freeze({ crv: parsed.crv, kty: parsed.kty, x: parsed.x, y: parsed.y });
    return {
      key: Object.freeze({ privateKey: generated.privateKey, publicJwk }),
      jkt: await dpopJwkThumbprint(publicJwk),
    };
  } catch (error) {
    if (error instanceof CryptoOperationError && error.reason === 'CRYPTO_ALGORITHM_UNSUPPORTED') return null;
    throw error;
  }
}

async function createFallbackKey(): Promise<AuthDpopKeyBinding> {
  const { privateKeySeed, publicJwk } = await createFallbackDpopKeyMaterial();
  return {
    key: Object.freeze({ privateKeySeed, publicJwk: Object.freeze(publicJwk) }),
    jkt: await dpopJwkThumbprint(publicJwk),
  };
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
        const native = hasNativeKeys() ? await createNativeKey() : null;
        if (native) return { kind: 'success', value: native };
        if (!supportsEd25519KeyGeneration()) return unavailable();
        return { kind: 'success', value: await createFallbackKey() };
      } catch {
        return signingFailure();
      }
    },
    async createProof(key: AuthDpopKeyHandle, input) {
      if ('privateKeySeed' in key ? !supportsEd25519KeyGeneration() : !hasNativeKeys()) return unavailable();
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
          alg: dpopProofAlgorithm(key),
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
        const signature = await signWithDpopKey(key, UTF8_ENCODER.encode(signingInput));
        if (signature.byteLength !== 64) return signingFailure();
        return {
          kind: 'success',
          value: `${signingInput}.${encodeBase64Url(signature)}`,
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
