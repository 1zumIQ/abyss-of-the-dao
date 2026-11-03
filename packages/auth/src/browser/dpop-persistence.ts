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
  if (!/^[A-Za-z0-9_-]+$/u.test(value) || value.length > 4_096) return null;
  try {
    const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
    const padded = `${base64}${'='.repeat((4 - base64.length % 4) % 4)}`;
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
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

async function validateCredential(
  credential: AuthDpopPersistentCredential,
  publicJwk: PublicDpopJwk,
): Promise<boolean> {
  const metadata = decodeDpopGrantMetadata(credential.grant);
  if (!metadata || metadata.jkt !== await dpopJwkThumbprint(publicJwk)) return false;
  if ('privateKeySeed' in credential) {
    return publicJwk.kty === 'OKP' && verifyFallbackDpopKeyPairing(credential.privateKeySeed, publicJwk);
  }
  try {
    return publicJwk.kty === 'EC' && await verifyNativeDpopKeyPairing(credential.privateKey, publicJwk);
  } catch {
    return false;
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener('error', () => reject(
      new DpopStorageError('DPoP storage request failed'),
    ), { once: true });
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve(), { once: true });
    transaction.addEventListener('abort', () => reject(
      new DpopStorageError('DPoP storage transaction aborted'),
    ), { once: true });
    transaction.addEventListener('error', () => reject(
      new DpopStorageError('DPoP storage transaction failed'),
    ), { once: true });
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DPOP_DATABASE_NAME, DPOP_DATABASE_VERSION);
    } catch {
      reject(new DpopDatabaseOpenError('DPoP database open failed'));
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
        reject(new DpopDatabaseStructureError('DPoP state store missing'));
        return;
      }
      resolve(database);
    }, { once: true });
    request.addEventListener('error', () => reject(
      new DpopDatabaseOpenError('DPoP database open failed'),
    ), { once: true });
    request.addEventListener('blocked', () => reject(
      new DpopDatabaseOpenError('DPoP database open blocked'),
    ), { once: true });
  });
}

function deleteDatabase(factory: IDBFactory): Promise<void> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.deleteDatabase(DPOP_DATABASE_NAME);
    } catch {
      reject(new DpopStorageError('DPoP database recovery failed'));
      return;
    }
    request.addEventListener('success', () => resolve(), { once: true });
    request.addEventListener('error', () => reject(
      new DpopStorageError('DPoP database recovery failed'),
    ), { once: true });
    request.addEventListener('blocked', () => reject(
      new DpopStorageError('DPoP database recovery blocked'),
    ), { once: true });
  });
}

async function useDatabase<T>(
  factory: IDBFactory,
  operation: (database: IDBDatabase) => Promise<T>,
): Promise<T> {
  let databaseRecovered = false;
  let operationRetried = false;
  while (true) {
    let database: IDBDatabase | undefined;
    try {
      try {
        database = await openDatabase(factory);
      } catch (error) {
        if (databaseRecovered || !(error instanceof DpopDatabaseOpenError)) {
          throw error;
        }
        databaseRecovered = true;
        await deleteDatabase(factory);
        continue;
      }
      try {
        return await operation(database);
      } catch (error) {
        if (operationRetried || !(error instanceof DpopStorageError)) throw error;
        operationRetried = true;
      }
    } finally {
      database?.close();
    }
  }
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

async function readRaw(database: IDBDatabase): Promise<unknown> {
  const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readonly');
  const done = transactionComplete(transaction);
  const value: unknown = await requestResult(
    transaction.objectStore(DPOP_STATE_STORE_NAME).get(DPOP_ACTIVE_STATE_KEY),
  );
  await done;
  return value;
}

async function repairRecord(
  factory: IDBFactory,
  observed: unknown,
): Promise<AuthDpopPersistentState | null> {
  return useDatabase(factory, async (database) => {
    const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readwrite');
    const done = transactionComplete(transaction);
    const store = transaction.objectStore(DPOP_STATE_STORE_NAME);
    const current: unknown = await requestResult(store.get(DPOP_ACTIVE_STATE_KEY));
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
    if (recordChanged && currentDecoded) {
      await done;
      return null;
    }
    const state = encodeDpopState(null);
    store.put(state, DPOP_ACTIVE_STATE_KEY);
    await done;
    return state;
  });
}

async function readPersistentState(
  factory: IDBFactory,
): Promise<AuthDpopPersistentState> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await useDatabase(factory, readRaw);
    const decoded = decodeDpopPersistentState(raw);
    // A nonsecure frame can share storage with a secure page. It cannot use a native key, and that
    // says nothing about the credential, so it must not erase it.
    if (
      decoded?.state.credential
      && 'privateKey' in decoded.state.credential
      && !hasNativeKeyValidation()
    ) throw new DpopStorageError('DPoP native credential unavailable in this context');
    const valid = decoded !== null && (
      decoded.state.credential === null
      || (
        decoded.publicJwk !== null
        && await validateCredential(
          decoded.state.credential,
          decoded.publicJwk,
        )
      )
    );
    if (valid && decoded) return decoded.state;
    const repaired = await repairRecord(factory, raw);
    if (repaired) return repaired;
  }
  throw new DpopStorageError('DPoP state did not converge');
}

async function mutatePersistentState(
  factory: IDBFactory,
  mutation: Readonly<{
    expectedGeneration?: string;
    credential: AuthDpopPersistentCredential | null;
  }>,
): Promise<AuthDpopStorageMutationResult> {
  return useDatabase(factory, async (database) => {
    const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readwrite');
    const done = transactionComplete(transaction);
    const store = transaction.objectStore(DPOP_STATE_STORE_NAME);
    const raw: unknown = await requestResult(store.get(DPOP_ACTIVE_STATE_KEY));
    const decoded = decodeDpopPersistentState(raw);
    if (!decoded) {
      transaction.abort();
      await done;
      throw new DpopStorageError('DPoP active state invalid');
    }
    if (
      mutation.expectedGeneration !== undefined
      && decoded.state.generation !== mutation.expectedGeneration
    ) {
      await done;
      return { kind: 'superseded', state: decoded.state };
    }
    const state = encodeDpopState(mutation.credential === null
      ? null
      : Object.freeze({ ...mutation.credential }));
    store.put(state, DPOP_ACTIVE_STATE_KEY);
    await done;
    return { kind: 'committed', state };
  });
}

function storageFailure(): AuthDpopStorageFailure {
  return { kind: 'failure', reason: 'storage-unavailable' };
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
    async read(): ReturnType<AuthDpopStoragePort['read']> {
      if (!factory || !isSupported(factory)) {
        return storageFailure();
      }
      try {
        return {
          kind: 'success',
          state: await readPersistentState(factory),
        };
      } catch {
        return storageFailure();
      }
    },
    async writeCredential(expectedGeneration, credential) {
      if (!factory || !isSupported(factory)) {
        return storageFailure();
      }
      const publicJwk = ('privateKeySeed' in credential ? publicEd25519JwkSchema : publicP256JwkSchema)
        .safeParse(credential.publicJwk);
      try {
        if (
          !generationSchema.safeParse(expectedGeneration).success
          || !('privateKeySeed' in credential
            ? isFallbackSeed(credential.privateKeySeed)
            : hasNativeKeyValidation() && isSigningPrivateKey(credential.privateKey))
          || !publicJwk.success
          || !await validateCredential(credential, publicJwk.data)
        ) return storageFailure();
      } catch {
        return storageFailure();
      }
      try {
        return await mutatePersistentState(factory, {
          expectedGeneration,
          credential,
        });
      } catch {
        return storageFailure();
      }
    },
    async clear(expectedGeneration) {
      if (!factory || !isSupported(factory)) {
        return storageFailure();
      }
      if (
        expectedGeneration !== undefined
        && !generationSchema.safeParse(expectedGeneration).success
      ) return storageFailure();
      try {
        return await mutatePersistentState(factory, {
          ...(expectedGeneration ? { expectedGeneration } : {}),
          credential: null,
        });
      } catch {
        return storageFailure();
      }
    },
  });
}
