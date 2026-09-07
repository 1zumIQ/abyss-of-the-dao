import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';
import {
  Buffer,
} from 'node:buffer';
import {
  generateKeyPairSync,
  createHash,
  sign,
  type KeyObject,
} from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  DymodTrustedPublicKeyRegistry,
} from '@/modules/dymod/server/signing-config';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  decodeRegistrySnapshotDescriptorWire,
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  registryIndexWireSchemaV2,
  identifyOpeningDirectory,
  openingDirectoryLocator,
  registrySnapshotDescriptorWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
} from '@/modules/registry/domain';
import {
  type WorkshopBlobMetadata,
  type WorkshopBlobRead,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import {
  createWorkshopPGliteTestDatabase,
  readWorkshopTestExpectedMigrationJournal,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  createDrizzleRegistryPublicationPersistence,
} from './publication/drizzle-persistence';
import {
  createDrizzleRegistryHistoryAdoptionPersistence,
} from './drizzle-history-adoption';
import {
  createWorkshopRegistryHistoryAdoptionService,
  WorkshopRegistryHistoryAdoptionError,
  type WorkshopRegistryHistoryAdoptionCandidate,
} from './history-adoption';
import {
  createWorkshopRegistryHistoryAdoptionSource,
} from '../../../../tooling/registry/history-adoption-source';

const ids = {
  request: '019b1022-8a8e-7a86-96e8-3d458ac38901',
  object: '019b1022-8a8e-7a86-96e8-3d458ac38902',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac38903',
  adoptionClaim: '019b1022-8a8e-7a86-96e8-3d458ac38904',
  nextRequest: '019b1022-8a8e-7a86-96e8-3d458ac38905',
  nextClaim: '019b1022-8a8e-7a86-96e8-3d458ac38906',
  directoryObject: '019b1022-8a8e-7a86-96e8-3d458ac38907',
} as const;

const publicOrigin = 'https://registry-adoption.public.example';
const keyId = 'preview-registry-v1';
const uploadedAt = new Date('2026-07-27T00:05:00.000Z');
const descriptorCreatedAt = '2026-07-27T00:00:00.000Z';
const descriptorExpiresAt = '2026-08-03T00:00:00.000Z';

function stream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(bytes));
      controller.close();
    },
  });
}

function publicMetadata(
  pathname: string,
  bytes: Uint8Array,
): WorkshopBlobMetadata<'public'> {
  const url = `${publicOrigin}/${pathname}`;
  return Object.freeze({
    pathname,
    url,
    downloadUrl: `${url}?download=1`,
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: '"index-etag"',
    size: bytes.byteLength,
    uploadedAt,
  });
}

function privateMetadata(
  bytes: Uint8Array,
): WorkshopBlobMetadata<'private'> {
  return Object.freeze({
    pathname: 'workshop-static/registry/v1/current.json',
    url: 'https://registry-adoption.private.example/current.json',
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'private, no-store',
    etag: '"current-etag"',
    size: bytes.byteLength,
    uploadedAt,
  });
}

function blobRead<Access extends 'public' | 'private'>(
  bytes: Uint8Array,
  metadata: WorkshopBlobMetadata<Access>,
): WorkshopBlobRead<Access> {
  return Object.freeze({ stream: stream(bytes), metadata });
}

function trustedKeys(publicKey: KeyObject): DymodTrustedPublicKeyRegistry {
  return Object.freeze({
    trustDomain: 'preview',
    keyIds: Object.freeze([keyId]),
    getPublicKey(requestedKeyId: string) {
      return requestedKeyId === keyId ? publicKey : undefined;
    },
  });
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

async function sourceFixture(
  packages: readonly unknown[] = [],
  options: Readonly<{version?: 1 | 2; directoryInput?: unknown; corruptDirectory?: boolean; invalidDirectoryMetadata?: boolean}> = {},
): Promise<ReturnType<typeof createWorkshopRegistryHistoryAdoptionSource>> {
  const directory = options.version === 2
    ? await identifyOpeningDirectory(options.directoryInput ?? buildOpeningDirectory([])) : null;
  const indexCanonical = directory === null
    ? encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {schemaVersion: 1, cardManifests: [], packages})
    : encodeRegistryCanonicalJson(registryIndexWireSchemaV2, {schemaVersion: 2, cardManifests: [], packages, openingDirectory: openingDirectoryLocator(directory)});
  const verifiedIndex = await verifyRegistryIndexCanonicalBytes(
    indexCanonical.bytes,
  );
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const unsigned = decodeRegistrySnapshotDescriptorWire({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '7',
    createdAt: descriptorCreatedAt,
    expiresAt: descriptorExpiresAt,
    contentBaseUrl: `${publicOrigin}/`,
    indexPath:
      `workshop-static/registry/v1/indexes/${verifiedIndex.identity.sha256}.json`,
    indexSha256: verifiedIndex.identity.sha256,
    indexByteLength: indexCanonical.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
  });
  const signature = sign(
    null,
    createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes,
    privateKey,
  );
  const descriptor = decodeRegistrySnapshotDescriptorWire({
    ...unsigned,
    signature: {
      ...unsigned.signature,
      value: base64Url(signature),
    },
  });
  const descriptorCanonical = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  );
  const blob: WorkshopRegistryReadinessBlobPort = Object.freeze({
    environment: 'preview',
    readCurrentPointerFresh: async () => blobRead<'private'>(
      descriptorCanonical.bytes,
      privateMetadata(descriptorCanonical.bytes),
    ),
    readPublicIndexFresh: async pathname => {
      if (pathname === descriptor.indexPath) return blobRead<'public'>(indexCanonical.bytes, publicMetadata(descriptor.indexPath, indexCanonical.bytes));
      if (directory === null || pathname !== openingDirectoryLocator(directory).pathname) return null;
      const bytes = directory.identity.bytes;
      const metadata = publicMetadata(pathname, bytes);
      if (options.corruptDirectory) bytes[0] = 0x20;
      return blobRead<'public'>(bytes, options.invalidDirectoryMetadata ? {...metadata, cacheControl: 'public, max-age=60'} : metadata);
    },
  });
  return createWorkshopRegistryHistoryAdoptionSource({
    environment: 'preview',
    publicOrigin,
    blob,
    trustedPublicKeys: trustedKeys(publicKey),
  });
}

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

function adoptionPersistence(
  expectedJournal = readWorkshopTestExpectedMigrationJournal(),
) {
  const generatedIds = [
    ids.request,
    ids.object,
    ids.snapshot,
    ids.adoptionClaim,
    ids.directoryObject,
  ][Symbol.iterator]();
  return createDrizzleRegistryHistoryAdoptionPersistence({
    execute: testDatabase.execute,
    expectedJournal,
    generateId: () => generatedIds.next().value!,
  });
}

async function expectDatabaseMismatchWithoutRegistryWrites(
  service: ReturnType<typeof createWorkshopRegistryHistoryAdoptionService>,
): Promise<void> {
  await expect(service.apply()).rejects.toMatchObject({
    code: 'REGISTRY_HISTORY_DATABASE_MISMATCH',
  });
  const count = await testDatabase.database.query<{ count: number }>(
    'select count(*)::int as count from workshop_registry_publication_requests',
  );
  expect(count.rows[0]?.count).toBe(0);
}

async function candidate(): Promise<WorkshopRegistryHistoryAdoptionCandidate> {
  return (await sourceFixture()).readAuthenticatedEmptyCurrent();
}

async function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

describe('Drizzle Registry current-history adoption', () => {
  it('rejects a verified nonempty Index before any database write', async () => {
    const source = await sourceFixture([{
      packageId: 'dlc:daoyuan.adoption_fixture',
      availability: 'withdrawn',
      releases: [{
        version: '1.0.0',
        artifact: { sha256: 'a'.repeat(64) },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
      }],
    }]);
    const service = createWorkshopRegistryHistoryAdoptionService(
      source,
      adoptionPersistence(),
    );

    await expect(service.prepare()).rejects.toMatchObject({
      code: 'REGISTRY_HISTORY_SOURCE_INVALID',
      operatorStage: 'index-empty',
    });
    const counts = await testDatabase.database.query<{
      requests: number;
      objects: number;
      snapshots: number;
      heads: number;
    }>(`
      select
        (select count(*)::int from workshop_registry_publication_requests) as requests,
        (select count(*)::int from workshop_registry_objects) as objects,
        (select count(*)::int from workshop_registry_snapshots) as snapshots,
        (select count(*)::int from workshop_registry_heads) as heads
    `);
    expect(counts.rows[0]).toEqual({
      requests: 0,
      objects: 0,
      snapshots: 0,
      heads: 0,
    });
  });

  it('adopts and exactly replays the complete V2 empty directory closure', async () => {
    const source = await sourceFixture([], {version: 2});
    const service = createWorkshopRegistryHistoryAdoptionService(source, adoptionPersistence());
    await expect(service.prepare()).resolves.toMatchObject({changed: false});
    await expect(service.apply()).resolves.toMatchObject({changed: true});
    await expect(service.apply()).resolves.toMatchObject({changed: false});
    const state = await testDatabase.database.query<{kind: string; status: string; opening_directory_object_id: string}>(`
      select object.kind, object.status, snapshot.opening_directory_object_id
      from workshop_registry_objects object cross join workshop_registry_snapshots snapshot order by object.kind
    `);
    expect(state.rows).toEqual([
      {kind: 'index', status: 'verified', opening_directory_object_id: ids.directoryObject},
      {kind: 'opening_directory', status: 'verified', opening_directory_object_id: ids.directoryObject},
    ]);
  });

  it.each([
    [{corruptDirectory: true}, 'opening-directory-integrity'],
    [{invalidDirectoryMetadata: true}, 'opening-directory-metadata'],
  ] as const)('rejects invalid V2 provider evidence %j before adoption', async (fault, stage) => {
    const source = await sourceFixture([], {version: 2, ...fault});
    const service = createWorkshopRegistryHistoryAdoptionService(source, adoptionPersistence());
    await expect(service.apply()).rejects.toMatchObject({code: 'REGISTRY_HISTORY_SOURCE_INVALID', operatorStage: stage});
    const rows = await testDatabase.database.query<{count: number}>('select count(*)::int as count from workshop_registry_objects');
    expect(rows.rows[0]?.count).toBe(0);
  });

  it('rejects a nonempty directory referenced by an empty V2 Index', async () => {
    const directoryInput = buildOpeningDirectory([{packageId: 'dlc:daoyuan.adoption_fixture', version: '1.0.0', displayName: 'Adoption fixture', openingPresets: {'entry_018f0000-0000-7000-8000-000000000001': {displayName: '姓名', scope: 'partial', values: {protagonist: {name: '林青'}}}}, openingPresetOrder: ['entry_018f0000-0000-7000-8000-000000000001']}]);
    const source = await sourceFixture([], {version: 2, directoryInput});
    await expect(source.readAuthenticatedEmptyCurrent()).rejects.toMatchObject({operatorStage: 'opening-directory-empty'});
  });

  it.each(['etag', 'uploadedAt'] as const)('includes directory %s in the existing authenticated adoption fence', async field => {
    const original = await (await sourceFixture([], {version: 2})).readAuthenticatedEmptyCurrent();
    if (original.openingDirectory === null) throw new Error('Expected V2 directory');
    const directory = {...original.openingDirectory, [field]: field === 'etag' ? 'changed-directory-etag' : new Date(original.openingDirectory.uploadedAt.getTime() - 1000)};
    let reads = 0;
    const service = createWorkshopRegistryHistoryAdoptionService({readAuthenticatedEmptyCurrent: async () => ++reads === 1 ? original : {...original, openingDirectory: directory}}, adoptionPersistence());
    await expect(service.apply()).rejects.toMatchObject({code: 'REGISTRY_HISTORY_FENCE_CHANGED'});
    const rows = await testDatabase.database.query<{count: number}>('select count(*)::int as count from workshop_registry_objects');
    expect(rows.rows[0]?.count).toBe(0);
  });

  it('rejects a partial V2 adoption whose directory closure has been removed', async () => {
    const source = await sourceFixture([], {version: 2});
    const service = createWorkshopRegistryHistoryAdoptionService(source, adoptionPersistence());
    await service.apply();
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.exec(`update workshop_registry_snapshots set opening_directory_object_id = null; delete from workshop_registry_objects where kind::text = 'opening_directory'`);
    } finally { await testDatabase.database.exec('set session_replication_role = origin'); }
    await expect(service.apply()).rejects.toMatchObject({code: 'REGISTRY_HISTORY_DATABASE_MISMATCH'});
    const rows = await testDatabase.database.query<{count: number}>('select count(*)::int as count from workshop_registry_objects');
    expect(rows.rows[0]?.count).toBe(1);
  });

  it('retains an earlier V1 source-envelope identity when the same historical Index is already adopted', async () => {
    const source = await sourceFixture();
    const current = await source.readAuthenticatedEmptyCurrent();
    const sourceEnvelope = {...current.sourceEnvelope as {data: unknown}, schemaVersion: 1};
    const historical = {...current, sourceEnvelope, sourceHash: createHash('sha256').update(requireCanonicalJson(sourceEnvelope)).digest('hex')};
    const persistence = adoptionPersistence();
    await persistence.apply(historical, async () => undefined);
    await expect(createWorkshopRegistryHistoryAdoptionService(source, persistence).apply()).resolves.toMatchObject({changed: false});
    const rows = await testDatabase.database.query<{source_schema: number; source_hash: string}>("select (source_envelope->>'schemaVersion')::int as source_schema, source_hash from workshop_registry_publication_requests");
    expect(rows.rows).toEqual([{source_schema: 1, source_hash: historical.sourceHash}]);
  });

  it('keeps dry-run read-only and applies one complete current history', async () => {
    const source = await sourceFixture();
    const service = createWorkshopRegistryHistoryAdoptionService(
      source,
      adoptionPersistence(),
    );

    await expect(service.prepare()).resolves.toEqual({
      environment: 'preview',
      generation: '7',
      changed: false,
    });
    const before = await testDatabase.database.query<{ count: number }>(
      'select count(*)::int as count from workshop_registry_publication_requests',
    );
    expect(before.rows[0]?.count).toBe(0);

    await expect(service.apply()).resolves.toEqual({
      environment: 'preview',
      generation: '7',
      changed: true,
    });
    const state = await testDatabase.database.query<{
      request_id: string;
      request_status: string;
      request_kind: string;
      attempt_count: number;
      source_schema: number;
      allocated_generation: string;
      object_id: string;
      object_status: string;
      object_etag: string;
      snapshot_id: string;
      snapshot_status: string;
      descriptor_schema: number;
      head_revision: string;
    }>(`
      select
        request.request_id,
        request.status::text as request_status,
        request.kind::text as request_kind,
        request.attempt_count,
        (request.source_envelope ->> 'schemaVersion')::int as source_schema,
        request.allocated_generation::text,
        object.object_id,
        object.status::text as object_status,
        object.etag as object_etag,
        snapshot.snapshot_id,
        snapshot.status::text as snapshot_status,
        (snapshot.descriptor_envelope ->> 'schemaVersion')::int as descriptor_schema,
        head.revision::text as head_revision
      from workshop_registry_publication_requests as request
      join workshop_registry_snapshots as snapshot using (request_id)
      join workshop_registry_objects as object
        on object.object_id = snapshot.index_object_id
      join workshop_registry_heads as head
        on head.snapshot_id = snapshot.snapshot_id
    `);
    expect(state.rows).toEqual([{
      request_id: ids.request,
      request_status: 'succeeded',
      request_kind: 'snapshot_renewal',
      attempt_count: 1,
      source_schema: 2,
      allocated_generation: '7',
      object_id: ids.object,
      object_status: 'verified',
      object_etag: '"index-etag"',
      snapshot_id: ids.snapshot,
      snapshot_status: 'published',
      descriptor_schema: 1,
      head_revision: '0',
    }]);
  });

  it('rejects an unexpected migration plan without writing Registry state', async () => {
    const expectedJournal = readWorkshopTestExpectedMigrationJournal().map((
      entry,
      index,
    ) => index === 0
      ? Object.freeze({ ...entry, hash: 'f'.repeat(64) })
      : entry);
    const service = createWorkshopRegistryHistoryAdoptionService(
      await sourceFixture(),
      adoptionPersistence(expectedJournal),
    );

    await expectDatabaseMismatchWithoutRegistryWrites(service);
  });

  it.each([
    {
      name: 'a missing journal table',
      mutate: async () => {
        await testDatabase.database.exec(
          'drop table drizzle.__workshop_migrations',
        );
      },
    },
    {
      name: 'a partial journal',
      mutate: async () => {
        await testDatabase.database.exec(`
          delete from drizzle.__workshop_migrations
          where id = (select max(id) from drizzle.__workshop_migrations)
        `);
      },
    },
    {
      name: 'a future journal row',
      mutate: async () => {
        await testDatabase.database.exec(`
          insert into drizzle.__workshop_migrations (hash, created_at)
          select '${'a'.repeat(64)}', max(created_at) + 1
          from drizzle.__workshop_migrations
        `);
      },
    },
    {
      name: 'a reordered journal',
      mutate: async () => {
        await testDatabase.database.exec(`
          update drizzle.__workshop_migrations
          set id = id + 100
          where id = 1
        `);
      },
    },
    {
      name: 'a journal hash mismatch',
      mutate: async () => {
        await testDatabase.database.exec(`
          update drizzle.__workshop_migrations
          set hash = '${'b'.repeat(64)}'
          where id = 1
        `);
      },
    },
    {
      name: 'a journal timestamp mismatch',
      mutate: async () => {
        await testDatabase.database.exec(`
          update drizzle.__workshop_migrations
          set created_at = created_at + 1
          where id = 1
        `);
      },
    },
  ])('rejects $name without writing Registry state', async ({ mutate }) => {
    await mutate();
    const service = createWorkshopRegistryHistoryAdoptionService(
      await sourceFixture(),
      adoptionPersistence(),
    );

    await expectDatabaseMismatchWithoutRegistryWrites(service);
  });

  it('returns unchanged for an exact retry', async () => {
    const source = await sourceFixture();
    const persistence = adoptionPersistence();
    const service = createWorkshopRegistryHistoryAdoptionService(
      source,
      persistence,
    );
    await service.apply();

    await expect(service.apply()).resolves.toMatchObject({ changed: false });
    const counts = await testDatabase.database.query<{
      requests: number;
      objects: number;
      snapshots: number;
      heads: number;
    }>(`
      select
        (select count(*)::int from workshop_registry_publication_requests) as requests,
        (select count(*)::int from workshop_registry_objects) as objects,
        (select count(*)::int from workshop_registry_snapshots) as snapshots,
        (select count(*)::int from workshop_registry_heads) as heads
    `);
    expect(counts.rows[0]).toEqual({
      requests: 1,
      objects: 1,
      snapshots: 1,
      heads: 1,
    });
  });

  it('fails closed on partial durable state without adding rows', async () => {
    const source = await sourceFixture();
    const persistence = adoptionPersistence();
    const service = createWorkshopRegistryHistoryAdoptionService(
      source,
      persistence,
    );
    await service.apply();
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.exec('delete from workshop_registry_heads');
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    await expect(service.apply()).rejects.toMatchObject({
      code: 'REGISTRY_HISTORY_DATABASE_MISMATCH',
    });
    const counts = await testDatabase.database.query<{
      requests: number;
      objects: number;
      snapshots: number;
      heads: number;
    }>(`
      select
        (select count(*)::int from workshop_registry_publication_requests) as requests,
        (select count(*)::int from workshop_registry_objects) as objects,
        (select count(*)::int from workshop_registry_snapshots) as snapshots,
        (select count(*)::int from workshop_registry_heads) as heads
    `);
    expect(counts.rows[0]).toEqual({
      requests: 1,
      objects: 1,
      snapshots: 1,
      heads: 0,
    });
  });

  it('fails closed when an adopted durable row no longer matches exactly', async () => {
    const source = await sourceFixture();
    const persistence = adoptionPersistence();
    const service = createWorkshopRegistryHistoryAdoptionService(
      source,
      persistence,
    );
    await service.apply();
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set completed_at = completed_at + interval '1 millisecond'
      `);
    } finally {
      await testDatabase.database.exec(
        'set session_replication_role = origin',
      );
    }

    await expect(service.apply()).rejects.toMatchObject({
      code: 'REGISTRY_HISTORY_DATABASE_MISMATCH',
    });
    const count = await testDatabase.database.query<{ count: number }>(
      'select count(*)::int as count from workshop_registry_publication_requests',
    );
    expect(count.rows[0]?.count).toBe(1);
  });

  it('rolls back when the authenticated provider fence changes', async () => {
    const original = await candidate();
    let reads = 0;
    const service = createWorkshopRegistryHistoryAdoptionService(
      {
        async readAuthenticatedEmptyCurrent() {
          reads += 1;
          return reads === 1
            ? original
            : Object.freeze({
                ...original,
                currentEtag: '"changed-current-etag"',
              });
        },
      },
      adoptionPersistence(),
    );

    await expect(service.apply()).rejects.toMatchObject({
      code: 'REGISTRY_HISTORY_FENCE_CHANGED',
    });
    const count = await testDatabase.database.query<{ count: number }>(
      'select count(*)::int as count from workshop_registry_publication_requests',
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it.each([
    {
      name: 'Index ETag',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          index: Object.freeze({
            ...original.index,
            etag: '"changed-index-etag"',
          }),
        }),
    },
    {
      name: 'Index provider timestamp',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          index: Object.freeze({
            ...original.index,
            uploadedAt: new Date(original.index.uploadedAt.getTime() + 1),
          }),
        }),
    },
    {
      name: 'current pointer provider timestamp',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          currentUploadedAt: new Date(original.currentUploadedAt.getTime() + 1),
        }),
    },
    {
      name: 'Index provider URL',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          index: Object.freeze({
            ...original.index,
            url: `${original.index.url}?changed=1`,
          }),
        }),
    },
    {
      name: 'descriptor canonical identity',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          descriptorCanonicalJson: `${original.descriptorCanonicalJson}\n`,
        }),
    },
    {
      name: 'Index canonical identity',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          index: Object.freeze({
            ...original.index,
            canonicalJson: `${original.index.canonicalJson}\n`,
          }),
        }),
    },
    {
      name: 'source identity',
      change: (original: WorkshopRegistryHistoryAdoptionCandidate) =>
        Object.freeze({
          ...original,
          sourceHash: 'f'.repeat(64),
        }),
    },
  ])('rolls back when the authenticated $name fence changes', async ({
    change,
  }) => {
    const original = await candidate();
    let reads = 0;
    const service = createWorkshopRegistryHistoryAdoptionService(
      {
        async readAuthenticatedEmptyCurrent() {
          reads += 1;
          return reads === 1 ? original : change(original);
        },
      },
      adoptionPersistence(),
    );

    await expect(service.apply()).rejects.toMatchObject({
      code: 'REGISTRY_HISTORY_FENCE_CHANGED',
    });
    const count = await testDatabase.database.query<{ count: number }>(
      'select count(*)::int as count from workshop_registry_publication_requests',
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('allocates the next normal publication at adopted generation plus one', async () => {
    const adoptedCandidate = await candidate();
    const service = createWorkshopRegistryHistoryAdoptionService(
      {
        readAuthenticatedEmptyCurrent: async () => adoptedCandidate,
      },
      adoptionPersistence(),
    );
    await service.apply();
    const publication = createDrizzleRegistryPublicationPersistence();

    const claimed = await inTransaction(async (transaction) => {
      await publication.prepareRequest(transaction, {
        requestId: ids.nextRequest,
        environment: 'preview',
        trustDomain: 'preview',
        idempotencyKey: 'registry-history-adoption-next-generation-test',
        sourceChangedAt: '2026-07-27T01:00:00.000Z',
        sourceEnvelope: adoptedCandidate.sourceEnvelope,
        expectedHeadDescriptorHash: adoptedCandidate.descriptorHash,
      });
      return publication.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimScope: 'renewal',
        expectedRequestId: ids.nextRequest,
        claimedBy: 'history-adoption-test',
        claimToken: ids.nextClaim,
        leaseSeconds: 60,
      });
    });

    expect(claimed.status).toBe('claimed');
    if (claimed.status !== 'claimed') {
      throw new WorkshopRegistryHistoryAdoptionError(
        'REGISTRY_HISTORY_DATABASE_MISMATCH',
      );
    }
    expect(claimed.claim.request.allocatedGeneration).toBe('8');
    expect(claimed.claim.request.queueOrdinal).toBe('2');
  });
});
