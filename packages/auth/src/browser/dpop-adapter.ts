import * as Effect from 'effect/Effect';

import { supportsEd25519KeyGeneration } from '@daoyuan/crypto/ed25519-keys';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { supportsNativeCrypto } from '@daoyuan/crypto/native';
import { generateNonextractableP256KeyPair } from '@daoyuan/crypto/p256';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { publicP256JwkSchema } from '@daoyuan/auth/contracts';
import * as z from 'zod';

import {
  createFallbackDpopKeyMaterial,
  dpopJwkThumbprint,
  dpopProofAlgorithm,
  reportableKeyFailure,
  signWithDpopKey,
} from './dpop-keys';
import type {
  AuthDpopConsumerPort,
  AuthDpopKeyBinding,
  AuthDpopKeyHandle,
  AuthHttpResult,
} from './ports';

const UTF8_ENCODER = new TextEncoder();

type DpopAdapterOptions = Readonly<{
  fetch: typeof globalThis.fetch;
  now: () => number;
}>;

function utf8ToBase64Url(value: string): string {
  return encodeBase64Url(UTF8_ENCODER.encode(value));
}

function sha256(value: string): Effect.Effect<string, unknown> {
  return portStep(() => digestSha256(UTF8_ENCODER.encode(value))).pipe(
    Effect.map((digest) => encodeBase64Url(new Uint8Array(digest))),
  );
}

function randomJti(): string {
  return encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

/** A key or proof this browser could not produce, with the operation that failed. */
function signingFailure<Value>(error?: unknown): AuthHttpResult<Value> {
  return {
    kind: 'failure',
    failure: {
      kind: 'terminal',
      stage: 'credential-establishment',
      reason: 'invalid-credential',
      ...(error === undefined ? {} : { diagnostics: { error: reportableKeyFailure(error) } }),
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
const createNativeKey = Effect.fn('auth.dpop.create-native-key')(function* (): Effect.fn.Return<AuthDpopKeyBinding | null, unknown> {
  return yield* Effect.gen(function* () {
    const generated = yield* generateNonextractableP256KeyPair();
    // A native export also carries `ext` and `key_ops`, which the stored key never keeps.
    const parsed = z.object(publicP256JwkSchema.shape).parse(generated.publicJwk);
    const publicJwk = Object.freeze({ crv: parsed.crv, kty: parsed.kty, x: parsed.x, y: parsed.y });
    return {
      key: Object.freeze({ privateKey: generated.privateKey, publicJwk }),
      jkt: yield* dpopJwkThumbprint(publicJwk),
    };
  }).pipe(
    // A browser without native P-256 reads as no native key, so the caller falls back to Ed25519.
    Effect.catchIf(
      (error) => error instanceof CryptoOperationError && error.reason === 'CRYPTO_ALGORITHM_UNSUPPORTED',
      () => Effect.succeed(null),
    ),
  );
});

const createFallbackKey = Effect.fn('auth.dpop.create-fallback-key')(function* (): Effect.fn.Return<AuthDpopKeyBinding, unknown> {
  const { privateKeySeed, publicJwk } = yield* createFallbackDpopKeyMaterial();
  return {
    key: Object.freeze({ privateKeySeed, publicJwk: Object.freeze(publicJwk) }),
    jkt: yield* dpopJwkThumbprint(publicJwk),
  };
});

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
    createKey(): ReturnType<AuthDpopConsumerPort['createKey']> {
      if (!isCryptoSupported()) return Promise.resolve(unavailable());
      return runPromise(Effect.gen(function* () {
        const native = hasNativeKeys() ? yield* createNativeKey() : null;
        if (native) return { kind: 'success', value: native } as const;
        if (!supportsEd25519KeyGeneration()) return unavailable<AuthDpopKeyBinding>();
        return { kind: 'success', value: yield* createFallbackKey() } as const;
      }).pipe(
        // No key, whatever the fault, is a credential that cannot be established.
        failWithRecordedDefects,
        Effect.catch((error) => Effect.succeed(signingFailure<AuthDpopKeyBinding>(error))),
      ));
    },
    createProof(key: AuthDpopKeyHandle, input) {
      if ('privateKeySeed' in key ? !supportsEd25519KeyGeneration() : !hasNativeKeys()) {
        return Promise.resolve(unavailable<string>());
      }
      const htu = proofHtu(input.url);
      if (
        !htu
        || !Number.isFinite(options.now())
        || (
          input.accessToken !== undefined
          && (input.accessToken.length < 1 || input.accessToken.length > 4_096)
        )
      ) return Promise.resolve(signingFailure<string>());
      const { accessToken } = input;
      return runPromise(Effect.gen(function* () {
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
          ...(accessToken === undefined
            ? {}
            : { ath: yield* sha256(accessToken) }),
        }));
        const signingInput = `${header}.${payload}`;
        const signature = yield* signWithDpopKey(key, UTF8_ENCODER.encode(signingInput));
        if (signature.byteLength !== 64) return signingFailure<string>();
        return {
          kind: 'success',
          value: `${signingInput}.${encodeBase64Url(signature)}`,
        } as const;
      }).pipe(
        // A proof that cannot be signed, whatever the fault, is a signing failure.
        failWithRecordedDefects,
        Effect.catch((error) => Effect.succeed(signingFailure<string>(error))),
      ));
    },
    request(input, init) {
      return fetchRequest(input, init);
    },
  });
}
