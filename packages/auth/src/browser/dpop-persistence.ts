import * as Effect from 'effect/Effect';

import {
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  consumerPolicyIdSchema,
  daoyuanWikiLegalVersionSchema,
  dpopCompactJwtSchema,
  dpopJwkThumbprintSchema,
  type ConsumerPolicyId,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import { supportsEd25519KeyGeneration } from '@daoyuan/crypto/ed25519-keys';
import { supportsNativeCrypto } from '@daoyuan/crypto/native';
import { runPromise } from '@daoyuan/effect-kit/run';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import {
  lowestRepresentableDownlevel,
  type DownlevelReadBack,
  type DownlevelVersion,
} from '@daoyuan/schema/versioned-envelope';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';

import {
  dpopJwkThumbprint,
  publicEd25519JwkSchema,
  publicP256JwkSchema,
  verifyFallbackDpopKeyPairing,
  verifyNativeDpopKeyPairing,
  type PublicDpopJwk,
} from './dpop-keys';
import type {
  AuthDpopPersistentCredential,
  AuthDpopPersistentState,
  AuthDpopStorageMutationResult,
  AuthDpopStoragePort,
  AuthDpopStorageFailure,
} from './ports';

export const DPOP_DATABASE_NAME = 'daoyuan-auth-dpop';
export const DPOP_DATABASE_VERSION = 1;
export const DPOP_STATE_STORE_NAME = 'state';
export const DPOP_ACTIVE_STATE_KEY = 'active';
const DPOP_STATE_SCHEMA_VERSION = 3 as const;
const DPOP_FALLBACK_SEED_BYTES = 32;
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

const generationSchema = z.string().uuid();
// A build that reads only version 2 would erase any other record, so version 2 stays registered for
// every state it can represent. It cannot represent a fallback key, which such a build could not use
// anyway because it requires native SubtleCrypto.
const dpopStateDownlevelV2: DownlevelVersion<
  Pick<AuthDpopPersistentState, 'generation' | 'credential'>,
  2,
  Readonly<{ schemaVersion: 2 }>
> = {
  schemaVersion: 2,
  schema: z.strictObject({
    schemaVersion: z.literal(2),
    generation: generationSchema,
    credential: z.strictObject({
      privateKey: z.custom<CryptoKey>(isSigningPrivateKey),
      publicJwk: publicP256JwkSchema,
      grant: z.string(),
    }).nullable(),
  }),
  lower: (state) => ({ schemaVersion: 2, ...state }),
};
const dpopGrantHeaderSchema = z.strictObject({
  alg: z.literal('HS256'),
  typ: z.literal(DPOP_GRANT_TYPE),
});
const sortedPolicyIdsSchema = z.array(consumerPolicyIdSchema)
  .min(1)
  .max(16)
  .superRefine((value, context) => {
    const sorted = [...new Set(value)].sort();
    if (
      sorted.length !== value.length
      || sorted.some((policyId, index) => value[index] !== policyId)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Consumer policy IDs must be sorted and unique',
      });
    }
  });
const dpopGrantPayloadSchema = z.strictObject({
  schemaVersion: z.literal(DPOP_GRANT_SCHEMA_VERSION),
  iss: z.enum(['daoyuan:development', 'daoyuan:preview', 'daoyuan:production']),
  aud: z.literal(DPOP_GRANT_AUDIENCE),
  sub: z.string().regex(/^[a-f0-9]{64}$/u),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  legalVersion: daoyuanWikiLegalVersionSchema,
  consumerPolicyIds: sortedPolicyIdsSchema,
  cnf: z.strictObject({
    jkt: dpopJwkThumbprintSchema,
  }),
});

export type DpopGrantMetadata = Readonly<{
  jkt: string;
  issuedAt: number;
  expiresAt: number;
  consumerPolicyIds: readonly ConsumerPolicyId[];
  legalVersion: DaoyuanWikiLegalVersion;
}>;

type PersistentAdapterOptions = Readonly<{
  indexedDB?: IDBFactory;
}>;

type DecodedPersistentState = Readonly<{
  state: AuthDpopPersistentState;
  publicJwk: PublicDpopJwk | null;
}>;

class DpopStorageError extends Error {}
class DpopDatabaseOpenError extends DpopStorageError {}
class DpopDatabaseStructureError extends DpopDatabaseOpenError {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return actual.length === sortedExpected.length
    && actual.every((key, index) => key === sortedExpected[index]);
}

function isSigningPrivateKey(value: unknown): value is CryptoKey {
  if (!isRecord(value)) return false;
  const algorithm = value.algorithm;
  return value.type === 'private'
    && value.extractable === false
    && Array.isArray(value.usages)
    && value.usages.length === 1
    && value.usages[0] === 'sign'
    && isRecord(algorithm)
    && algorithm.name === 'ECDSA'
    && algorithm.namedCurve === 'P-256';
}

function isFallbackSeed(value: unknown): value is Uint8Array<ArrayBuffer> {
  // Structured clone and test realms make instanceof unreliable.
  return Object.prototype.toString.call(value) === '[object Uint8Array]'
    && (value as Uint8Array).byteLength === DPOP_FALLBACK_SEED_BYTES;
}

function decodeBase64UrlJson(value: string): unknown | null {
  const bytes = value.length > 4_096 ? null : decodeCanonicalBase64Url(value);
  if (bytes === null) return null;
  try {
    return JSON.parse(UTF8_DECODER.decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

export function decodeDpopGrantMetadata(
  grant: string,
): DpopGrantMetadata | null {
  if (!dpopCompactJwtSchema.safeParse(grant).success) {
    return null;
  }
  const [headerValue, payloadValue] = grant.split('.');
  const header = dpopGrantHeaderSchema.safeParse(decodeBase64UrlJson(headerValue));
  const payload = dpopGrantPayloadSchema.safeParse(decodeBase64UrlJson(payloadValue));
  if (
    !header.success
    || !payload.success
    || payload.data.exp !== payload.data.iat + DPOP_GRANT_TTL_SECONDS
  ) return null;
  return Object.freeze({
    jkt: payload.data.cnf.jkt,
    issuedAt: payload.data.iat,
    expiresAt: payload.data.exp,
    consumerPolicyIds: Object.freeze([...payload.data.consumerPolicyIds]),
    legalVersion: payload.data.legalVersion,
  });
}

export function decodeDpopPersistentState(
  value: unknown,
): DecodedPersistentState | null {
  if (
    !isRecord(value)
    || !exactKeys(value, ['schemaVersion', 'generation', 'credential'])
    || !generationSchema.safeParse(value.generation).success
  ) return null;
  const generation = value.generation as string;
  const schemaVersion = value.schemaVersion;
  if (schemaVersion !== dpopStateDownlevelV2.schemaVersion && schemaVersion !== DPOP_STATE_SCHEMA_VERSION) {
    return null;
  }
  if (value.credential === null) {
    return {
      state: Object.freeze({ schemaVersion, generation, credential: null }),
      publicJwk: null,
    };
  }
  if (!isRecord(value.credential) || typeof value.credential.grant !== 'string') return null;
  if (exactKeys(value.credential, ['privateKey', 'publicJwk', 'grant'])) {
    if (!isSigningPrivateKey(value.credential.privateKey)) return null;
    const publicJwk = publicP256JwkSchema.safeParse(value.credential.publicJwk);
    if (!publicJwk.success) return null;
    return {
      state: Object.freeze({
        schemaVersion,
        generation,
        credential: Object.freeze({
          privateKey: value.credential.privateKey,
          publicJwk: Object.freeze({ ...publicJwk.data }),
          grant: value.credential.grant,
        }),
      }),
      publicJwk: publicJwk.data,
    };
  }
  if (
    schemaVersion !== DPOP_STATE_SCHEMA_VERSION
    || !exactKeys(value.credential, ['privateKeySeed', 'publicJwk', 'grant'])
    || !isFallbackSeed(value.credential.privateKeySeed)
  ) return null;
  const publicJwk = publicEd25519JwkSchema.safeParse(value.credential.publicJwk);
  if (!publicJwk.success) return null;
  return {
    state: Object.freeze({
      schemaVersion,
      generation,
      credential: Object.freeze({
        privateKeySeed: value.credential.privateKeySeed,
        publicJwk: Object.freeze({ ...publicJwk.data }),
        grant: value.credential.grant,
      }),
    }),
    publicJwk: publicJwk.data,
  };
}

const validateCredential = Effect.fn('auth.dpop-storage.validate-credential')(function* (
  credential: AuthDpopPersistentCredential,
  publicJwk: PublicDpopJwk,
): Effect.fn.Return<boolean, unknown> {
  const metadata = decodeDpopGrantMetadata(credential.grant);
  if (!metadata || metadata.jkt !== (yield* dpopJwkThumbprint(publicJwk))) return false;
  if ('privateKeySeed' in credential) {
    return publicJwk.kty === 'OKP' && (yield* verifyFallbackDpopKeyPairing(credential.privateKeySeed, publicJwk));
  }
  if (publicJwk.kty !== 'EC') return false;
  return yield* verifyNativeDpopKeyPairing(credential.privateKey, publicJwk).pipe(
    // A native key this context cannot sign or verify with is not a usable credential.
    Effect.orElseSucceed(() => false),
  );
});

/** What a transaction on the state record decides from the record it read. */
type StateDecision<T> =
  | Readonly<{ value: T; put?: AuthDpopPersistentState }>
  | Readonly<{ abort: true }>;

/**
 * One transaction on the active state record: it reads the record, and `decide`
 * runs inside that read's success event, so a write it asks for joins the same
 * transaction before it can commit. Succeeds with the decided value once the
 * transaction completes; an aborted or failed transaction or read fails.
 */
function stateTransaction<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  decide: (current: unknown) => StateDecision<T>,
): Effect.Effect<T, unknown> {
  return Effect.callback<T, unknown>((resume) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(DPOP_STATE_STORE_NAME, mode);
    } catch (error) {
      resume(Effect.fail(error));
      return;
    }
    let decided: Readonly<{ value: T }> | undefined;
    transaction.addEventListener('complete', () => resume(decided
      ? Effect.succeed(decided.value)
      : Effect.fail(new DpopStorageError('DPoP storage request failed'))), { once: true });
    transaction.addEventListener('abort', () => resume(Effect.fail(
      new DpopStorageError('DPoP storage transaction aborted'),
    )), { once: true });
    transaction.addEventListener('error', () => resume(Effect.fail(
      new DpopStorageError('DPoP storage transaction failed'),
    )), { once: true });
    const store = transaction.objectStore(DPOP_STATE_STORE_NAME);
    const request = store.get(DPOP_ACTIVE_STATE_KEY);
    request.addEventListener('success', () => {
      let decision: StateDecision<T>;
      try {
        decision = decide(request.result);
      } catch (error) {
        resume(Effect.fail(error));
        return;
      }
      if ('abort' in decision) {
        transaction.abort();
        return;
      }
      decided = decision;
      if (decision.put) store.put(decision.put, DPOP_ACTIVE_STATE_KEY);
    }, { once: true });
    request.addEventListener('error', () => resume(Effect.fail(
      new DpopStorageError('DPoP storage request failed'),
    )), { once: true });
  });
}

function openDatabase(factory: IDBFactory): Effect.Effect<IDBDatabase, DpopStorageError> {
  return Effect.callback<IDBDatabase, DpopStorageError>((resume) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DPOP_DATABASE_NAME, DPOP_DATABASE_VERSION);
    } catch {
      resume(Effect.fail(new DpopDatabaseOpenError('DPoP database open failed')));
      return;
    }
    request.addEventListener('upgradeneeded', () => {
      if (!request.result.objectStoreNames.contains(DPOP_STATE_STORE_NAME)) {
        request.result.createObjectStore(DPOP_STATE_STORE_NAME);
      }
    });
    request.addEventListener('success', () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DPOP_STATE_STORE_NAME)) {
        database.close();
        resume(Effect.fail(new DpopDatabaseStructureError('DPoP state store missing')));
        return;
      }
      resume(Effect.succeed(database));
    }, { once: true });
    request.addEventListener('error', () => resume(Effect.fail(
      new DpopDatabaseOpenError('DPoP database open failed'),
    )), { once: true });
    request.addEventListener('blocked', () => resume(Effect.fail(
      new DpopDatabaseOpenError('DPoP database open blocked'),
    )), { once: true });
  });
}

function deleteDatabase(factory: IDBFactory): Effect.Effect<void, DpopStorageError> {
  return Effect.callback<void, DpopStorageError>((resume) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.deleteDatabase(DPOP_DATABASE_NAME);
    } catch {
      resume(Effect.fail(new DpopStorageError('DPoP database recovery failed')));
      return;
    }
    request.addEventListener('success', () => resume(Effect.void), { once: true });
    request.addEventListener('error', () => resume(Effect.fail(
      new DpopStorageError('DPoP database recovery failed'),
    )), { once: true });
    request.addEventListener('blocked', () => resume(Effect.fail(
      new DpopStorageError('DPoP database recovery blocked'),
    )), { once: true });
  });
}

/**
 * Runs `operation` on an open database and closes it afterwards. A database
 * that cannot be opened is deleted and opened again once; an operation that
 * fails with a storage error runs once more.
 */
function useDatabase<T>(
  factory: IDBFactory,
  operation: (database: IDBDatabase) => Effect.Effect<T, unknown>,
): Effect.Effect<T, unknown> {
  return Effect.gen(function* () {
    let databaseRecovered = false;
    let operationRetried = false;
    while (true) {
      const opened = yield* Effect.result(openDatabase(factory));
      if (opened._tag === 'Failure') {
        if (databaseRecovered || !(opened.failure instanceof DpopDatabaseOpenError)) {
          return yield* Effect.fail(opened.failure);
        }
        databaseRecovered = true;
        yield* deleteDatabase(factory);
        continue;
      }
      const database = opened.success;
      const outcome = yield* Effect.result(operation(database).pipe(
        Effect.ensuring(Effect.sync(() => { database.close(); })),
      ));
      if (outcome._tag === 'Success') return outcome.success;
      if (operationRetried || !(outcome.failure instanceof DpopStorageError)) {
        return yield* Effect.fail(outcome.failure);
      }
      operationRetried = true;
    }
  });
}

const readBackDpopState: DownlevelReadBack = (wire) => {
  const decoded = decodeDpopPersistentState(wire);
  if (!decoded) return { success: false };
  const { generation, credential } = decoded.state;
  return { success: true, data: { generation, credential } };
};

function encodeDpopState(
  credential: AuthDpopPersistentCredential | null,
): AuthDpopPersistentState {
  const value = { generation: uuidv4(), credential };
  const lowered = lowestRepresentableDownlevel([dpopStateDownlevelV2], value, readBackDpopState);
  return Object.freeze({
    schemaVersion: lowered.success ? lowered.data.schemaVersion : DPOP_STATE_SCHEMA_VERSION,
    ...value,
  });
}

function readRaw(database: IDBDatabase): Effect.Effect<unknown, unknown> {
  return stateTransaction(database, 'readonly', (current) => ({ value: current }));
}

function repairRecord(
  factory: IDBFactory,
  observed: unknown,
): Effect.Effect<AuthDpopPersistentState | null, unknown> {
  return useDatabase(factory, (database) => stateTransaction(database, 'readwrite', (current) => {
    const observedDecoded = decodeDpopPersistentState(observed);
    const currentDecoded = decodeDpopPersistentState(current);
    const recordChanged = observed === undefined
      ? current !== undefined
      : (
          currentDecoded !== null
          && (
            observedDecoded === null
            || currentDecoded.state.generation !== observedDecoded.state.generation
          )
        );
    if (recordChanged && currentDecoded) return { value: null };
    const state = encodeDpopState(null);
    return { value: state, put: state };
  }));
}

const readPersistentState = Effect.fn('auth.dpop-storage.read')(function* (
  factory: IDBFactory,
): Effect.fn.Return<AuthDpopPersistentState, unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = yield* useDatabase(factory, readRaw);
    const decoded = decodeDpopPersistentState(raw);
    // A nonsecure frame can share storage with a secure page. It cannot use a native key, and that
    // says nothing about the credential, so it must not erase it.
    if (
      decoded?.state.credential
      && 'privateKey' in decoded.state.credential
      && !hasNativeKeyValidation()
    ) return yield* Effect.fail(new DpopStorageError('DPoP native credential unavailable in this context'));
    const valid = decoded !== null && (
      decoded.state.credential === null
      || (
        decoded.publicJwk !== null
        && (yield* validateCredential(
          decoded.state.credential,
          decoded.publicJwk,
        ))
      )
    );
    if (valid && decoded) return decoded.state;
    const repaired = yield* repairRecord(factory, raw);
    if (repaired) return repaired;
  }
  return yield* Effect.fail(new DpopStorageError('DPoP state did not converge'));
});

function mutatePersistentState(
  factory: IDBFactory,
  mutation: Readonly<{
    expectedGeneration?: string;
    credential: AuthDpopPersistentCredential | null;
  }>,
): Effect.Effect<AuthDpopStorageMutationResult, unknown> {
  return useDatabase(factory, (database) => stateTransaction<AuthDpopStorageMutationResult>(
    database,
    'readwrite',
    (raw) => {
      const decoded = decodeDpopPersistentState(raw);
      // An invalid active state aborts the transaction, which fails it as a storage error.
      if (!decoded) return { abort: true };
      if (
        mutation.expectedGeneration !== undefined
        && decoded.state.generation !== mutation.expectedGeneration
      ) return { value: { kind: 'superseded', state: decoded.state } };
      const state = encodeDpopState(mutation.credential === null
        ? null
        : Object.freeze({ ...mutation.credential }));
      return { value: { kind: 'committed', state }, put: state };
    },
  ));
}

function storageFailure(): AuthDpopStorageFailure {
  return { kind: 'failure', reason: 'storage-unavailable' };
}

/** Any fault of the browser's storage or crypto leaves the port's caller with an unavailable store. */
function orStorageFailure<A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A | AuthDpopStorageFailure> {
  return effect.pipe(
    Effect.catchDefect(Effect.fail),
    // The failure itself carries nothing the caller can act on; it retries or degrades either way.
    Effect.orElseSucceed(storageFailure),
  );
}

function hasNativeKeyValidation(): boolean {
  return supportsNativeCrypto({ subtle: ['digest', 'importKey', 'sign', 'verify'] });
}

function isSupported(factory: IDBFactory | undefined): boolean {
  // Generation IDs and fallback keys both need secure randomness; a native UUID is optional.
  return Boolean(factory) && supportsEd25519KeyGeneration();
}

export function createDefaultDpopStoragePort(
  options: PersistentAdapterOptions = {
    indexedDB: globalThis.indexedDB,
  },
): AuthDpopStoragePort {
  const factory = options.indexedDB;
  return Object.freeze({
    isSupported: () => isSupported(factory),
    read(): ReturnType<AuthDpopStoragePort['read']> {
      if (!factory || !isSupported(factory)) {
        return Promise.resolve(storageFailure());
      }
      return runPromise(readPersistentState(factory).pipe(
        Effect.map((state) => ({ kind: 'success', state }) as const),
        orStorageFailure,
      ));
    },
    writeCredential(expectedGeneration, credential) {
      if (!factory || !isSupported(factory)) {
        return Promise.resolve(storageFailure());
      }
      const publicJwk = ('privateKeySeed' in credential ? publicEd25519JwkSchema : publicP256JwkSchema)
        .safeParse(credential.publicJwk);
      return runPromise(Effect.gen(function* () {
        if (
          !generationSchema.safeParse(expectedGeneration).success
          || !('privateKeySeed' in credential
            ? isFallbackSeed(credential.privateKeySeed)
            : hasNativeKeyValidation() && isSigningPrivateKey(credential.privateKey))
          || !publicJwk.success
          || !(yield* validateCredential(credential, publicJwk.data))
        ) return storageFailure();
        return yield* mutatePersistentState(factory, {
          expectedGeneration,
          credential,
        });
      }).pipe(orStorageFailure));
    },
    clear(expectedGeneration) {
      if (!factory || !isSupported(factory)) {
        return Promise.resolve(storageFailure());
      }
      if (
        expectedGeneration !== undefined
        && !generationSchema.safeParse(expectedGeneration).success
      ) return Promise.resolve(storageFailure());
      return runPromise(mutatePersistentState(factory, {
        ...(expectedGeneration ? { expectedGeneration } : {}),
        credential: null,
      }).pipe(orStorageFailure));
    },
  });
}
