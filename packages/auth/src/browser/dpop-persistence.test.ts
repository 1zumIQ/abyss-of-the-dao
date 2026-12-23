import * as Effect from 'effect/Effect';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  publicP256JwkSchema,
} from '@daoyuan/auth/contracts';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { createFallbackDpopKeyMaterial } from './dpop-keys';
import type { AuthDpopPersistentCredential } from './ports';
import {
  DPOP_ACTIVE_STATE_KEY,
  DPOP_DATABASE_NAME,
  DPOP_DATABASE_VERSION,
  DPOP_STATE_STORE_NAME,
  createDefaultDpopStoragePort,
  decodeDpopGrantMetadata,
  decodeDpopPersistentState,
} from './dpop-persistence';
import { runPromise } from '@daoyuan/effect-kit/run';


function encodedJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

async function thumbprint(publicJwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({
    crv: publicJwk.crv,
    kty: publicJwk.kty,
    x: publicJwk.x,
    y: publicJwk.y,
  });
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    new TextEncoder().encode(canonical),
  );
  return Buffer.from(digest).toString('base64url');
}

function grant(jkt: string, now = Date.now()): string {
  const issuedAt = Math.floor(now / 1_000);
  return [
    encodedJson({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encodedJson({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:preview',
      aud: DPOP_GRANT_AUDIENCE,
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      consumerPolicyIds: [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
      cnf: { jkt },
    }),
    'signature',
  ].join('.');
}

function legacyGrant(jkt: string, now = Date.now()): string {
  const issuedAt = Math.floor(now / 1_000);
  return [
    encodedJson({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encodedJson({
      schemaVersion: 1,
      iss: 'daoyuan:preview',
      aud: 'urn:daoyuan:auth:dpop-grant:v1',
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
      consumerPolicyIds: [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
      cnf: { jkt },
    }),
    'signature',
  ].join('.');
}

async function credential(now = Date.now()) {
  const key = await nativeSubtleForTest().generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify'],
  ) as CryptoKeyPair;
  const exported = await nativeSubtleForTest().exportKey('jwk', key.publicKey);
  const publicJwk = publicP256JwkSchema.parse({
    crv: exported.crv,
    kty: exported.kty,
    x: exported.x,
    y: exported.y,
  });
  return {
    privateKey: key.privateKey,
    publicJwk,
    grant: grant(await thumbprint(publicJwk), now),
  } satisfies AuthDpopPersistentCredential;
}

function openDatabase(
  factory: IDBFactory,
  name = DPOP_DATABASE_NAME,
  version = DPOP_DATABASE_VERSION,
  upgrade?: (database: IDBDatabase) => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.addEventListener('upgradeneeded', () => upgrade?.(request.result));
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('abort', () => reject(transaction.error));
    transaction.addEventListener('error', () => reject(transaction.error));
  });
}

async function readRaw(
  factory: IDBFactory,
  key: IDBValidKey,
): Promise<unknown> {
  const database = await openDatabase(factory);
  const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readonly');
  const done = transactionDone(transaction);
  const request = transaction.objectStore(DPOP_STATE_STORE_NAME).get(key);
  const value = await new Promise<unknown>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
  await done;
  database.close();
  return value;
}

describe('persistent DPoP browser credential', () => {
  it('strictly decodes the grant and persistent record lineages', async () => {
    const value = await credential();
    const state = {
      schemaVersion: 2,
      generation: crypto.randomUUID(),
      credential: value,
    };

    expect(decodeDpopGrantMetadata(value.grant)).toMatchObject({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      consumerPolicyIds: [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
    });
    expect(decodeDpopPersistentState(state)).toEqual(state);
    expect(decodeDpopPersistentState({ ...state, schemaVersion: 1 })).toBeNull();
    expect(decodeDpopGrantMetadata(legacyGrant(
      await thumbprint(value.publicJwk),
    ))).toBeNull();
    expect(decodeDpopPersistentState({ ...state, token: 'forbidden' })).toBeNull();
    expect(decodeDpopPersistentState({
      ...state,
      credential: { ...value, accessToken: 'forbidden' },
    })).toBeNull();
    expect(decodeDpopGrantMetadata(`${value.grant}.future`)).toBeNull();
    // The same header bytes with nonzero unused bits in the final character.
    expect(value.grant).toMatch(/^[^.]*Q\./u);
    expect(decodeDpopGrantMetadata(value.grant.replace(/Q\./u, 'R.'))).toBeNull();
  });

  it('atomically persists a non-exportable key and restores it for signing', async () => {
    const factory = new IDBFactory() as unknown as IDBFactory;
    const first = createDefaultDpopStoragePort({ indexedDB: factory });
    const baseline = await first.read();
    expect(baseline.kind).toBe('success');
    if (baseline.kind !== 'success') return;

    const value = await credential();
    const installed = await first.writeCredential(
      baseline.state.generation,
      value,
    );
    expect(installed.kind).toBe('committed');

    const rebuilt = createDefaultDpopStoragePort({ indexedDB: factory });
    const restored = await rebuilt.read();
    if (restored.kind !== 'success' || !restored.state.credential) {
      throw new Error('Expected the persisted DPoP credential');
    }
    expect(restored.state.credential).toMatchObject({
      grant: value.grant,
      publicJwk: value.publicJwk,
    });
    expect(restored.state.generation).not.toBe(baseline.state.generation);
    if (!('privateKey' in restored.state.credential)) throw new Error('Expected a native key');
    expect(restored.state.schemaVersion).toBe(2);
    expect(restored.state.credential.privateKey.extractable).toBe(false);
    await expect(nativeSubtleForTest().exportKey('jwk', restored.state.credential.privateKey))
      .rejects.toThrow();

    const message = new TextEncoder().encode('restored-key-can-sign');
    const signature = await nativeSubtleForTest().sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      restored.state.credential.privateKey,
      message,
    );
    const publicKey = await nativeSubtleForTest().importKey(
      'jwk', value.publicJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
    );
    await expect(nativeSubtleForTest().verify(
      { name: 'ECDSA', hash: 'SHA-256' }, publicKey, signature, message,
    )).resolves.toBe(true);
    expect(Object.keys(await readRaw(factory, DPOP_ACTIVE_STATE_KEY) as object).sort())
      .toEqual(['credential', 'generation', 'schemaVersion']);
  });

  it('keeps a structurally valid expired grant for typed server reauthentication', async () => {
    const factory = new IDBFactory() as unknown as IDBFactory;
    const repository = createDefaultDpopStoragePort({ indexedDB: factory });
    const baseline = await repository.read();
    expect(baseline.kind).toBe('success');
    if (baseline.kind !== 'success') return;

    const expired = await credential(
      Date.now() - (DPOP_GRANT_TTL_SECONDS + 60) * 1_000,
    );
    const installed = await repository.writeCredential(
      baseline.state.generation,
      expired,
    );
    expect(installed.kind).toBe('committed');

    const restored = await createDefaultDpopStoragePort({
      indexedDB: factory,
    }).read();
    expect(restored).toMatchObject({
      kind: 'success',
      state: {
        credential: {
          grant: expired.grant,
        },
      },
    });
    expect(decodeDpopGrantMetadata(expired.grant)?.expiresAt)
      .toBeLessThan(Math.floor(Date.now() / 1_000));
  });

  it('allows only one concurrent generation compare-and-swap winner', async () => {
    const factory = new IDBFactory() as unknown as IDBFactory;
    const repository = createDefaultDpopStoragePort({ indexedDB: factory });
    const baseline = await repository.read();
    expect(baseline.kind).toBe('success');
    if (baseline.kind !== 'success') return;

    const [left, right] = await Promise.all([
      repository.writeCredential(baseline.state.generation, await credential()),
      repository.writeCredential(baseline.state.generation, await credential()),
    ]);
    expect([left.kind, right.kind].sort()).toEqual(['committed', 'superseded']);
    const current = await repository.read();
    expect(current.kind).toBe('success');
    if (current.kind !== 'success') return;
    expect(current.state.credential).not.toBeNull();

    await expect(repository.clear(baseline.state.generation)).resolves
      .toMatchObject({ kind: 'superseded' });
    const cleared = await repository.clear(current.state.generation);
    expect(cleared).toMatchObject({
      kind: 'committed',
      state: { credential: null },
    });
  });

  it('repairs only the active record and recreates only its own malformed database', async () => {
    const factory = new IDBFactory() as unknown as IDBFactory;
    const repository = createDefaultDpopStoragePort({ indexedDB: factory });
    await repository.read();
    const previousCredential = await credential();
    const previousGeneration = crypto.randomUUID();
    const previousGrant = legacyGrant(await thumbprint(previousCredential.publicJwk));
    const database = await openDatabase(factory);
    const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readwrite');
    transaction.objectStore(DPOP_STATE_STORE_NAME).put(
      {
        schemaVersion: 1,
        generation: previousGeneration,
        credential: {
          ...previousCredential,
          grant: previousGrant,
        },
      },
      DPOP_ACTIVE_STATE_KEY,
    );
    transaction.objectStore(DPOP_STATE_STORE_NAME).put({ keep: true }, 'unrelated');
    await transactionDone(transaction);
    database.close();

    const repaired = await repository.read();
    expect(repaired).toMatchObject({
      kind: 'success',
      state: { schemaVersion: 2, credential: null },
    });
    if (repaired.kind !== 'success') return;
    expect(repaired.state.generation).not.toBe(previousGeneration);
    expect(await readRaw(factory, 'unrelated')).toEqual({ keep: true });

    const installed = await repository.writeCredential(
      repaired.state.generation,
      await credential(),
    );
    expect(installed).toMatchObject({
      kind: 'committed',
      state: { schemaVersion: 2, credential: { grant: expect.any(String) } },
    });

    const malformedFactory = new IDBFactory() as unknown as IDBFactory;
    const unrelated = await openDatabase(
      malformedFactory,
      'unrelated-business-data',
      1,
      (db) => db.createObjectStore('records'),
    );
    unrelated.close();
    const malformed = await openDatabase(
      malformedFactory,
      DPOP_DATABASE_NAME,
      1,
      (db) => db.createObjectStore('wrong-store'),
    );
    malformed.close();

    const recovered = await createDefaultDpopStoragePort({
      indexedDB: malformedFactory,
    }).read();
    expect(recovered).toMatchObject({
      kind: 'success',
      state: { credential: null },
    });
    const unrelatedStillExists = await openDatabase(
      malformedFactory,
      'unrelated-business-data',
    );
    expect(unrelatedStillExists.objectStoreNames.contains('records')).toBe(true);
    unrelatedStillExists.close();
  });

  it.each([
    ['a refused database', (factory: IDBFactory) => {
      vi.spyOn(factory, 'open').mockImplementation(() => { throw new DOMException('user text', 'SecurityError'); });
    }, { stage: 'open', reason: 'request-failed', errorName: 'SecurityError' }],
    ['a key the browser cannot store', () => {
      vi.spyOn(IDBObjectStore.prototype, 'put')
        .mockImplementation(() => { throw new DOMException('user text', 'DataCloneError'); });
    }, { stage: 'write', reason: 'request-failed', errorName: 'DataCloneError' }],
  ])('says which step failed for %s, without the browser text', async (_label, sabotage, cause) => {
    const factory = new IDBFactory() as unknown as IDBFactory;
    sabotage(factory);
    try {
      const failed = await createDefaultDpopStoragePort({ indexedDB: factory }).read();
      expect(failed).toMatchObject({ kind: 'failure', reason: 'storage-unavailable', cause: { _tag: 'DpopStorageError', ...cause } });
      expect(JSON.stringify(failed)).not.toContain('user text');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it.each([
    ['neither SubtleCrypto nor secure randomness', {}],
    ['native keys but no secure randomness', { subtle: nativeSubtleForTest() }],
  ])('stays unavailable with %s', (_label, api) => {
    const factory = new IDBFactory();
    vi.stubGlobal('crypto', api);
    try {
      expect(createDefaultDpopStoragePort({ indexedDB: factory }).isSupported()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('Ed25519 fallback credentials', () => {
    const insecureContextCrypto = () => vi.stubGlobal('crypto', {
      getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto),
    });
    async function fallbackCredential() {
      const material = await runPromise(createFallbackDpopKeyMaterial());
      return {
        ...material, grant: grant(await thumbprint(material.publicJwk)),
      } satisfies AuthDpopPersistentCredential;
    }
    async function readRecord(factory: IDBFactory): Promise<Record<string, unknown>> {
      const database = await openDatabase(factory, DPOP_DATABASE_NAME, DPOP_DATABASE_VERSION, () => undefined);
      const transaction = database.transaction(DPOP_STATE_STORE_NAME, 'readonly');
      const request = transaction.objectStore(DPOP_STATE_STORE_NAME).get(DPOP_ACTIVE_STATE_KEY);
      const value = await new Promise<Record<string, unknown>>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result as Record<string, unknown>);
        request.onerror = () => reject(new Error('Expected a readable record'));
      });
      database.close();
      return value;
    }
    async function install(factory: IDBFactory, value: AuthDpopPersistentCredential) {
      const port = createDefaultDpopStoragePort({ indexedDB: factory });
      const baseline = await port.read();
      if (baseline.kind !== 'success') throw new Error('Expected baseline');
      const installed = await port.writeCredential(baseline.state.generation, value);
      expect(installed.kind).toBe('committed');
      return port;
    }
    afterEach(() => { vi.unstubAllGlobals(); });

    it('persists and restores through reload with neither SubtleCrypto nor randomUUID', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      const value = await fallbackCredential();
      insecureContextCrypto();
      await install(factory, value);
      const restored = await createDefaultDpopStoragePort({ indexedDB: factory }).read();
      expect(restored).toMatchObject({
        kind: 'success',
        state: { schemaVersion: 3, credential: { publicJwk: value.publicJwk, grant: value.grant } },
      });
      expect(await readRecord(factory)).toMatchObject({ schemaVersion: 3 });
    });

    it('returns to the version 2 record at logout', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      const value = await fallbackCredential();
      insecureContextCrypto();
      const port = await install(factory, value);
      await expect(port.clear()).resolves.toMatchObject({
        kind: 'committed', state: { schemaVersion: 2, credential: null },
      });
      expect(await readRecord(factory)).toMatchObject({ schemaVersion: 2, credential: null });
    });

    it('keeps writing a native credential as the shipped version 2 record', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      await install(factory, await credential());
      expect(await readRecord(factory)).toMatchObject({ schemaVersion: 2 });
      expect(Object.keys((await readRecord(factory)).credential as object).sort())
        .toEqual(['grant', 'privateKey', 'publicJwk']);
    });

    it('rejects a stored public key that does not match the private key', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      const value = await fallbackCredential();
      const other = await runPromise(createFallbackDpopKeyMaterial());
      const port = createDefaultDpopStoragePort({ indexedDB: factory });
      const baseline = await port.read();
      if (baseline.kind !== 'success') throw new Error('Expected baseline');
      await expect(port.writeCredential(baseline.state.generation, {
        ...value, publicJwk: other.publicJwk, grant: grant(await thumbprint(other.publicJwk)),
      })).resolves.toMatchObject({ kind: 'failure', reason: 'storage-unavailable', cause: { stage: 'validate', reason: 'credential-rejected' } });
    });

    it('reads every state at the current version, and a fallback key at no lower one', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      await install(factory, await credential());
      const native = await readRecord(factory);
      await install(factory, await fallbackCredential());
      const fallback = await readRecord(factory);
      for (const record of [native, { ...native, credential: null }]) {
        expect(decodeDpopPersistentState({ ...record, schemaVersion: 3 })).toMatchObject({
          schemaVersion: 3, credential: record.credential === null ? null : { grant: expect.any(String) },
        });
      }
      expect(decodeDpopPersistentState({ ...fallback, schemaVersion: 2 })).toBeNull();
    });

    it.each([
      ['a truncated seed', (record: Record<string, unknown>) => ({
        ...record, credential: { ...(record.credential as object), privateKeySeed: new Uint8Array(31) },
      })],
      ['a P-256 public key', (record: Record<string, unknown>) => ({
        ...record,
        credential: {
          ...(record.credential as object),
          publicJwk: { crv: 'P-256', kty: 'EC', x: 'A'.repeat(43), y: 'A'.repeat(43) },
        },
      })],
    ])('does not decode %s', async (_label, tamper) => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      await install(factory, await fallbackCredential());
      expect(decodeDpopPersistentState(await readRecord(factory))).not.toBeNull();
      expect(decodeDpopPersistentState(tamper(await readRecord(factory)))).toBeNull();
    });

    it('keeps a shipped native credential when a nonsecure context reads it', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      const value = await credential();
      await install(factory, value);
      insecureContextCrypto();
      await expect(createDefaultDpopStoragePort({ indexedDB: factory }).read())
        .resolves.toMatchObject({ kind: 'failure', reason: 'storage-unavailable', cause: { stage: 'validate', reason: 'native-key-unavailable' } });
      vi.unstubAllGlobals();
      await expect(createDefaultDpopStoragePort({ indexedDB: factory }).read()).resolves.toMatchObject({
        kind: 'success', state: { credential: { grant: value.grant } },
      });
    });

    it('keeps the credential when the fallback library cannot load', async () => {
      const factory = new IDBFactory() as unknown as IDBFactory;
      const value = await fallbackCredential();
      await install(factory, value);
      vi.resetModules();
      vi.doMock('@daoyuan/crypto/ed25519-keys', async (importOriginal) => ({
        ...await importOriginal<typeof import('@daoyuan/crypto/ed25519-keys')>(),
        deriveEd25519PublicKey: () => Effect.fail(
          new CryptoOperationError('CRYPTO_UNAVAILABLE', 'Ed25519', 'export-key'),
        ),
      }));
      try {
        const isolated = await import('./dpop-persistence');
        await expect(isolated.createDefaultDpopStoragePort({ indexedDB: factory }).read())
          .resolves.toMatchObject({ kind: 'failure', reason: 'storage-unavailable', cause: { _tag: 'CryptoOperationError', reason: 'CRYPTO_UNAVAILABLE' } });
      } finally {
        vi.doUnmock('@daoyuan/crypto/ed25519-keys');
      }
      await expect(createDefaultDpopStoragePort({ indexedDB: factory }).read()).resolves.toMatchObject({
        kind: 'success', state: { credential: { grant: value.grant } },
      });
    });
  });
});
