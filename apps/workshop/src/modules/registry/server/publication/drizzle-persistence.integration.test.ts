import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { registrySnapshotPublicationSourceCodec } from '@/modules/registry/domain';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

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
  document1: '019b1022-8a8e-7a86-96e8-3d458ac38120',
  index1: '019b1022-8a8e-7a86-96e8-3d458ac38121',
  index2: '019b1022-8a8e-7a86-96e8-3d458ac38122',
  snapshot1: '019b1022-8a8e-7a86-96e8-3d458ac38123',
  snapshot2: '019b1022-8a8e-7a86-96e8-3d458ac38124',
  claim1: '019b1022-8a8e-7a86-96e8-3d458ac38130',
  claim2: '019b1022-8a8e-7a86-96e8-3d458ac38131',
  claim3: '019b1022-8a8e-7a86-96e8-3d458ac38132',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.registry_adapter`;
const version = '1.0.0';
const indexSha256 = 'a'.repeat(64);
const releaseDocumentSha256 = 'b'.repeat(64);
const artifactSha256 = 'c'.repeat(64);

const releaseSource = registrySnapshotPublicationSourceCodec.encode({
  kind: 'release_published',
  releasePublicationId: ids.publication,
  plannedReleaseId: ids.plannedRelease,
  package: {
    packageRecordId: ids.packageRecord,
    packageId,
    type: 'mod',
    publisher: {
      publisherId,
      currentDisplayName: 'Registry Adapter',
      currentAvatarUrl: null,
    },
  },
  release: {
    version,
    availability: 'available',
    displayName: 'Registry Adapter',
    summary: 'An exact Registry publication persistence fixture.',
    publishedAt: '2026-07-20T00:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname:
        `packages/${ids.packageRecord}/releases/${version}/release-document.json`,
      sha256: releaseDocumentSha256,
      byteLength: 256,
      mediaType: 'application/json',
    },
    artifact: {
      pathname: `packages/${ids.packageRecord}/releases/${version}/artifact.dymod`,
      sha256: artifactSha256,
      byteLength: 1_024,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
  },
});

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
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${ids.profile}', 'dsk_v1_${'d'.repeat(64)}', '${publisherId}',
        'registry-adapter', 'Registry Adapter'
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
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, planned_release_id,
        execution_schema_version, input_envelope, input_hash
      ) values (
        '${ids.publication}', '${ids.approvalDecision}', '${ids.submission}',
        '${ids.packageRecord}', '${ids.workItem}', '${ids.authoringSnapshot}',
        '${'1'.repeat(64)}', '${ids.validationRun}', 'workshop-v1',
        '${'2'.repeat(64)}', '${'3'.repeat(64)}', '${'4'.repeat(64)}',
        '${packageId}', '${version}', '${ids.plannedRelease}', 2,
        '{"schemaVersion":2,"data":{"configuration":"configured","plannedReleaseId":"${ids.plannedRelease}","sourceLineage":{"releasePublicationId":"${ids.publication}","approvalDecisionId":"${ids.approvalDecision}","submissionId":"${ids.submission}","packageRecordId":"${ids.packageRecord}","workItemId":"${ids.workItem}","snapshotId":"${ids.authoringSnapshot}","snapshotHash":"${'1'.repeat(64)}","validationRunId":"${ids.validationRun}","rulesetVersion":"workshop-v1","rulesetManifestHash":"${'2'.repeat(64)}","reportHash":"${'3'.repeat(64)}","contentHash":"${'4'.repeat(64)}","packageId":"${packageId}","version":"${version}","baseReleaseId":null},"environment":"preview","trustDomain":"preview","keyId":"preview-key","buildProfile":{"contentCompiler":{},"archive":{}},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"https://preview.example","approvalCatalog":{"schemaVersion":1,"data":{"packages":[]}},"approvalCatalogHash":"${'5'.repeat(64)}","frozenAt":"2026-07-20T00:00:00.000Z"}}',
        '${'6'.repeat(64)}'
      );
    `);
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

async function claim(claimToken: string) {
  return inTransaction((transaction) => persistence.claimNextRequest(transaction, {
    environment: 'preview',
    trustDomain: 'preview',
    claimedBy: 'registry-adapter-test',
    claimToken,
    leaseSeconds: 60,
  }));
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

    await expect(inTransaction(
      (transaction) => persistence.prepareRequest(transaction, {
        ...input,
        requestId: ids.request3,
        sourceChangedAt: '2026-07-20T00:00:01.000Z',
      }),
    )).rejects.toMatchObject({
      code: 'state_conflict',
    } satisfies Partial<RegistryPublicationPersistenceError>);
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
          allocatedGeneration: '9007199254740992',
          attemptCount: 1,
        },
      },
    });
    const busy = await claim(ids.claim2);
    expect(busy).toMatchObject({ status: 'busy', requestId: ids.request1 });

    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set lease_expires_at = statement_timestamp() - interval '1 second'
        where request_id = '${ids.request1}'
      `);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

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
    const claimed = await claim(ids.claim1);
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

    await testDatabase.database.exec('set session_replication_role = replica');
    try {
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
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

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
      set status = 'current', current_etag = 'current-etag-1',
          pointer_switched_at = statement_timestamp(),
          published_at = statement_timestamp(),
          updated_at = greatest(updated_at + interval '1 microsecond',
            statement_timestamp())
      where snapshot_id = '${ids.snapshot1}';
      insert into workshop_registry_heads (
        trust_domain, environment, snapshot_id, generation, index_pathname,
        index_sha256, descriptor_hash, current_etag
      ) select trust_domain, environment, snapshot_id, generation, index_pathname,
        index_sha256, descriptor_hash, current_etag
      from workshop_registry_snapshots where snapshot_id = '${ids.snapshot1}';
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

    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      const corruptedSource = '{"data":{"kind":"unknown"},"schemaVersion":1}';
      const corruptedHash = createHash('sha256').update(corruptedSource).digest('hex');
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set source_envelope = '${corruptedSource}', source_hash = '${corruptedHash}'
        where request_id = '${ids.request1}'
      `);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }
    await expect(inTransaction(
      (transaction) => persistence.readRequest(transaction, ids.request1),
    )).rejects.toMatchObject({ code: 'data_integrity' });
  });
});
