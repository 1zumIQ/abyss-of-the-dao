import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
} from './persistence';

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38101',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38102',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac38103',
  plannedRelease: '019b1022-8a8e-7a86-96e8-3d458ac38104',
  approvalDecision: '019b1022-8a8e-7a86-96e8-3d458ac38105',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38106',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38107',
  authoringSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac38108',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac38109',
  request1: '019b1022-8a8e-7a86-96e8-3d458ac38110',
  request2: '019b1022-8a8e-7a86-96e8-3d458ac38111',
  request3: '019b1022-8a8e-7a86-96e8-3d458ac38112',
  request4: '019b1022-8a8e-7a86-96e8-3d458ac38113',
  request5: '019b1022-8a8e-7a86-96e8-3d458ac38114',
  document1: '019b1022-8a8e-7a86-96e8-3d458ac38120',
  index1: '019b1022-8a8e-7a86-96e8-3d458ac38121',
  index2: '019b1022-8a8e-7a86-96e8-3d458ac38122',
  snapshot1: '019b1022-8a8e-7a86-96e8-3d458ac38123',
  snapshot2: '019b1022-8a8e-7a86-96e8-3d458ac38124',
  claim1: '019b1022-8a8e-7a86-96e8-3d458ac38130',
  claim2: '019b1022-8a8e-7a86-96e8-3d458ac38131',
  claim3: '019b1022-8a8e-7a86-96e8-3d458ac38132',
  relationAlpha: '019b1022-8a8e-7a86-96e8-3d458ac38140',
  relationBeta: '019b1022-8a8e-7a86-96e8-3d458ac38141',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.registry_adapter`;
const version = '1.0.0';
const indexSha256 = 'a'.repeat(64);
const releaseDocumentSha256 = 'b'.repeat(64);
const artifactSha256 = 'c'.repeat(64);
const relationAlphaId = 'dlc:daoyuan.registry_alpha';
const relationBetaId = 'dlc:daoyuan.registry_beta';
const publicationFailure = registryPublicationFailureCodec.encode({
  code: 'INDEX_WRITE_FAILED',
  phase: 'publish_objects',
  retryable: true,
});

function releasePublishedSource(input: Readonly<{
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
  publishedAt?: string;
}> = {}) {
  const dependencies = input.dependencies ?? {
    'daoyuan.core': '>=5.2.0 <6.0.0',
  };
  const conflicts = input.conflicts ?? {};
  const publishedAt = input.publishedAt ?? '2026-07-20T00:00:00.000Z';
  const publisher = {
    publisherId,
    currentDisplayName: 'Registry Adapter',
    currentAvatarUrl: null,
  } as const;
  const release = {
    version,
    availability: 'available',
    displayName: 'Registry Adapter',
    summary: 'An exact Registry publication persistence fixture.',
    tags: ['utility'] as ['utility'],
    publishedAt,
    contentVersion: 1,
    counts: {
      openingPresets: 0,
      dependencies: Object.keys(dependencies).length,
      conflicts: Object.keys(conflicts).length,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      scriptEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies,
    conflicts,
    thumbnail: null,
    releaseDocument: {
      pathname:
        `packages/${ids.packageRecord}/releases/${version}/release-document.json`,
      sha256: releaseDocumentSha256,
      byteLength: 256,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: artifactSha256,
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  } as const;
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId: ids.publication,
    plannedReleaseId: ids.plannedRelease,
    package: {
      packageRecordId: ids.packageRecord,
      packageId,
      type: 'mod',
      publisher,
    },
    release,
    targetPackage: {
      packageId,
      type: 'mod',
      availability: 'available',
      publisher,
      releases: [release],
    },
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId,
        publicProjectionRevision: 0,
        publicProjectionChangedAt: '2026-07-20T00:00:00.000Z',
      },
    },
  });
}

const releaseSource = releasePublishedSource();

function cardManifestSource(tag = 'default') {
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'card_manifests_changed',
    cardManifests: [],
    ...(tag === 'default' ? {} : { ignoredByEncoder: tag }),
  });
}

function descriptor(generation: string) {
  return {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation,
    createdAt: '2026-07-20T01:00:00.000Z',
    expiresAt: '2026-07-27T01:00:00.000Z',
    contentBaseUrl: 'https://preview.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 512,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  } as const;
}

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleRegistryPublicationPersistence();

async function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

async function seedReleasePublication(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name,
        public_projection_changed_at, identity_snapshot_observed_at,
        created_at, updated_at, last_seen_at
      ) values (
        '${ids.profile}', 'dsk_v1_${'d'.repeat(64)}', '${publisherId}',
        'registry-adapter', 'Registry Adapter', 'Registry Adapter',
        '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z',
        '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z',
        '2026-07-20T00:00:00.000Z'
      );
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values (
        '${ids.packageRecord}', 'mod', 'registry_adapter', '${ids.profile}',
        '${publisherId}', '${ids.profile}'
      );
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, version, planned_release_id,
        input_envelope, input_hash
      ) values (
        '${ids.publication}', '${ids.approvalDecision}', '${ids.submission}',
        '${ids.packageRecord}', '${version}', '${ids.plannedRelease}',
        '{"schemaVersion":1,"data":{"configuration":"configured","plannedReleaseId":"${ids.plannedRelease}","sourceLineage":{"releasePublicationId":"${ids.publication}","approvalDecisionId":"${ids.approvalDecision}","submissionId":"${ids.submission}","packageRecordId":"${ids.packageRecord}","workItemId":"${ids.workItem}","snapshotId":"${ids.authoringSnapshot}","snapshotHash":"${'1'.repeat(64)}","validationRunId":"${ids.validationRun}","rulesetVersion":"workshop-v1","reportHash":"${'3'.repeat(64)}","contentHash":"${'4'.repeat(64)}","packageId":"${packageId}","version":"${version}","baseReleaseId":null},"environment":"preview","trustDomain":"preview","keyId":"preview-key","buildProfile":{"contentCompiler":{},"archive":{}},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"https://preview.example","approvalCatalog":{"schemaVersion":1,"data":{"cardManifests":[],"packages":[]}},"approvalCatalogHash":"${'5'.repeat(64)}","frozenAt":"2026-07-20T00:00:00.000Z"}}',
        '${'6'.repeat(64)}'
      );
    `);
  });
}

async function seedRelationPackages(): Promise<void> {
  await testDatabase.database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, created_by_profile_id, first_published_at
    ) values
      ($1, 'dlc', 'registry_alpha', $3, statement_timestamp() - interval '1 day'),
      ($2, 'dlc', 'registry_beta', $3, statement_timestamp() - interval '1 day')
  `, [ids.relationAlpha, ids.relationBeta, ids.profile]);
}

function releaseRequestInput(
  requestId: string,
  releaseDocumentObjectId: string,
  idempotencyKey: string,
  sourceEnvelope: unknown = releaseSource,
  relatedPackageRecords?: Readonly<Record<string, string>>,
) {
  return {
    requestId,
    environment: 'preview' as const,
    trustDomain: 'preview' as const,
    idempotencyKey,
    sourceChangedAt: '2026-07-20T00:00:00.000Z',
    sourceEnvelope,
    packageRecordId: ids.packageRecord,
    relatedPackageRecords,
    releaseDocumentObjectId,
  };
}

async function readWithdrawalReservation() {
  return inTransaction((transaction) => (
    persistence.lockPackageWithdrawalReservation(transaction, {
      packageRecordId: ids.packageRecord,
      environment: 'preview',
      trustDomain: 'preview',
    })
  ));
}

async function setCorePublicationStatus(status: 'failed' | 'succeeded'): Promise<void> {
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    if (status === 'failed') {
      await testDatabase.database.query(`
        update workshop_release_publications
        set status = 'failed', updated_at = statement_timestamp()
        where release_publication_id = $1
      `, [ids.publication]);
      return;
    }
    await testDatabase.database.query(`
      update workshop_release_publications
      set status = 'succeeded', object_plan_count = 1,
        object_plan_hash = $2, object_plan_sealed_at = statement_timestamp(),
        updated_at = statement_timestamp()
      where release_publication_id = $1
    `, [ids.publication, 'e'.repeat(64)]);
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
}

async function prepareGlobalRequest(
  requestId: string,
  idempotencyKey: string,
  sourceChangedAt: string,
) {
  return inTransaction((transaction) => persistence.prepareRequest(transaction, {
    requestId,
    environment: 'preview',
    trustDomain: 'preview',
    idempotencyKey,
    sourceChangedAt,
    sourceEnvelope: cardManifestSource(),
  }));
}

async function claim(claimToken: string, releaseRequestId?: string) {
  const base = {
    environment: 'preview',
    trustDomain: 'preview',
    claimedBy: 'registry-adapter-test',
    claimToken,
    leaseSeconds: 60,
  } as const;
  return inTransaction((transaction) => persistence.claimNextRequest(
    transaction,
    releaseRequestId === undefined
      ? { ...base, claimScope: 'metadata' }
      : {
          ...base,
          claimScope: 'release',
          expectedRequestId: releaseRequestId,
        },
  ));
}

async function publishObject(
  fence: Readonly<{ requestId: string; claimToken: string }>,
  objectId: string,
): Promise<void> {
  await inTransaction(async (transaction) => {
    const written = await persistence.recordObjectWritten(transaction, {
      fence,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    expect(written.status).toBe('written');
    const verified = await persistence.recordObjectVerified(transaction, {
      fence,
      objectId,
    });
    expect(verified.status).toBe('verified');
    await expect(persistence.recordObjectWritten(transaction, {
      fence,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    })).resolves.toMatchObject({ status: 'verified' });
    await expect(persistence.recordObjectVerified(transaction, {
      fence,
      objectId,
    })).resolves.toMatchObject({ status: 'verified' });
  });
}

describe('Drizzle Registry publication persistence', () => {
  it('requires the fenced opening directory object before a snapshot can become ready', async () => {
    await seedReleasePublication();
    await inTransaction(transaction => persistence.prepareRequest(transaction, releaseRequestInput(ids.request1, ids.document1, 'opening-ready-closure')));
    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new Error('Expected claim');
    const fence = {requestId: ids.request1, claimToken: ids.claim1};
    const directory = {objectId: ids.index2, pathname: `workshop-static/registry/v1/opening-directories/${'d'.repeat(64)}.json`, sha256: 'd'.repeat(64), byteLength: 65};
    const plan = await inTransaction(transaction => persistence.planIndexSnapshot(transaction, {fence, indexObjectId: ids.index1, snapshotId: ids.snapshot1, indexSha256, indexByteLength: 512, openingDirectory: directory}));
    expect(plan.snapshot.openingDirectoryObjectId).toBe(directory.objectId);
    await publishObject(fence, ids.document1);
    await publishObject(fence, plan.indexObject.objectId);
    const ready = () => inTransaction(transaction => persistence.recordSnapshotReady(transaction, {fence, snapshotId: ids.snapshot1, descriptorEnvelope: descriptor(claimed.claim.request.allocatedGeneration)}));
    await expect(ready()).rejects.toMatchObject({code: 'state_conflict'});
    await publishObject(fence, directory.objectId);
    await expect(ready()).resolves.toMatchObject({status: 'ready', openingDirectoryObjectId: directory.objectId});
  });

  it('prepares an exact request and ReleaseDocument ledger idempotently', async () => {
    await seedReleasePublication();
    const input = {
      requestId: ids.request1,
      environment: 'preview' as const,
      trustDomain: 'preview' as const,
      idempotencyKey: `release:${ids.publication}`,
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
      sourceEnvelope: releaseSource,
      releaseDocumentObjectId: ids.document1,
    };

    const first = await inTransaction(
      (transaction) => persistence.prepareRequest(transaction, input),
    );
    expect(first).toMatchObject({
      changed: true,
      request: {
        requestId: ids.request1,
        kind: 'release_published',
        status: 'pending',
      },
      releaseDocumentObject: {
        objectId: ids.document1,
        status: 'planned',
        canonicalSha256: releaseDocumentSha256,
      },
    });

    const replay = await inTransaction(
      (transaction) => persistence.prepareRequest(transaction, {
        ...input,
        requestId: ids.request2,
        releaseDocumentObjectId: ids.index2,
      }),
    );
    expect(replay.changed).toBe(false);
    expect(replay.request.requestId).toBe(ids.request1);
    expect(replay.releaseDocumentObject?.objectId).toBe(ids.document1);

    const changedSource = structuredClone(releaseSource);
    if (changedSource.data.kind !== 'release_published') throw new Error('Expected release fixture');
    changedSource.data.release.summary = 'Different release content';
    changedSource.data.targetPackage.releases[0]!.summary = 'Different release content';
    await expect(inTransaction(transaction => persistence.prepareRequest(transaction, {
      ...input,
      requestId: ids.request3,
      sourceEnvelope: changedSource,
    }))).rejects.toMatchObject({ code: 'state_conflict' });

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, {
        ...input,
        requestId: ids.request3,
        sourceChangedAt: '2026-07-20T00:00:01.000Z',
        sourceEnvelope: releasePublishedSource({
          publishedAt: '2026-07-20T00:00:01.000Z',
        }),
      }),
    )).rejects.toMatchObject({
      code: 'state_conflict',
    } satisfies Partial<RegistryPublicationPersistenceError>);
  });

  it('replays a stored v3 source by its normalized facts and preserves its original hash', async () => {
    const idempotencyKey = 'card-manifests:historical-replay';
    const sourceChangedAt = '2026-07-20T00:00:00.000Z';
    await prepareGlobalRequest(ids.request1, idempotencyKey, sourceChangedAt);
    // Literal historical wire, rather than bytes generated by the current codec.
    const storedJson = '{"data":{"cardManifests":[],"kind":"card_manifests_changed"},"schemaVersion":3}';
    const storedHash = createHash('sha256').update(storedJson).digest('hex');
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set source_envelope = '${storedJson}', source_hash = '${storedHash}'
        where request_id = '${ids.request1}'
      `);
    });

    const replay = await inTransaction(transaction => persistence.prepareRequest(transaction, {
      requestId: ids.request2,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey,
      sourceChangedAt,
      sourceEnvelope: cardManifestSource(),
    }));
    expect(replay).toMatchObject({
      changed: false,
      request: {
        requestId: ids.request1,
        sourceHash: storedHash,
        sourceEnvelope: { schemaVersion: 3, data: { kind: 'card_manifests_changed', cardManifests: [] } },
      },
    });
    expect(await inTransaction(transaction => persistence.readRequest(transaction, ids.request1)))
      .toEqual(replay.request);
    await expect(inTransaction(transaction => persistence.prepareRequest(transaction, {
      requestId: ids.request2,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey,
      sourceChangedAt: '2026-07-20T00:00:01.000Z',
      sourceEnvelope: cardManifestSource(),
    }))).rejects.toMatchObject({ code: 'state_conflict' });
  });

  it('locks every frozen package relation while preserving exact replay', async () => {
    await seedReleasePublication();
    await seedRelationPackages();
    const source = releasePublishedSource({
      dependencies: {
        'daoyuan.core': '>=5.2.0 <6.0.0',
        [relationAlphaId]: '^1.0.0',
      },
      conflicts: { [relationBetaId]: '^2.0.0' },
    });
    const reversedRelationOrder = {
      [relationBetaId]: ids.relationBeta,
      [relationAlphaId]: ids.relationAlpha,
    };
    const input = releaseRequestInput(
      ids.request1,
      ids.document1,
      `release-relations:${ids.publication}`,
      source,
      reversedRelationOrder,
    );

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, input),
    )).resolves.toMatchObject({
      changed: true,
      request: { requestId: ids.request1, status: 'pending' },
    });

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, releaseRequestInput(
        ids.request2,
        ids.index1,
        'release-relations:source-alias',
        source,
        {
          [relationAlphaId]: ids.packageRecord,
          [relationBetaId]: ids.relationBeta,
        },
      )),
    )).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, releaseRequestInput(
        ids.request3,
        ids.index2,
        'release-relations:missing-target',
        source,
        { [relationAlphaId]: ids.relationAlpha },
      )),
    )).rejects.toMatchObject({ code: 'invalid_input' });

    await testDatabase.database.query(`
      update workshop_packages
      set deleted_at = statement_timestamp(),
          deleted_by_profile_id = $2,
          availability_revision = availability_revision + 1,
          availability_updated_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where package_record_id = $1
    `, [ids.relationBeta, ids.profile]);

    const replay = await inTransaction(
      (transaction) => persistence.prepareRequest(transaction, releaseRequestInput(
        ids.request4,
        ids.snapshot1,
        `release-relations:${ids.publication}`,
        source,
        {
          [relationAlphaId]: ids.relationAlpha,
          [relationBetaId]: ids.relationBeta,
        },
      )),
    );
    expect(replay).toMatchObject({
      changed: false,
      request: { requestId: ids.request1 },
      releaseDocumentObject: { objectId: ids.document1 },
    });

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, releaseRequestInput(
        ids.request5,
        ids.snapshot2,
        'release-relations:withdrawn-target',
        source,
        {
          [relationAlphaId]: ids.relationAlpha,
          [relationBetaId]: ids.relationBeta,
        },
      )),
    )).rejects.toMatchObject({ code: 'state_conflict' });

    const stored = await testDatabase.database.query<{ idempotency_key: string }>(`
      select idempotency_key
      from workshop_registry_publication_requests
      order by idempotency_key
    `);
    expect(stored.rows).toEqual([{
      idempotency_key: `release-relations:${ids.publication}`,
    }]);
  });

  it('blocks package withdrawal throughout the active and CAS-uncertain window', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      releaseRequestInput(
        ids.request1,
        ids.document1,
        `release-reservation:${ids.publication}`,
      ),
    ));

    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'blocked',
      requestId: ids.request1,
      requestStatus: 'pending',
      snapshotStatus: null,
    });

    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const fence = { requestId: ids.request1, claimToken: ids.claim1 };
    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'blocked',
      requestStatus: 'running',
      snapshotStatus: null,
    });

    await publishObject(fence, ids.document1);
    const plan = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence,
        indexObjectId: ids.index1,
        snapshotId: ids.snapshot1,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'blocked',
      requestStatus: 'running',
      snapshotStatus: 'building',
    });

    await publishObject(fence, plan.indexObject.objectId);
    await inTransaction(
      (transaction) => persistence.recordSnapshotReady(transaction, {
        fence,
        snapshotId: ids.snapshot1,
        descriptorEnvelope: descriptor(claimed.claim.request.allocatedGeneration),
      }),
    );
    const readyReservation = {
      status: 'blocked',
      requestId: ids.request1,
      requestStatus: 'running',
      snapshotStatus: 'ready',
    } as const;
    await expect(readWithdrawalReservation()).resolves.toMatchObject(readyReservation);

    await expect(inTransaction((transaction) => persistence.recordPreCasFailure(
      transaction,
      {
        requestId: ids.request1,
        claimToken: ids.claim1,
        failureEnvelope: publicationFailure,
      },
    ))).rejects.toMatchObject({ code: 'post_cas_reconciliation_required' });

    // The durable database tuple is deliberately unchanged after an external
    // current-pointer CAS whose response was lost; it must remain fenced.
    await expect(readWithdrawalReservation()).resolves.toMatchObject(readyReservation);
  });

  it('releases only a failed request whose core publication also failed', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      releaseRequestInput(ids.request1, ids.document1, 'release-terminal:no-snapshot'),
    ));
    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: publicationFailure,
    }));

    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'integrity',
      requestStatus: 'failed',
      snapshotStatus: null,
    });
    await setCorePublicationStatus('failed');
    await expect(readWithdrawalReservation()).resolves.toEqual({ status: 'clear' });
  });

  it('fails closed for an illegal failed request and building snapshot tuple', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      releaseRequestInput(ids.request1, ids.document1, 'release-terminal:failed-snapshot'),
    ));
    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const fence = { requestId: ids.request1, claimToken: ids.claim1 };
    await publishObject(fence, ids.document1);
    await inTransaction((transaction) => persistence.planIndexSnapshot(transaction, {
      fence,
      indexObjectId: ids.index1,
      snapshotId: ids.snapshot1,
      indexSha256,
      indexByteLength: 512,
    }));
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: publicationFailure,
    }));
    await setCorePublicationStatus('failed');
    await expect(readWithdrawalReservation()).resolves.toEqual({ status: 'clear' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_snapshots
        set status = 'building', failed_at = null, failure_envelope = null,
          failure_hash = null,
          updated_at = greatest(updated_at + interval '1 microsecond',
            statement_timestamp())
        where snapshot_id = '${ids.snapshot1}'
      `);
    });
    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'integrity',
      requestId: ids.request1,
      requestStatus: 'failed',
      snapshotStatus: 'building',
    });
  });

  it('requires succeeded core and terminal snapshot facts before releasing', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      releaseRequestInput(ids.request1, ids.document1, 'release-terminal:succeeded'),
    ));
    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const fence = { requestId: ids.request1, claimToken: ids.claim1 };
    await publishObject(fence, ids.document1);
    const plan = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence,
        indexObjectId: ids.index1,
        snapshotId: ids.snapshot1,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    await publishObject(fence, plan.indexObject.objectId);
    await inTransaction(
      (transaction) => persistence.recordSnapshotReady(transaction, {
        fence,
        snapshotId: ids.snapshot1,
        descriptorEnvelope: descriptor(claimed.claim.request.allocatedGeneration),
      }),
    );
    await testDatabase.database.exec(`
      update workshop_registry_snapshots
      set status = 'published', published_pointer_etag = 'current-etag-terminal',
        published_at = statement_timestamp(),
        updated_at = greatest(updated_at + interval '1 microsecond',
          statement_timestamp())
      where snapshot_id = '${ids.snapshot1}';
      insert into workshop_registry_heads (trust_domain, snapshot_id, revision)
      values ('preview', '${ids.snapshot1}', 0);
      update workshop_registry_publication_requests
      set status = 'succeeded', claim_token = null, claimed_by = null,
        lease_expires_at = null, completed_at = statement_timestamp(),
        updated_at = greatest(updated_at + interval '1 microsecond',
          statement_timestamp())
      where request_id = '${ids.request1}';
    `);

    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'integrity',
      requestStatus: 'succeeded',
      snapshotStatus: 'published',
    });
    await setCorePublicationStatus('succeeded');
    await expect(readWithdrawalReservation()).resolves.toEqual({ status: 'clear' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_snapshots
        set status = 'ready', published_pointer_etag = null,
          published_at = null,
          updated_at = greatest(updated_at + interval '1 microsecond',
            statement_timestamp())
        where snapshot_id = '${ids.snapshot1}'
      `);
    });
    await expect(readWithdrawalReservation()).resolves.toMatchObject({
      status: 'integrity',
      requestId: ids.request1,
      requestStatus: 'succeeded',
      snapshotStatus: 'ready',
    });
  });

  it('claims strict FIFO, preserves bigint generations, and takes over expiry', async () => {
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:first',
      '2026-07-20T00:00:00.000Z',
    );
    await prepareGlobalRequest(
      ids.request2,
      'card-manifests:second',
      '2026-07-20T00:00:01.000Z',
    );
    // PostgreSQL transaction timestamps can be inverse to writer-lock order:
    // an older transaction may wait longer and insert second. Preserve that
    // historical shape and prove claim order follows the post-lock ordinal.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set created_at = case request_id
              when '${ids.request1}' then '2026-07-20T00:00:02.000Z'::timestamptz
              else '2026-07-20T00:00:01.000Z'::timestamptz
            end,
            updated_at = '2026-07-20T00:00:03.000Z'::timestamptz
        where request_id in ('${ids.request1}', '${ids.request2}')
      `);
    });
    const queue = await testDatabase.database.query<{
      request_id: string;
      queue_ordinal: string;
      timestamp_inverts_next: boolean | null;
    }>(`
      select request_id, queue_ordinal::text,
        created_at > lead(created_at) over (order by queue_ordinal)
          as timestamp_inverts_next
      from workshop_registry_publication_requests
      where request_id in ('${ids.request1}', '${ids.request2}')
      order by queue_ordinal
    `);
    expect(queue.rows.map(({ request_id }) => request_id)).toEqual([
      ids.request1,
      ids.request2,
    ]);
    expect(queue.rows[0]?.timestamp_inverts_next).toBe(true);
    await testDatabase.database.exec(`
      select setval('workshop_registry_generation_seq', 9007199254740991, true)
    `);

    const first = await claim(ids.claim1);
    expect(first).toMatchObject({
      status: 'claimed',
      claim: {
        recovery: 'new',
        request: {
          requestId: ids.request1,
          queueOrdinal: queue.rows[0]!.queue_ordinal,
          allocatedGeneration: '9007199254740992',
          attemptCount: 1,
        },
      },
    });
    const busy = await claim(ids.claim2);
    expect(busy).toMatchObject({ status: 'busy', requestId: ids.request1 });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set lease_expires_at = statement_timestamp() - interval '1 second'
        where request_id = '${ids.request1}'
      `);
    });

    const takeover = await claim(ids.claim2);
    expect(takeover).toMatchObject({
      status: 'claimed',
      claim: {
        recovery: 'taken_over',
        request: {
          requestId: ids.request1,
          allocatedGeneration: '9007199254740992',
          attemptCount: 2,
          claimToken: ids.claim2,
        },
      },
    });
    const renewed = await inTransaction(
      (transaction) => persistence.renewClaim(transaction, {
        requestId: ids.request1,
        claimToken: ids.claim2,
        claimedBy: 'registry-adapter-test',
        leaseSeconds: 60,
      }),
    );
    expect(renewed).toMatchObject({
      requestId: ids.request1,
      claimToken: ids.claim2,
      attemptCount: 2,
    });
    await expect(inTransaction(
      (transaction) => persistence.renewClaim(transaction, {
        requestId: ids.request1,
        claimToken: ids.claim1,
        claimedBy: 'registry-adapter-test',
        leaseSeconds: 60,
      }),
    )).rejects.toMatchObject({ code: 'fence_lost' });
  });

  it('refreshes a resumed or renewed claim to one bounded lease window', async () => {
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:bounded-lease',
      '2026-07-20T00:00:00.000Z',
    );
    await expect(claim(ids.claim1)).resolves.toMatchObject({
      status: 'claimed',
      claim: { recovery: 'new', request: { requestId: ids.request1 } },
    });

    async function readRemainingLeaseSeconds(): Promise<number> {
      const result = await testDatabase.database.query<{ remaining: number }>(`
        select extract(epoch from lease_expires_at - statement_timestamp())::float8
          as remaining
        from workshop_registry_publication_requests
        where request_id = '${ids.request1}'
      `);
      return result.rows[0]!.remaining;
    }

    await expect(claim(ids.claim1)).resolves.toMatchObject({
      status: 'claimed',
      claim: { recovery: 'resumed', request: { requestId: ids.request1 } },
    });
    const resumedLeaseSeconds = await readRemainingLeaseSeconds();
    expect(resumedLeaseSeconds).toBeGreaterThan(55);
    expect(resumedLeaseSeconds).toBeLessThanOrEqual(60);

    await inTransaction((transaction) => persistence.renewClaim(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      claimedBy: 'registry-adapter-test',
      leaseSeconds: 60,
    }));
    const renewedLeaseSeconds = await readRemainingLeaseSeconds();
    expect(renewedLeaseSeconds).toBeGreaterThan(55);
    expect(renewedLeaseSeconds).toBeLessThanOrEqual(60);
  });

  it('lets the release owner resume a lost claim response before metadata advances', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      ...releaseRequestInput(
        ids.request1,
        ids.document1,
        'release-fifo:first',
      ),
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
    }));
    await prepareGlobalRequest(
      ids.request2,
      'card-manifests:after-release',
      '2026-07-20T00:00:01.000Z',
    );

    await expect(claim(ids.claim1)).resolves.toMatchObject({
      status: 'busy',
      requestId: ids.request1,
      kind: 'release_published',
      requestStatus: 'pending',
    });
    await expect(claim(ids.claim1, ids.request1)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request1 } },
    });
    await expect(claim(ids.claim2)).resolves.toMatchObject({
      status: 'busy',
      requestId: ids.request1,
      kind: 'release_published',
      requestStatus: 'running',
    });

    // The first claim response may be lost after commit. Only the same release
    // Workflow attempt can resume it; the metadata consumer never steals it.
    await expect(claim(ids.claim1, ids.request1)).resolves.toMatchObject({
      status: 'claimed',
      claim: {
        recovery: 'resumed',
        request: { requestId: ids.request1, claimToken: ids.claim1 },
      },
    });
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: publicationFailure,
    }));
    await expect(claim(ids.claim2)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request2 } },
    });
  });

  it('locks one manual-retry predecessor and surfaces historical duplicate reconciliation', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      ...releaseRequestInput(
        ids.request1,
        ids.document1,
        'release-manual-retry:initial',
      ),
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
    }));

    await expect(inTransaction((transaction) => (
      persistence.lockNonterminalReleaseRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        releasePublicationId: ids.publication,
      })
    ))).resolves.toMatchObject({
      status: 'found',
      request: { requestId: ids.request1, status: 'pending' },
    });
    // This direct insert models a historical deployment that prepared a new
    // attempt without first reusing the nonterminal request.
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      ...releaseRequestInput(
        ids.request2,
        ids.index2,
        'release-manual-retry:legacy-successor',
      ),
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
    }));
    await expect(inTransaction((transaction) => (
      persistence.lockNonterminalReleaseRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        releasePublicationId: ids.publication,
      })
    ))).resolves.toEqual({
      status: 'reconciliation_required',
      requestIds: [ids.request1, ids.request2],
    });

    await expect(claim(ids.claim2, ids.request2)).resolves.toMatchObject({
      status: 'reconciliation_required',
      requestId: ids.request1,
      requestStatus: 'pending',
    });
    await expect(claim(ids.claim1, ids.request1)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request1, claimToken: ids.claim1 } },
    });
    await expect(claim(ids.claim2, ids.request2)).resolves.toMatchObject({
      status: 'reconciliation_required',
      requestId: ids.request1,
      requestStatus: 'running',
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set lease_expires_at = statement_timestamp() - interval '1 second'
        where request_id = '${ids.request1}'
      `);
    });

    await expect(claim(ids.claim2)).resolves.toMatchObject({
      status: 'busy',
      requestId: ids.request1,
      kind: 'release_published',
    });
    await expect(claim(ids.claim2, ids.request2)).resolves.toEqual({
      status: 'reconciliation_required',
      requestId: ids.request1,
      expectedRequestId: ids.request2,
      kind: 'release_published',
      requestStatus: 'running',
      leaseExpiresAt: expect.any(String),
    });

    // A fresh attempt that reuses R1 can take over; the old token is fenced.
    await expect(claim(ids.claim2, ids.request1)).resolves.toMatchObject({
      status: 'claimed',
      claim: {
        recovery: 'taken_over',
        request: { requestId: ids.request1, claimToken: ids.claim2 },
      },
    });
    await expect(inTransaction((transaction) => persistence.renewClaim(
      transaction,
      {
        requestId: ids.request1,
        claimToken: ids.claim1,
        claimedBy: 'registry-adapter-test',
        leaseSeconds: 60,
      },
    ))).rejects.toMatchObject({ code: 'fence_lost' });
  });

  it('blocks release workflow behind earlier metadata but skips its terminal failure', async () => {
    await seedReleasePublication();
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:before-release',
      '2026-07-20T00:00:00.000Z',
    );
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      ...releaseRequestInput(
        ids.request2,
        ids.document1,
        'release-fifo:second',
        releasePublishedSource({
          publishedAt: '2026-07-20T00:00:01.000Z',
        }),
      ),
      sourceChangedAt: '2026-07-20T00:00:01.000Z',
    }));

    await expect(claim(ids.claim1, ids.request2)).resolves.toMatchObject({
      status: 'busy',
      requestId: ids.request1,
      kind: 'card_manifests_changed',
    });
    const metadata = await claim(ids.claim1);
    if (metadata.status !== 'claimed') throw new TypeError('Expected metadata claim');
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: publicationFailure,
    }));

    await expect(claim(ids.claim2, ids.request2)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request2 } },
    });
  });

  it('advances a new retry incarnation and later mutations past terminal failures', async () => {
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:attempt-1',
      '2026-07-20T00:00:00.000Z',
    );
    await prepareGlobalRequest(
      ids.request2,
      'card-manifests:attempt-2',
      '2026-07-20T00:00:01.000Z',
    );
    await prepareGlobalRequest(
      ids.request3,
      'card-manifests:later-mutation',
      '2026-07-20T00:00:02.000Z',
    );

    const first = await claim(ids.claim1);
    if (first.status !== 'claimed') throw new TypeError('Expected first metadata claim');
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: publicationFailure,
    }));

    await expect(claim(ids.claim2)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request2 } },
    });
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: ids.request2,
      claimToken: ids.claim2,
      failureEnvelope: publicationFailure,
    }));
    await expect(claim(ids.claim3)).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: ids.request3 } },
    });
  });

  it('persists object transitions and exposes exact bootstrap reconciliation facts', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      requestId: ids.request1,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: `release:${ids.publication}`,
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
      sourceEnvelope: releaseSource,
      releaseDocumentObjectId: ids.document1,
    }));
    const claimed = await claim(ids.claim1, ids.request1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const fence = { requestId: ids.request1, claimToken: ids.claim1 };

    await expect(inTransaction(
      (transaction) => persistence.readReleaseDocumentObject(transaction, fence),
    )).resolves.toMatchObject({
      objectId: ids.document1,
      status: 'planned',
      canonicalSha256: releaseDocumentSha256,
    });
    await expect(inTransaction(
      (transaction) => persistence.readReleaseDocumentObject(transaction, {
        ...fence,
        claimToken: ids.claim2,
      }),
    )).rejects.toMatchObject({ code: 'fence_lost' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_sha256 = '${'d'.repeat(64)}'
        where object_id = '${ids.document1}'
      `);
      await expect(inTransaction(
        (transaction) => persistence.readReleaseDocumentObject(transaction, fence),
      )).rejects.toMatchObject({ code: 'object_conflict' });
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_sha256 = '${releaseDocumentSha256}'
        where object_id = '${ids.document1}'
      `);
    });

    await publishObject(fence, ids.document1);
    const plan = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence,
        indexObjectId: ids.index1,
        snapshotId: ids.snapshot1,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    expect(plan).toMatchObject({
      changed: true,
      head: null,
      snapshot: {
        snapshotId: ids.snapshot1,
        previousSnapshotId: null,
        expectedCurrentEtag: null,
        expectedHeadRevision: null,
      },
    });
    await publishObject(fence, plan.indexObject.objectId);

    const ready = await inTransaction(
      (transaction) => persistence.recordSnapshotReady(transaction, {
        fence,
        snapshotId: ids.snapshot1,
        descriptorEnvelope: descriptor(claimed.claim.request.allocatedGeneration),
      }),
    );
    expect(ready.status).toBe('ready');
    await expect(inTransaction(
      (transaction) => persistence.recordSnapshotReady(transaction, {
        fence,
        snapshotId: ids.snapshot1,
        descriptorEnvelope: descriptor(claimed.claim.request.allocatedGeneration),
      }),
    )).resolves.toMatchObject({ status: 'ready', snapshotId: ids.snapshot1 });
    const reconciliation = await inTransaction(
      (transaction) => persistence.readPostCasReconciliationState(
        transaction,
        fence,
      ),
    );
    expect(reconciliation).toMatchObject({
      state: 'ready_for_finalize',
      head: null,
      snapshot: { snapshotId: ids.snapshot1, status: 'ready' },
      indexObject: { status: 'verified' },
      releaseDocumentObject: { objectId: ids.document1, status: 'verified' },
    });

    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_sha256 = '${'d'.repeat(64)}',
            representation_sha256 = '${'d'.repeat(64)}'
        where object_id = '${ids.document1}'
      `);
      await expect(inTransaction(
        (transaction) => persistence.readPostCasReconciliationState(
          transaction,
          fence,
        ),
      )).rejects.toMatchObject({ code: 'object_conflict' });
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_sha256 = '${releaseDocumentSha256}',
            representation_sha256 = '${releaseDocumentSha256}'
        where object_id = '${ids.document1}'
      `);

      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_byte_length = 513,
            representation_byte_length = 513
        where object_id = '${ids.index1}'
      `);
      await expect(inTransaction(
        (transaction) => persistence.readPostCasReconciliationState(
          transaction,
          fence,
        ),
      )).rejects.toMatchObject({ code: 'object_conflict' });
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_byte_length = 512,
            representation_byte_length = 512
        where object_id = '${ids.index1}'
      `);
    } finally {
      await testDatabase.database.exec(`
        update workshop_registry_objects
        set canonical_sha256 = '${releaseDocumentSha256}',
            representation_sha256 = '${releaseDocumentSha256}'
        where object_id = '${ids.document1}';
        update workshop_registry_objects
        set canonical_byte_length = 512,
            representation_byte_length = 512
        where object_id = '${ids.index1}';
      `);
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const replay = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence,
        indexObjectId: ids.index2,
        snapshotId: ids.snapshot2,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    expect(replay.changed).toBe(false);
    expect(replay.indexObject.objectId).toBe(ids.index1);
    expect(replay.snapshot.snapshotId).toBe(ids.snapshot1);
  });

  it('pins the next plan to the exact current head and reuses immutable Index bytes', async () => {
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:bootstrap',
      '2026-07-20T00:00:00.000Z',
    );
    const firstClaim = await claim(ids.claim1);
    if (firstClaim.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const firstFence = { requestId: ids.request1, claimToken: ids.claim1 };
    const firstPlan = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence: firstFence,
        indexObjectId: ids.index1,
        snapshotId: ids.snapshot1,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    await publishObject(firstFence, firstPlan.indexObject.objectId);
    const ready = await inTransaction(
      (transaction) => persistence.recordSnapshotReady(transaction, {
        fence: firstFence,
        snapshotId: ids.snapshot1,
        descriptorEnvelope: descriptor(firstClaim.claim.request.allocatedGeneration),
      }),
    );

    await testDatabase.database.exec(`
      update workshop_registry_snapshots
      set status = 'published', published_pointer_etag = 'current-etag-1',
          published_at = statement_timestamp(),
          updated_at = greatest(updated_at + interval '1 microsecond',
            statement_timestamp())
      where snapshot_id = '${ids.snapshot1}';
      insert into workshop_registry_heads (trust_domain, snapshot_id, revision)
      values ('preview', '${ids.snapshot1}', 0);
      update workshop_registry_publication_requests
      set status = 'succeeded', claim_token = null, claimed_by = null,
          lease_expires_at = null, completed_at = statement_timestamp(),
          updated_at = greatest(updated_at + interval '1 microsecond',
            statement_timestamp())
      where request_id = '${ids.request1}';
    `);

    const finalized = await inTransaction(
      (transaction) => persistence.readPostCasReconciliationState(
        transaction,
        firstFence,
      ),
    );
    expect(finalized).toMatchObject({
      state: 'already_finalized',
      head: { snapshotId: ids.snapshot1, revision: 0 },
    });
    expect(finalized.snapshot.descriptorHash).toBe(ready.descriptorHash);

    const renewalSource = registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: { sha256: indexSha256, byteLength: 512 },
    });
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      requestId: ids.request2,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: 'renewal:head-1',
      sourceChangedAt: '2026-07-21T00:00:00.000Z',
      sourceEnvelope: renewalSource,
    }));
    const secondClaim = await claim(ids.claim2);
    if (secondClaim.status !== 'claimed') throw new TypeError('Expected renewal claim');
    const secondFence = { requestId: ids.request2, claimToken: ids.claim2 };
    const secondPlan = await inTransaction(
      (transaction) => persistence.planIndexSnapshot(transaction, {
        fence: secondFence,
        indexObjectId: ids.index2,
        snapshotId: ids.snapshot2,
        indexSha256,
        indexByteLength: 512,
      }),
    );
    expect(secondPlan).toMatchObject({
      indexObject: { objectId: ids.index1, status: 'verified' },
      snapshot: {
        previousSnapshotId: ids.snapshot1,
        expectedCurrentEtag: 'current-etag-1',
        expectedHeadRevision: 0,
      },
      head: { snapshotId: ids.snapshot1, revision: 0 },
    });
  });

  it('fails pre-CAS idempotently and rejects corrupted persisted JSON', async () => {
    await prepareGlobalRequest(
      ids.request1,
      'card-manifests:failure',
      '2026-07-20T00:00:00.000Z',
    );
    const claimed = await claim(ids.claim1);
    if (claimed.status !== 'claimed') throw new TypeError('Expected Registry claim');
    const failure = registryPublicationFailureCodec.encode({
      code: 'INDEX_WRITE_FAILED',
      phase: 'publish_objects',
      retryable: true,
    });
    const input = {
      requestId: ids.request1,
      claimToken: ids.claim1,
      failureEnvelope: failure,
    };
    await expect(inTransaction(
      (transaction) => persistence.recordPreCasFailure(transaction, input),
    )).resolves.toEqual({ changed: true });
    await expect(inTransaction(
      (transaction) => persistence.recordPreCasFailure(transaction, input),
    )).resolves.toEqual({ changed: false });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      const corruptedSource =
        '{"data":{"kind":"card_manifests_changed"},"schemaVersion":1}';
      const corruptedHash = createHash('sha256').update(corruptedSource).digest('hex');
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set source_envelope = '${corruptedSource}', source_hash = '${corruptedHash}'
        where request_id = '${ids.request1}'
      `);
    });
    await expect(inTransaction(
      (transaction) => persistence.readRequest(transaction, ids.request1),
    )).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('rejects persisted request timestamp drift from its frozen source', async () => {
    await seedReleasePublication();
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      requestId: ids.request1,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: `release:${ids.publication}`,
      sourceChangedAt: '2026-07-20T00:00:00.000Z',
      sourceEnvelope: releaseSource,
      releaseDocumentObjectId: ids.document1,
    }));

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set source_changed_at = '2026-07-20T00:00:01.000Z'
        where request_id = '${ids.request1}'
      `);
    });

    await expect(inTransaction(
      (transaction) => persistence.readRequest(transaction, ids.request1),
    )).rejects.toMatchObject({ code: 'data_integrity' });
  });
});
