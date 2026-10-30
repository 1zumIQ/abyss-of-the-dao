import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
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

async function credential(now = Date.now()): Promise<AuthDpopPersistentCredential> {
  const key = await nativeSubtleForTest().generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify'],
  ) as CryptoKeyPair;
  const exported = await nativeSubtleForTest().exportKey('jwk', key.publicKey);
  const publicJwk = {
    crv: exported.crv,
    kty: exported.kty,
    x: exported.x,
    y: exported.y,
  };
  return {
    privateKey: key.privateKey,
    publicJwk,
    grant: grant(await thumbprint(publicJwk), now),
  };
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
    expect(decodeDpopPersistentState(state)?.state).toEqual(state);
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
    expect(restored.kind).toBe('success');
    if (restored.kind !== 'success' || !restored.state.credential) {
      throw new Error('Expected the persisted DPoP credential');
    }
    expect(restored.state.credential).toMatchObject({
      grant: value.grant,
      publicJwk: value.publicJwk,
    });
    expect(restored.state.generation).not.toBe(baseline.state.generation);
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
    ['without SubtleCrypto', { randomUUID: () => globalThis.crypto.randomUUID() }],
    ['without a secure UUID', { subtle: nativeSubtleForTest() }],
  ])('stays unavailable %s, because the credential model has no fallback', (_label, api) => {
    const factory = new IDBFactory();
    vi.stubGlobal('crypto', api);
    try {
      expect(createDefaultDpopStoragePort({ indexedDB: factory }).isSupported()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
