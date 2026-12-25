import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import {
  authTokenIssuer,
  dpopGrantMetadata,
  dpopGrantClaimsSchema,
  dpopGrantHeaderSchema,
  dpopCompactJwtSchema,
  publicEd25519JwkSchema,
  publicP256JwkSchema,
  type DpopGrantMetadata,
} from '@daoyuan/auth/contracts';
import { supportsEd25519KeyGeneration } from '@daoyuan/crypto/ed25519-keys';
import { exceptionName } from '@daoyuan/crypto/errors';
import { supportsNativeCrypto } from '@daoyuan/crypto/native';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import {
  lowestRepresentableDownlevel,
  type DownlevelReadBack,
  type DownlevelVersion,
} from '@daoyuan/schema/versioned-envelope';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';
import { v4 as uuidv4 } from 'uuid';
import * as z from 'zod';

import {
  dpopJwkThumbprint,
  reportableKeyFailure,
  verifyFallbackDpopKeyPairing,
  verifyNativeDpopKeyPairing,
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
const dpopStateV2Schema = z.strictObject({
  schemaVersion: z.literal(2),
  generation: generationSchema,
  credential: z.strictObject({
    privateKey: z.custom<CryptoKey>(isSigningPrivateKey),
    publicJwk: publicP256JwkSchema,
    grant: z.string(),
  }).nullable(),
});
const dpopCredentialSchema = z.union([
  z.strictObject({
    privateKey: z.custom<CryptoKey>(isSigningPrivateKey),
    publicJwk: publicP256JwkSchema,
    grant: z.string(),
  }),
  z.strictObject({
    privateKeySeed: z.custom<Uint8Array<ArrayBuffer>>(isFallbackSeed),
    publicJwk: publicEd25519JwkSchema,
    grant: z.string(),
  }),
]);
const dpopPersistentStateSchema = z.discriminatedUnion('schemaVersion', [
  dpopStateV2Schema,
  z.strictObject({
    schemaVersion: z.literal(DPOP_STATE_SCHEMA_VERSION),
    generation: generationSchema,
    credential: dpopCredentialSchema.nullable(),
  }),
]);
// A build that reads only version 2 would erase any other record, so version 2 stays registered for
// every state it can represent. It cannot represent a fallback key, which such a build could not use
// anyway because it requires native SubtleCrypto.
const dpopStateDownlevelV2: DownlevelVersion<
  Pick<AuthDpopPersistentState, 'generation' | 'credential'>,
  2,
  Readonly<{ schemaVersion: 2 }>
> = {
  schemaVersion: 2,
  schema: dpopStateV2Schema,
  lower: (state) => ({ schemaVersion: 2, ...state }),
};
// Stored credentials can belong to any known environment. Only the server authenticates a grant.
const dpopGrantPayloadSchema = dpopGrantClaimsSchema.extend({
  iss: z.enum(runtimeEnvironmentSchema.options.map(authTokenIssuer)),
});

export type { DpopGrantMetadata };

type PersistentAdapterOptions = Readonly<{
  indexedDB?: IDBFactory;
}>;

/**
 * The step of the browser's credential store that could not be done. It names
 * the browser's exception and keeps neither its text nor the record, a key or
 * a grant.
 */
class DpopStorageError extends Data.TaggedError('DpopStorageError')<{
  readonly stage: 'open' | 'recover' | 'read' | 'write' | 'validate';
  readonly reason:
    | 'blocked'
    | 'request-failed'
    | 'store-missing'
    | 'transaction-failed'
    | 'transaction-aborted'
    | 'state-invalid'
    | 'state-not-converged'
    | 'native-key-unavailable'
    | 'credential-rejected'
    | 'unsupported';
  readonly errorName?: string;
}> {
  override readonly message = `DPoP storage failed: ${this.stage} ${this.reason}`;

  /** `raised` is the exception or `IDBRequest.error` behind the failure, if the browser gave one. */
  static of(stage: DpopStorageError['stage'], reason: DpopStorageError['reason'], raised?: unknown): DpopStorageError {
    return new DpopStorageError({ stage, reason, errorName: exceptionName(raised) });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
  return header.success && payload.success ? dpopGrantMetadata(payload.data) : null;
}

export function decodeDpopPersistentState(value: unknown): AuthDpopPersistentState | null {
  const parsed = dpopPersistentStateSchema.safeParse(value);
  if (!parsed.success) return null;
  const { credential } = parsed.data;
  if (credential) {
    Object.freeze(credential.publicJwk);
    Object.freeze(credential);
  }
  return Object.freeze(parsed.data);
}

const validateCredential = Effect.fn('auth.dpop-storage.validate-credential')(function* (
  credential: AuthDpopPersistentCredential,
): Effect.fn.Return<boolean, unknown> {
  const metadata = decodeDpopGrantMetadata(credential.grant);
  if (!metadata || metadata.jkt !== (yield* dpopJwkThumbprint(credential.publicJwk))) return false;
  if ('privateKeySeed' in credential) {
    return yield* verifyFallbackDpopKeyPairing(credential.privateKeySeed, credential.publicJwk);
  }
  return yield* verifyNativeDpopKeyPairing(credential.privateKey, credential.publicJwk).pipe(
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
 * transaction completes; an aborted or failed transaction or request fails.
 */
function stateTransaction<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  decide: (current: unknown) => StateDecision<T>,
): Effect.Effect<T, DpopStorageError> {
  const stage = mode === 'readonly' ? 'read' : 'write';
  return Effect.callback<T, DpopStorageError>((resume) => {
    const fail = (reason: DpopStorageError['reason'], raised?: unknown) => {
      resume(Effect.fail(DpopStorageError.of(stage, reason, raised)));
    };
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(DPOP_STATE_STORE_NAME, mode);
    } catch (error) {
      fail('transaction-failed', error);
      return;
    }
    let decided: Readonly<{ value: T }> | undefined;
    transaction.addEventListener('complete', () => (
      decided ? resume(Effect.succeed(decided.value)) : fail('request-failed')
    ), { once: true });
    transaction.addEventListener('abort', () => fail('transaction-aborted', transaction.error), { once: true });
    transaction.addEventListener('error', () => fail('transaction-failed', transaction.error), { once: true });
    const store = transaction.objectStore(DPOP_STATE_STORE_NAME);
    const request = store.get(DPOP_ACTIVE_STATE_KEY);
    request.addEventListener('success', () => {
      let decision: StateDecision<T>;
      try {
        decision = decide(request.result);
      } catch (error) {
        // `decide` only computes, so what it throws is a bug, not a storage failure.
        resume(Effect.die(error));
        return;
      }
      if ('abort' in decision) {
        fail('state-invalid');
        transaction.abort();
        return;
      }
      decided = decision;
      if (!decision.put) return;
      try {
        store.put(decision.put, DPOP_ACTIVE_STATE_KEY);
      } catch (error) {
        // A browser that cannot store this key refuses it before the request exists.
        fail('request-failed', error);
        transaction.abort();
      }
    }, { once: true });
    request.addEventListener('error', () => fail('request-failed', request.error), { once: true });
  });
}

function openDatabase(factory: IDBFactory): Effect.Effect<IDBDatabase, DpopStorageError> {
  return Effect.callback<IDBDatabase, DpopStorageError>((resume) => {
    const fail = (reason: DpopStorageError['reason'], raised?: unknown) => {
      resume(Effect.fail(DpopStorageError.of('open', reason, raised)));
    };
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DPOP_DATABASE_NAME, DPOP_DATABASE_VERSION);
    } catch (error) {
      fail('request-failed', error);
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
        fail('store-missing');
        return;
      }
      resume(Effect.succeed(database));
    }, { once: true });
    request.addEventListener('error', () => fail('request-failed', request.error), { once: true });
    request.addEventListener('blocked', () => fail('blocked'), { once: true });
  });
}

function deleteDatabase(factory: IDBFactory): Effect.Effect<void, DpopStorageError> {
  return Effect.callback<void, DpopStorageError>((resume) => {
    const fail = (reason: DpopStorageError['reason'], raised?: unknown) => {
      resume(Effect.fail(DpopStorageError.of('recover', reason, raised)));
    };
    let request: IDBOpenDBRequest;
    try {
      request = factory.deleteDatabase(DPOP_DATABASE_NAME);
    } catch (error) {
      fail('request-failed', error);
      return;
    }
    request.addEventListener('success', () => resume(Effect.void), { once: true });
    request.addEventListener('error', () => fail('request-failed', request.error), { once: true });
    request.addEventListener('blocked', () => fail('blocked'), { once: true });
  });
}

/**
 * Runs `operation` on an open database and closes it afterwards. A database
 * that cannot be opened is deleted and opened again once; an operation that
 * fails runs once more.
 */
function useDatabase<T>(
  factory: IDBFactory,
  operation: (database: IDBDatabase) => Effect.Effect<T, DpopStorageError>,
): Effect.Effect<T, DpopStorageError> {
  return Effect.gen(function* () {
    let databaseRecovered = false;
    let operationRetried = false;
    while (true) {
      const opened = yield* Effect.result(openDatabase(factory));
      if (opened._tag === 'Failure') {
        if (databaseRecovered) return yield* Effect.fail(opened.failure);
        databaseRecovered = true;
        yield* deleteDatabase(factory);
        continue;
      }
      const database = opened.success;
      const outcome = yield* Effect.result(operation(database).pipe(
        Effect.ensuring(Effect.sync(() => { database.close(); })),
      ));
      if (outcome._tag === 'Success') return outcome.success;
      if (operationRetried) return yield* Effect.fail(outcome.failure);
      operationRetried = true;
    }
  });
}

const readBackDpopState: DownlevelReadBack = (wire) => {
  const decoded = decodeDpopPersistentState(wire);
  if (!decoded) return { success: false };
  const { generation, credential } = decoded;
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

function readRaw(database: IDBDatabase): Effect.Effect<unknown, DpopStorageError> {
  return stateTransaction(database, 'readonly', (current) => ({ value: current }));
}

function repairRecord(
  factory: IDBFactory,
  observed: unknown,
): Effect.Effect<AuthDpopPersistentState | null, DpopStorageError> {
  return useDatabase(factory, (database) => stateTransaction(database, 'readwrite', (current) => {
    const observedDecoded = decodeDpopPersistentState(observed);
    const currentDecoded = decodeDpopPersistentState(current);
    const recordChanged = observed === undefined
      ? current !== undefined
      : (
          currentDecoded !== null
          && (
            observedDecoded === null
            || currentDecoded.generation !== observedDecoded.generation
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
      decoded?.credential
      && 'privateKey' in decoded.credential
      && !hasNativeKeyValidation()
    ) return yield* Effect.fail(DpopStorageError.of('validate', 'native-key-unavailable'));
    if (decoded && (decoded.credential === null || (yield* validateCredential(decoded.credential)))) return decoded;
    const repaired = yield* repairRecord(factory, raw);
    if (repaired) return repaired;
  }
  return yield* Effect.fail(DpopStorageError.of('read', 'state-not-converged'));
});

function mutatePersistentState(
  factory: IDBFactory,
  mutation: Readonly<{
    expectedGeneration?: string;
    credential: AuthDpopPersistentCredential | null;
  }>,
): Effect.Effect<AuthDpopStorageMutationResult, DpopStorageError> {
  return useDatabase(factory, (database) => stateTransaction<AuthDpopStorageMutationResult>(
    database,
    'readwrite',
    (raw) => {
      const decoded = decodeDpopPersistentState(raw);
      // An invalid active state is never overwritten here; the next read repairs it.
      if (!decoded) return { abort: true };
      if (
        mutation.expectedGeneration !== undefined
        && decoded.generation !== mutation.expectedGeneration
      ) return { value: { kind: 'superseded', state: decoded } };
      const state = encodeDpopState(mutation.credential === null
        ? null
        : Object.freeze({ ...mutation.credential }));
      return { value: { kind: 'committed', state }, put: state };
    },
  ));
}

function storageFailure(cause: unknown): AuthDpopStorageFailure {
  return { kind: 'failure', reason: 'storage-unavailable', cause: reportableKeyFailure(cause) };
}

/** A request this store refuses before it opens the database. */
function refused(stage: DpopStorageError['stage'], reason: DpopStorageError['reason']): Promise<AuthDpopStorageFailure> {
  return Promise.resolve(storageFailure(DpopStorageError.of(stage, reason)));
}

/**
 * Any fault of the browser's storage or crypto leaves the port's caller with
 * an unavailable store and its cause; `readFailureKind` tells a bug among them.
 */
function orStorageFailure<A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A | AuthDpopStorageFailure> {
  return effect.pipe(
    failWithRecordedDefects,
    Effect.catch((cause) => Effect.succeed(storageFailure(cause))),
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
        return refused('read', 'unsupported');
      }
      return runPromise(readPersistentState(factory).pipe(
        Effect.map((state) => ({ kind: 'success', state }) as const),
        orStorageFailure,
      ));
    },
    writeCredential(expectedGeneration, credential) {
      if (!factory || !isSupported(factory)) {
        return refused('write', 'unsupported');
      }
      return runPromise(Effect.gen(function* () {
        if (
          !generationSchema.safeParse(expectedGeneration).success
          || !dpopCredentialSchema.safeParse(credential).success
          || ('privateKey' in credential && !hasNativeKeyValidation())
          || !(yield* validateCredential(credential))
        ) return yield* Effect.fail(DpopStorageError.of('validate', 'credential-rejected'));
        return yield* mutatePersistentState(factory, {
          expectedGeneration,
          credential,
        });
      }).pipe(orStorageFailure));
    },
    clear(expectedGeneration) {
      if (!factory || !isSupported(factory)) {
        return refused('write', 'unsupported');
      }
      if (
        expectedGeneration !== undefined
        && !generationSchema.safeParse(expectedGeneration).success
      ) return refused('write', 'state-invalid');
      return runPromise(mutatePersistentState(factory, {
        ...(expectedGeneration ? { expectedGeneration } : {}),
        credential: null,
      }).pipe(orStorageFailure));
    },
  });
}
