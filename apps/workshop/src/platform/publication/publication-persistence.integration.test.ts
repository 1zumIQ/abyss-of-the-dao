import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { publicationAttemptLeaseExpiredFailureV1 } from '@daoyuan/publication/domain';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server';
import { createDrizzleWorkshopReviewAssetPersistence } from '@daoyuan/review/server/drizzle-asset-persistence';
import { createDrizzleWorkshopReviewReadPersistence } from '@daoyuan/review/server/drizzle-read-persistence';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import {
  asServerOwnedPathname,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution';
import {
  decodeReleaseDocumentWire,
  identifyReleaseDocument,
  releaseDocumentCounts,
} from '@daoyuan/domain/registry/release-document';
import { verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@daoyuan/domain/registry/snapshot';
import {
  DymodArchiveVerificationContextSchemaVersion,
  readDymodArchive,
} from '@daoyuan/rules/dymod-archive';
import {
  composeRegistryBootstrapBaseV1,
  composeRegistryIndexPublicationV1,
  createWorkshopRegistryPublicationService,
  projectReleaseDocumentWireV1,
  registryPublicationFailureCodec,
} from '@daoyuan/registry/server/publication';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS } from '@daoyuan/database/workshop/schema';
import {
  completeCleanupItemRowsRead,
  inRowCountedTransaction,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { deleteWorkshopUnpublishedPackage } from '@daoyuan/editor/authoring/server/package-mutations';
import {
  createWorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchService,
  type WorkshopWorkflowDispatchWork,
} from '@daoyuan/workflow-dispatch/server';
import { createDrizzleWorkshopWorkflowDispatchPersistence } from '@/platform/workflow-dispatch/persistence';
import {
  createDrizzleWorkshopPublicationCleanupPersistence,
  createDrizzleWorkshopPublicationPersistence,
  projectPackageRelease,
  PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server';
import {
  projectWorkshopPublicationError,
  unwrapPublicationPersistenceResult,
} from '@daoyuan/publication/server/publication-error';
import {
  registerWorkshopPublicationManualRetry,
  retryWorkshopPublication,
} from '@daoyuan/publication/server/manual-retry';
import {
  claimExpiredPublicationWorkflow,
  createWorkshopPublicationRecoveryService,
  readExpiredPublicationWorkflowHead,
} from '@daoyuan/publication/server/expired-workflow-recovery';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import {
  testDatabase,
  seedPublicationAsset,
  createStepService,
  createObservableStepService,
  entryId,
  regexEntryId,
  scriptEntryIds,
  ids,
  initialPublicationAddress,
  expirePublicationLeases,
  publishPreparedAssets,
  readPublicationStatus,
  inTransaction,
  captureZeroImageSealRecord,
  seedMaximumInventoryAssetIdentities,
  withMaximumAssetInventory,
  packageId,
  seedRelationTargetRelease,
  publicationFixtureUuid,
  publicOrigin,
  canonicalHash,
  readPublicationOperations,
  buildPlanEnvelope,
  draft,
  relationTargetPackageRecordId,
  seedPackageRelationPublication,
  relationTargetPackageId,
  actor,
  publisherId,
  openPublicationDatabase,
  closePublicationDatabase,
  fixtureEntryContentBytes,
} from '@daoyuan/publication/testing/persistence-fixture';

const dispatchRuntime = vi.hoisted(() => ({
  current: undefined as WorkshopWorkflowDispatchService | undefined,
}));

async function prepareCurrentEligibilityFixture() {
  await seedPackageRelationPublication();
  const services = createStepService();
  const persistence = createDrizzleWorkshopPublicationPersistence();
  const fence = { ...initialPublicationAddress('publication-integration-current-eligibility'), generation: 1 };
  await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
  await services.buildAndPublishArtifact(fence);
  await publishPreparedAssets(services, fence);
  return Object.freeze({ persistence, fence });
}

async function readCurrentEligibility(
  fixture: Awaited<ReturnType<typeof prepareCurrentEligibilityFixture>>,
) {
  return inTransaction(async (transaction) => {
    const read = await fixture.persistence.readFinalization(
      transaction,
      fixture.fence,
    );
    if (!read.ok) return read;
    return fixture.persistence.lockCurrentEligibility(
      transaction,
      fixture.fence,
      read.value,
    );
  });
}

const registryFixture = {
  request: publicationFixtureUuid(0x300),
  releaseDocumentObject: publicationFixtureUuid(0x301),
  indexObject: publicationFixtureUuid(0x302),
  snapshot: publicationFixtureUuid(0x303),
  claim: publicationFixtureUuid(0x304),
  indexSha256: 'e'.repeat(64),
} as const;

function registryReleaseSource() {
  const publisher = {
    publisherId,
    currentDisplayName: 'Publisher',
    currentAvatarUrl: null,
  } as const;
  const release = {
    version: draft.version,
    availability: 'available',
    displayName: 'Snow',
    summary: 'A publication integration fixture.',
    tags: draft.tags,
    publishedAt: '2026-07-19T01:00:00.000Z',
    contentVersion: 1,
    counts: {
      openingPresets: 0,
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      scriptEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { [relationTargetPackageId]: '^1.0.0' },
    conflicts: {},
    thumbnail: null,
    releaseDocument: {
      pathname:
        `packages/${ids.packageRecord}/releases/${draft.version}/release-document.json`,
      sha256: 'c'.repeat(64),
      byteLength: 256,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: 'd'.repeat(64),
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
        publicProjectionChangedAt: '2026-07-19T00:00:00.000Z',
      },
    },
  });
}

async function seedSucceededRegistryAuditEvidence(): Promise<void> {
  const source = registryReleaseSource();
  if (source.data.kind !== 'release_published') {
    throw new TypeError('Expected Registry release publication source');
  }
  const releaseDocument = source.data.release.releaseDocument;
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope,
        source_hash, status, allocated_generation, attempt_count,
        completed_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'release_published', $2,
        $3, $4, $5, 0, '2026-07-19T01:00:00.000Z', $6::jsonb,
        $7, 'succeeded', 1, 1, '2026-07-19T02:00:00.000Z',
        '2026-07-19T01:00:00.000Z', '2026-07-19T02:00:00.000Z'
      )
    `, [
      registryFixture.request,
      `release:${ids.publication}:completed`,
      ids.packageRecord,
      ids.publication,
      ids.plannedRelease,
      JSON.stringify(source),
      canonicalHash(source),
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length, media_type, status, url, etag,
        written_at, verified_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'workshop-preview-blob-public',
        'release_document', $2, $3, $4, $5, $6, $5, $6,
        'application/json', 'verified', $7, $8,
        '2026-07-19T01:30:00.000Z', '2026-07-19T01:31:00.000Z',
        '2026-07-19T01:00:00.000Z', '2026-07-19T01:31:00.000Z'
      )
    `, [
      registryFixture.releaseDocumentObject,
      ids.publication,
      ids.plannedRelease,
      releaseDocument.pathname,
      releaseDocument.sha256,
      releaseDocument.byteLength,
      `${publicOrigin}/${releaseDocument.pathname}`,
      'release-document-etag',
    ]);
  });
}

function registryDescriptor(generation: string) {
  return {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation,
    createdAt: '2026-07-19T02:00:00.000Z',
    expiresAt: '2026-07-26T02:00:00.000Z',
    contentBaseUrl: 'https://preview.example/',
    indexPath:
      `workshop-static/registry/v1/indexes/${registryFixture.indexSha256}.json`,
    indexSha256: registryFixture.indexSha256,
    indexByteLength: 512,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  } as const;
}

async function prepareRegistrySnapshotFixture(options: Readonly<{
  claimToken?: string;
  claimedBy?: string;
}> = {}) {
  const persistence = createDrizzleRegistryPublicationPersistence();
  await inTransaction((transaction) => persistence.prepareRequest(transaction, {
    requestId: registryFixture.request,
    environment: 'preview',
    trustDomain: 'preview',
    idempotencyKey: `release:${ids.publication}`,
    sourceChangedAt: '2026-07-19T01:00:00.000Z',
    sourceEnvelope: registryReleaseSource(),
    packageRecordId: ids.packageRecord,
    relatedPackageRecords: {
      [relationTargetPackageId]: relationTargetPackageRecordId,
    },
    releaseDocumentObjectId: registryFixture.releaseDocumentObject,
  }));
  const claimed = await inTransaction((transaction) => persistence.claimNextRequest(
    transaction,
    {
      environment: 'preview',
      trustDomain: 'preview',
      claimedBy: options.claimedBy ?? 'publication-integration',
      claimToken: options.claimToken ?? registryFixture.claim,
      leaseSeconds: 60,
      claimScope: 'release',
      expectedRequestId: registryFixture.request,
    },
  ));
  if (claimed.status !== 'claimed') {
    throw new TypeError('Registry publication fixture could not claim its request');
  }
  const fence = {
    requestId: registryFixture.request,
    claimToken: options.claimToken ?? registryFixture.claim,
  } as const;
  const publishObject = async (objectId: string) => inTransaction(async (transaction) => {
    await persistence.recordObjectWritten(transaction, {
      fence,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    await persistence.recordObjectVerified(transaction, { fence, objectId });
  });
  await publishObject(registryFixture.releaseDocumentObject);
  const plan = await inTransaction((transaction) => persistence.planIndexSnapshot(
    transaction,
    {
      fence,
      indexObjectId: registryFixture.indexObject,
      snapshotId: registryFixture.snapshot,
      indexSha256: registryFixture.indexSha256,
      indexByteLength: 512,
    },
  ));
  await publishObject(plan.indexObject.objectId);
  return Object.freeze({
    persistence,
    fence,
    descriptor: registryDescriptor(claimed.claim.request.allocatedGeneration),
  });
}

async function expireRegistryAndPublicationLeases(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
    update workshop_registry_publication_requests
    set lease_expires_at = statement_timestamp() - interval '1 minute'
    where request_id = $1
  `, [registryFixture.request]));
  await expirePublicationLeases();
}

vi.mock('@/platform/workflow-dispatch/runtime', () => ({
  getWorkshopWorkflowDispatchService: () => {
    if (!dispatchRuntime.current) throw new Error('Workflow dispatch is not configured');
    return dispatchRuntime.current;
  },
}));

beforeEach(openPublicationDatabase);
afterEach(async () => {
  dispatchRuntime.current = undefined;
  await closePublicationDatabase();
});

describe('Workshop publication composition', () => {
  it('publishes worldbook, Regex and script entries to a verified artifact, ReleaseDocument, Index and release rows', async () => {
    const { services, blobPlatform, signatureVerifier, signingKeyId } = createObservableStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const workflowRunId = 'publication-integration-run-scripts';
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);
    const finalization = await inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
      await persistence.readFinalization(transaction, fence),
    ));

    // The exact stored .dymod bytes pass the hostile reader and signature check.
    const stored = await blobPlatform.privateStore.get(asServerOwnedPathname(finalization.artifact.pathname));
    if (!stored) throw new Error('Expected the published artifact bytes');
    const artifactBytes = new Uint8Array(await new Response(stored.stream).arrayBuffer());
    const plan = finalization.build.data.buildPlan.data;
    const archive = await readDymodArchive(artifactBytes, {
      signatureVerifier,
      expectedSigningKeyId: signingKeyId,
      expectedArtifactSha256: finalization.artifact.object.sha256,
      verificationContext: {
        schemaVersion: DymodArchiveVerificationContextSchemaVersion,
        expectedPackage: finalization.submissionContent.data.package,
        packageRecordId: ids.packageRecord,
        publicBlobOrigin: plan.publicOrigin,
        trustedCatalog: trustedCatalogSnapshotCodec.decode(plan.approvalCatalog).data,
      },
    });
    expect(archive.manifest.schemaVersion).toBe(3);
    expect(archive.manifest.payload.ordering).toMatchObject({
      worldbookOrder: [entryId],
      regexOrder: [regexEntryId],
      scriptOrder: [scriptEntryIds[1], scriptEntryIds[0]],
    });
    const scriptFiles = archive.files.filter(({ path }) => path.startsWith('scripts/'));
    expect(scriptFiles.map(({ path }) => path).sort()).toEqual(
      scriptEntryIds.map((id) => `scripts/${id}.json`).sort(),
    );
    const roundCounterFile = scriptFiles.find(({ path }) => path === `scripts/${scriptEntryIds[0]}.json`);
    expect(JSON.parse(new TextDecoder().decode(roundCounterFile?.bytes))).toEqual(
      draft.entries[scriptEntryIds[0]]?.content,
    );

    // Finalization materializes one release row per runtime entry, scripts included.
    await inTransaction(async (transaction) => {
      const lock = unwrapPublicationPersistenceResult(
        await persistence.lockFinalization(transaction, fence, finalization),
      );
      unwrapPublicationPersistenceResult(await persistence.finalizeReleasePostCas(
        transaction,
        { fence, release: projectPackageRelease(finalization, lock.publishedAt) },
        async () => null,
      ));
    });
    const rows = await testDatabase.database.query<{
      entry_id: string;
      kind: string;
      order_group: string;
      ordinal: number;
      archive_path: string;
      default_enabled: boolean;
    }>(`
      select entry_id, kind, order_group, ordinal, archive_path, default_enabled
      from workshop_package_release_entries
      where release_id = $1
      order by order_group, ordinal
    `, [ids.plannedRelease]);
    // Enum order: worldbook, regex, then script groups.
    expect(rows.rows).toEqual([
      {
        entry_id: ids.entry, kind: 'worldbook', order_group: 'worldbook', ordinal: 0,
        archive_path: `worldbooks/${entryId}.json`, default_enabled: true,
      },
      {
        entry_id: ids.regexEntry, kind: 'regex', order_group: 'regex', ordinal: 0,
        archive_path: `regex/${regexEntryId}.json`, default_enabled: true,
      },
      {
        entry_id: ids.secondScriptEntry, kind: 'script', order_group: 'script', ordinal: 0,
        archive_path: `scripts/${scriptEntryIds[1]}.json`, default_enabled: false,
      },
      {
        entry_id: ids.scriptEntry, kind: 'script', order_group: 'script', ordinal: 1,
        archive_path: `scripts/${scriptEntryIds[0]}.json`, default_enabled: true,
      },
    ]);

    // The real ReleaseDocument projector and Index composer carry the scripts.
    const document = projectReleaseDocumentWireV1(finalization, workshopRegistryPublicationBusinessPort,
      readVerifiedPublicationArtifact(artifactBytes, finalization.build.data, signatureVerifier));
    expect(document.schemaVersion).toBe(3);
    const documentIdentity = await identifyReleaseDocument(document);
    const counts = releaseDocumentCounts(decodeReleaseDocumentWire(document));
    expect(counts).toMatchObject({ worldbookEntries: 1, characterEntries: 0, regexEntries: 1, scriptEntries: 2 });
    const publisher = { publisherId, currentDisplayName: 'Publisher', currentAvatarUrl: null } as const;
    const release = {
      version: document.package.version,
      availability: 'available',
      displayName: document.package.displayName,
      summary: document.summary,
      tags: document.tags,
      publishedAt: '2026-07-19T01:00:00.000Z',
      contentVersion: 2,
      counts,
      dependencies: document.dependencies,
      conflicts: document.conflicts,
      thumbnail: null,
      releaseDocument: {
        pathname: `packages/${ids.packageRecord}/releases/${document.package.version}/release-document.json`,
        sha256: documentIdentity.sha256,
        byteLength: documentIdentity.byteLength,
        mediaType: 'application/json',
      },
      artifact: document.artifact,
    } as const;
    const composed = await composeRegistryIndexPublicationV1({
      base: await composeRegistryBootstrapBaseV1({
        cardManifests: [await loadPublishedCardManifest('5.2.0')],
        packages: [],
      }),
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
        kind: 'release_published',
        releasePublicationId: ids.publication,
        plannedReleaseId: ids.plannedRelease,
        package: { packageRecordId: ids.packageRecord, packageId, type: 'mod', publisher },
        release,
        targetPackage: { packageId, type: 'mod', availability: 'available', publisher, releases: [release] },
        publisherAuthority: {
          type: 'mod',
          publisher: {
            publisherId,
            publicProjectionRevision: 0,
            publicProjectionChangedAt: '2026-07-19T00:00:00.000Z',
          },
        },
      }),
      expectedReleaseExecutionIdentity: {
        releasePublicationId: ids.publication,
        plannedReleaseId: ids.plannedRelease,
        packageRecordId: ids.packageRecord,
        version: document.package.version,
      },
    });
    if (composed.kind === 'snapshot_renewal') throw new Error('Expected a release Index');
    const indexWire = JSON.parse(new TextDecoder().decode(composed.verifiedIndex.identity.bytes)) as {
      schemaVersion: number;
    };
    expect(indexWire.schemaVersion).toBe(5);
    const indexPackage = composed.verifiedIndex.current.packages.find((candidate) => (
      candidate.packageId === packageId
    ));
    assert(indexPackage?.availability === 'available');
    const verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      indexPackage,
      document.package.version,
      documentIdentity.bytes,
    );
    expect(verified.wire.ordering.scriptOrder).toEqual([scriptEntryIds[1], scriptEntryIds[0]]);
    expect(verified.wire.entries[scriptEntryIds[0]]).toMatchObject({
      type: 'script',
      defaultEnabled: true,
      content: { name: 'Round counter' },
    });
  });

  it('cleans a failed 100-image first publication through its package-deletion handoff', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-cleanup-handoff'),
    );
    await seedMaximumInventoryAssetIdentities();
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence().sealBuild(transaction, record)
    ))).resolves.toMatchObject({ ok: true });
    await createStepService().recordExecutionFailure({
      address: record.fence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure before any object was written',
      },
    });

    let generatedIdSeed = 0x7000;
    const nextId = () => publicationFixtureUuid(generatedIdSeed++);
    const deleted = await inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId: ids.packageRecord } },
      { generateId: nextId, generateCleanupRecordId: nextId },
    ));
    const [cleanupBatchId] = deleted.response.cleanupBatchIds ?? [];
    if (!cleanupBatchId) throw new Error('Expected a publication cleanup handoff');
    await expect(testDatabase.database.query(`
      select count(*)::int items,
        count(*) filter (where kind = 'asset')::int assets,
        count(*) filter (where kind = 'artifact')::int artifacts
      from workshop_blob_cleanup_items where cleanup_batch_id = $1
    `, [cleanupBatchId])).resolves.toMatchObject({
      rows: [{ items: 101, assets: 100, artifacts: 1 }],
    });

    const cleanup = createDrizzleWorkshopPublicationCleanupPersistence();
    const readCounters = async () => (await testDatabase.database.query<{
      status: string;
      deleted_item_count: number;
      deleted_items: number;
    }>(`
      select batch.status, batch.deleted_item_count,
        (select count(*)::int from workshop_blob_cleanup_items item
          where item.cleanup_batch_id = batch.cleanup_batch_id
            and item.status = 'deleted') deleted_items
      from workshop_blob_cleanup_batches batch
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId])).rows[0];
    let clock = Date.now() + 60_000;
    const tick = () => new Date(clock += 1_000).toISOString();
    const readPerClaim: number[] = [];
    let deletedCount = 0;
    for (;;) {
      const claimedAt = tick();
      const statements: ReturnedRowsEntry[] = [];
      const claim = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
        cleanup.claimBatch(transaction, {
          cleanupBatchId,
          environment: 'preview',
          maxItemsPerBatch: 4,
          maxWorkflowRunsPerBatch: 4,
          claimedAt,
          staleBefore: new Date(Date.parse(claimedAt) - 5 * 60_000).toISOString(),
        })
      ));
      if (claim.kind === 'waiting') {
        await expect(inTransaction((transaction) => cleanup.recordWorkflowRunsTerminal(transaction, {
          cleanupBatchId,
          claimUpdatedAt: claim.claimUpdatedAt,
          workflowRunIds: claim.workflowRuns.map(({ workflowRunId }) => workflowRunId),
          terminalAt: tick(),
        }))).resolves.toBe(true);
        continue;
      }
      if (claim.kind !== 'cleanup') throw new Error(`Unexpected cleanup claim ${claim.kind}`);
      readPerClaim.push(completeCleanupItemRowsRead(statements));
      expect(claim.items.map(({ ordinal }) => ordinal)).toEqual(
        Array.from({ length: Math.min(4, 101 - deletedCount) }, (_, index) => deletedCount + index),
      );
      for (const item of claim.items) {
        expect(item.object.kind).toBe(item.ordinal === 100 ? 'artifact' : 'asset');
        await expect(inTransaction((transaction) => cleanup.recordItemDeleted(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt: claim.claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          deletedAt: tick(),
        }))).resolves.toBe(true);
        deletedCount += 1;
        await expect(readCounters()).resolves.toEqual({
          status: 'running',
          deleted_item_count: deletedCount,
          deleted_items: deletedCount,
        });
      }
      if (!claim.hasMoreItems) {
        await expect(inTransaction((transaction) => cleanup.completeBatch(transaction, {
          cleanupBatchId,
          claimUpdatedAt: claim.claimUpdatedAt,
          completedAt: tick(),
        }))).resolves.toBe('completed');
        break;
      }
      await expect(inTransaction((transaction) => cleanup.recordBatchFailure(transaction, {
        cleanupBatchId,
        claimUpdatedAt: claim.claimUpdatedAt,
        failure: PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
        failedAt: tick(),
      }))).resolves.toBe(true);
    }

    expect(readPerClaim).toHaveLength(26);
    expect(readPerClaim.every((rows) => rows <= 4)).toBe(true);
    expect(readPerClaim.reduce((total, rows) => total + rows, 0)).toBe(101);
    await expect(readCounters()).resolves.toEqual({
      status: 'succeeded',
      deleted_item_count: 101,
      deleted_items: 101,
    });
  });

  it('claims an expired Registry head recovery once without crossing the Publication fence', async () => {
    await seedPackageRelationPublication();
    const workflowRunId = `publication-${ids.initialAttempt}`;
    const service = createStepService();
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    });
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(fence);
    await publishPreparedAssets(service, fence);
    await prepareRegistrySnapshotFixture({
      claimToken: ids.initialAttempt,
      claimedBy: `release-publication:${ids.initialAttempt}`,
    });
    expect(await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ))).toBeNull();

    await expireRegistryAndPublicationLeases();

    // This execution already owns Registry work: pre-Registry settlement must
    // not skip its serial writer/CAS recovery, even after both leases expire.
    await expect(createWorkshopPublicationRecoveryService(
      'preview', testDatabase.execute,
    ).settleExpiredPreRegistry()).resolves.toEqual([]);

    const [lease] = (await testDatabase.database.query<{
      acquired_equal: boolean;
      renewed_equal: boolean;
      expires_equal: boolean;
      workflow_equal: boolean;
      generation_equal: boolean;
    }>(`
      select attempt.lease_acquired_at = publication.lease_acquired_at acquired_equal,
        attempt.lease_renewed_at = publication.lease_renewed_at renewed_equal,
        attempt.lease_expires_at = publication.lease_expires_at expires_equal,
        attempt.workflow_run_id = publication.active_workflow_run_id workflow_equal,
        attempt.generation = publication.lease_generation generation_equal
      from workshop_publication_attempts attempt
      join workshop_release_publications publication using (release_publication_id)
      where attempt.attempt_id = '${ids.initialAttempt}'
    `)).rows;
    expect(lease).toEqual({
      acquired_equal: true,
      renewed_equal: true,
      expires_equal: true,
      workflow_equal: true,
      generation_equal: true,
    });

    const candidate = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    expect(candidate).toMatchObject({
      kind: 'eligible',
      attemptId: ids.initialAttempt,
      workflowRunId,
      recoveryAttemptCount: 0,
    });
    if (candidate?.kind !== 'eligible') throw new TypeError('Expected expired workflow');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('claimed');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('lost');
    const current = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (current?.kind !== 'eligible') throw new TypeError('Expected recoverable workflow');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', current)
    ))).toBe('cooldown');

    for (const expectedCount of [1, 2]) {
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await testDatabase.database.query(`
          update workshop_publication_attempts
          set recovery_claimed_at = statement_timestamp() - interval '6 minutes'
          where attempt_id = $1
        `, [ids.initialAttempt]);
      });
      const retry = await inTransaction((transaction) => (
        readExpiredPublicationWorkflowHead(transaction, 'preview')
      ));
      expect(retry).toMatchObject({
        kind: 'eligible',
        recoveryAttemptCount: expectedCount,
      });
      if (retry?.kind !== 'eligible') throw new TypeError('Expected retry candidate');
      expect(await inTransaction((transaction) => (
        claimExpiredPublicationWorkflow(transaction, 'preview', retry)
      ))).toBe('claimed');
    }

    const exhausted = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (exhausted?.kind !== 'eligible') throw new TypeError('Expected exhausted candidate');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', exhausted)
    ))).toBe('settle_exhausted');
  });

  it.each(['failed_history_only', 'pending_retry_request'] as const)(
    'settles an expired manual retry only without unresolved Registry work: %s', async (scenario) => {
      await seedPackageRelationPublication();
      const service = createStepService();
      const persistence = createDrizzleWorkshopPublicationPersistence();
      const firstAddress = initialPublicationAddress(`publication-${ids.initialAttempt}`);
      const firstFence = { ...firstAddress, generation: 1 };
      await service.registerAndClaimAttempt(firstAddress);
      await service.buildAndPublishArtifact(firstFence);
      await publishPreparedAssets(service, firstFence);
      const registry = await prepareRegistrySnapshotFixture({
        claimToken: ids.initialAttempt,
        claimedBy: `release-publication:${ids.initialAttempt}`,
      });
      const firstFailure = {
        code: 'PUBLICATION_TEST_REGISTRY_FAILURE',
        classification: 'infrastructure' as const,
        retryable: true,
        safeMessage: 'The Registry write failed before sealing its snapshot',
      };
      await inTransaction(async (transaction) => {
        unwrapPublicationPersistenceResult(await persistence.recordFailure(transaction, {
          ...firstFence, failure: firstFailure,
        }));
        await registry.persistence.recordPreCasFailure(transaction, {
          ...registry.fence,
          failureEnvelope: registryPublicationFailureCodec.encode({
            code: firstFailure.code, phase: 'publish_objects', retryable: true,
          }),
        });
      });
      const failedRequest = await inTransaction(transaction => (
        registry.persistence.readRequest(transaction, registryFixture.request)
      ));
      expect(failedRequest).toMatchObject({ status: 'failed' });
      await inTransaction(transaction => registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication, clientRequestId: ids.retryAttempt,
      }));
      const retryAddress = {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        workflowRunId: `publication-${ids.retryAttempt}`,
      };
      await expect(service.registerAndClaimAttempt(retryAddress)).resolves.toEqual({
        status: 'acquired', generation: 2,
      });
      if (scenario === 'pending_retry_request') {
        await inTransaction(transaction => registry.persistence.prepareRequest(transaction, {
          requestId: publicationFixtureUuid(0x319),
          environment: 'preview',
          trustDomain: 'preview',
          idempotencyKey: `release:${ids.publication}:attempt:${ids.retryAttempt}`,
          sourceChangedAt: '2026-07-19T01:00:00.000Z',
          sourceEnvelope: registryReleaseSource(),
          packageRecordId: ids.packageRecord,
          relatedPackageRecords: { [relationTargetPackageId]: relationTargetPackageRecordId },
          releaseDocumentObjectId: publicationFixtureUuid(0x31a),
        }));
      }
      // Model a lost retry worker without changing its earlier failed request.
      await expirePublicationLeases(ids.retryAttempt);
      const recovery = createWorkshopPublicationRecoveryService('preview', testDatabase.execute);
      const canSettle = scenario === 'failed_history_only';
      await expect(recovery.settleExpiredPreRegistry()).resolves.toEqual(
        canSettle ? [{ ...retryAddress, generation: 2 }] : [],
      );
      await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
        status: canSettle ? 'failed' : 'running',
        releaseId: null,
        attemptCount: 2,
        attempts: [
          { status: 'failed', generation: 1, failure: { data: firstFailure } },
          {
            status: canSettle ? 'failed' : 'running',
            generation: 2,
            failure: canSettle ? { data: publicationAttemptLeaseExpiredFailureV1 } : null,
          },
        ],
      });
      await expect(inTransaction(transaction => (
        registry.persistence.readRequest(transaction, registryFixture.request)
      ))).resolves.toEqual(failedRequest);
      await expect(recovery.settleExpiredPreRegistry()).resolves.toEqual([]);
      await expect(testDatabase.database.query(`
        select (select count(*)::int from workshop_package_releases
          where release_publication_id = $1) releases,
          (select count(*)::int from workshop_registry_publication_requests
          where release_publication_id = $1) requests
      `, [ids.publication])).resolves.toMatchObject({
        rows: [{ releases: 0, requests: canSettle ? 1 : 2 }],
      });
    },
  );

  it('settles concurrent exhausted recoveries before a later release advances', async () => {
    await seedPackageRelationPublication();
    const firstWorkflowRunId = `publication-${ids.initialAttempt}`;
    const { services: service, blobPlatform } = createObservableStepService();
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: firstWorkflowRunId,
    });
    const firstFence = { ...initialPublicationAddress(firstWorkflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(firstFence);
    await publishPreparedAssets(service, firstFence);
    const registry = await prepareRegistrySnapshotFixture({
      claimToken: ids.initialAttempt,
      claimedBy: `release-publication:${ids.initialAttempt}`,
    });

    const later = {
      publication: publicationFixtureUuid(0x310),
      decision: publicationFixtureUuid(0x311),
      submission: publicationFixtureUuid(0x312),
      release: publicationFixtureUuid(0x313),
      request: publicationFixtureUuid(0x314),
      document: publicationFixtureUuid(0x315),
      attempt: publicationFixtureUuid(0x316),
    } as const;
    const laterVersion = '1.1.0';
    const laterPlan = {
      ...buildPlanEnvelope,
      data: {
        ...buildPlanEnvelope.data,
        plannedReleaseId: later.release,
        sourceLineage: {
          ...buildPlanEnvelope.data.sourceLineage,
          releasePublicationId: later.publication,
          approvalDecisionId: later.decision,
          submissionId: later.submission,
          version: laterVersion,
        },
      },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        insert into workshop_release_publications (
          release_publication_id, approval_decision_id, submission_id,
          package_record_id, version, planned_release_id, input_envelope, input_hash
        ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
      `, [
        later.publication,
        later.decision,
        later.submission,
        ids.packageRecord,
        laterVersion,
        later.release,
        JSON.stringify(laterPlan),
        canonicalHash(laterPlan),
      ]);
    });
    const originalSource = registryReleaseSource().data;
    if (originalSource.kind !== 'release_published') {
      throw new TypeError('Expected Registry release source');
    }
    const laterRelease = {
      ...originalSource.release,
      version: laterVersion,
      releaseDocument: {
        ...originalSource.release.releaseDocument,
        pathname: `packages/${ids.packageRecord}/releases/${laterVersion}/release-document.json`,
        sha256: 'b'.repeat(64),
      },
    };
    const laterSource = registrySnapshotPublicationSourceCodec.encode({
      ...originalSource,
      releasePublicationId: later.publication,
      plannedReleaseId: later.release,
      release: laterRelease,
      targetPackage: {
        ...originalSource.targetPackage,
        releases: [laterRelease],
      },
    });
    await inTransaction((transaction) => registry.persistence.prepareRequest(transaction, {
      requestId: later.request,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: `release:${later.publication}`,
      sourceChangedAt: laterRelease.publishedAt,
      sourceEnvelope: laterSource,
      packageRecordId: ids.packageRecord,
      relatedPackageRecords: {
        [relationTargetPackageId]: relationTargetPackageRecordId,
      },
      releaseDocumentObjectId: later.document,
    }));
    const claimLater = () => inTransaction((transaction) => (
      registry.persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimedBy: `release-publication:${later.attempt}`,
        claimToken: later.attempt,
        leaseSeconds: 60,
        claimScope: 'release',
        expectedRequestId: later.request,
      })
    ));
    expect(await claimLater()).toMatchObject({
      status: 'busy', requestId: registryFixture.request,
    });
    await expireRegistryAndPublicationLeases();
    expect(await claimLater()).toMatchObject({
      status: 'busy', requestId: registryFixture.request,
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set recovery_attempt_count = $1,
          recovery_claimed_at = statement_timestamp() - interval '6 minutes'
        where attempt_id = $2
      `, [WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS, ids.initialAttempt]);
    });

    const candidate = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (candidate?.kind !== 'eligible') throw new TypeError('Expected expired first owner');
    expect(candidate.recoveryAttemptCount).toBe(WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS);
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('settle_exhausted');

    const unexpectedSigning = () => {
      throw new Error('A building head with no current pointer needs no signing keys');
    };
    const currentPointerStore: WorkshopRegistryCurrentPointerStorePort = {
      readFresh: async () => null,
      createIfAbsent: async () => {
        throw new Error('A building head cannot switch the current pointer');
      },
      compareAndSwap: async () => {
        throw new Error('A building head cannot switch the current pointer');
      },
    };
    const registryService = createWorkshopRegistryPublicationService({
      registryPersistence: registry.persistence,
      publicationPersistence: createDrizzleWorkshopPublicationPersistence(),
      runTransaction: inTransaction,
      blobPlatform,
      currentPointerStore,
      signingKeys: {
        trustDomain: 'preview',
        activeKeyId: 'preview-registry-v1',
        keyIds: ['preview-registry-v1'],
        getActiveSigningKey: unexpectedSigning,
        getSigningKey: unexpectedSigning,
        requireSigningKey: unexpectedSigning,
      },
      trustedPublicKeys: {
        trustDomain: 'preview',
        keyIds: ['preview-registry-v1'],
        getPublicKey: unexpectedSigning,
      },
      contentBaseUrl: 'https://preview.example/',
      publicationBusiness: workshopRegistryPublicationBusinessPort,
      loadCardManifests: async () => [],
    });
    const failure = publicationAttemptLeaseExpiredFailureV1;
    const recovery = createWorkshopPublicationRecoveryService('preview', testDatabase.execute);
    await expect(recovery.settleExpiredPreRegistry()).resolves.toEqual([]);

    await expect(Promise.all([
      recovery.settleExhausted(candidate, registryService),
      recovery.settleExhausted(candidate, registryService),
    ])).resolves.toEqual(['failed', 'failed']);

    await expect(recovery.settleExpiredPreRegistry()).resolves.toEqual([]);
    expect(await readPublicationStatus(ids.publication)).toMatchObject({ status: 'failed' });
    expect(await inTransaction((transaction) => registry.persistence.readRequest(
      transaction,
      registryFixture.request,
    ))).toMatchObject({
      status: 'failed',
      failure: { data: { code: failure.code, phase: 'publish_objects' } },
    });
    expect(await claimLater()).toMatchObject({
      status: 'claimed', claim: { request: { requestId: later.request } },
    });
  });

  it('lists only authorized active publication operations with a stable cursor', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence();
    const first = await readPublicationOperations();
    expect(first).toMatchObject({
      ok: true,
      value: {
        items: [{
          releasePublicationId: ids.publication,
          latestAttemptId: ids.initialAttempt,
          packageId,
          packageType: 'mod',
          status: 'pending',
          canRetry: true,
          failure: null,
        }],
      },
    });
    if (!first.ok) throw new TypeError('Expected publication operations');
    const firstDetail = await inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ));
    expect(firstDetail).toMatchObject({
      ok: true,
      value: {
        status: first.value.items[0]?.status,
        executable: first.value.items[0]?.canRetry,
        updatedAt: first.value.items[0]?.updatedAt,
      },
    });
    const dispatchService = createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: {
        async start() {
          throw new Error('Publication provider is temporarily unavailable');
        },
      },
      runTransaction: inTransaction,
    });
    await expect(dispatchService.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    const startFailed = await readPublicationOperations();
    expect(startFailed).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'failed',
          latestAttemptId: ids.initialAttempt,
          failure: { code: 'PUBLICATION_WORKFLOW_START_FAILED' },
        }],
      },
    });
    if (!startFailed.ok) throw new TypeError('Expected failed publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: startFailed.value.items[0]?.status,
        executable: startFailed.value.items[0]?.canRetry,
        updatedAt: startFailed.value.items[0]?.updatedAt,
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
    await testDatabase.database.exec('set session_replication_role = replica');
    let exactActivityUpdatedAt: string | null = null;
    try {
      const activity = await testDatabase.database.query<{ updated_at: string }>(`
        with timestamp_base as (
          select date_trunc('milliseconds', statement_timestamp()) as value
        ), publication_activity as (
          update workshop_release_publications
          set updated_at = timestamp_base.value + interval '100 microseconds'
          from timestamp_base
          where release_publication_id = $1
        )
        update workshop_publication_attempts
        set updated_at = timestamp_base.value + interval '900 microseconds'
        from timestamp_base
        where attempt_id = $2
        returning to_char(
          updated_at at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        ) as updated_at
      `, [ids.publication, ids.retryAttempt]);
      exactActivityUpdatedAt = activity.rows[0]?.updated_at ?? null;
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }
    if (!exactActivityUpdatedAt) {
      throw new TypeError('Expected exact activity timestamp');
    }
    const retried = await readPublicationOperations();
    expect(retried).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          latestAttemptId: ids.retryAttempt,
          failure: null,
          updatedAt: exactActivityUpdatedAt,
        }],
      },
    });
    if (!retried.ok) throw new TypeError('Expected retried publication operation');
    const [operation] = retried.value.items;
    if (!operation) throw new TypeError('Expected one publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: operation.status,
        executable: operation.canRetry,
        updatedAt: operation.updatedAt,
      },
    });

    await expect(inTransaction((transaction) => publication.listOperations(
      transaction,
      {
        allowedPackageTypes: ['mod'],
        query: {
          packageType: 'all',
          cursor: {
            updatedAt: operation.updatedAt,
            releasePublicationId: operation.releasePublicationId,
          },
          limit: 1,
        },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
    await expect(inTransaction((transaction) => publication.claimAttempt(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        workflowRunId: 'publication-operation-list-running',
      },
    ))).resolves.toMatchObject({ ok: true, value: { status: 'acquired' } });
    const running = await readPublicationOperations();
    expect(running).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'running',
          latestAttemptId: ids.retryAttempt,
          canRetry: false,
        }],
      },
    });
    if (!running.ok) throw new TypeError('Expected running publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: running.value.items[0]?.status,
        executable: running.value.items[0]?.canRetry,
        updatedAt: running.value.items[0]?.updatedAt,
      },
    });
    await expect(inTransaction((transaction) => publication.listOperations(
      transaction,
      {
        allowedPackageTypes: ['dlc'],
        query: { packageType: 'all', cursor: null, limit: 1 },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('records the Development publication boundary as a retryable start failure', async () => {
    const providerStarts: unknown[] = [];
    const service = createWorkshopWorkflowDispatchService({
      environment: 'development',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: {
        async start(work) {
          providerStarts.push(work);
          return { workflowRunId: 'publication-local-run' };
        },
      },
      runTransaction: inTransaction,
    });

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    expect(providerStarts).toEqual([]);

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence().readStatus(
        transaction,
        ids.publication,
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        executable: true,
        attempts: [{
          status: 'failed',
          failure: {
            schemaVersion: 1,
            data: {
              code: 'PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED',
              classification: 'workflow_start',
              retryable: true,
            },
          },
        }],
      },
    });
  });

  it.each([
    {
      name: 'transient provider failure',
      expectedExecutable: true,
      expectedRetryable: true,
      start: async () => {
        throw new Error('private provider failure');
      },
    },
    {
      name: 'invalid provider response',
      expectedExecutable: false,
      expectedRetryable: false,
      start: async () => ({ workflowRunId: ' ' }),
    },
  ])('projects $name as a safe publication start failure', async ({
    expectedExecutable,
    expectedRetryable,
    start,
  }) => {
    const service = createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: { start },
      runTransaction: inTransaction,
    });

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'failed',
          canRetry: expectedExecutable,
          failure: {
            code: 'PUBLICATION_WORKFLOW_START_FAILED',
            classification: 'workflow_start',
            retryable: expectedRetryable,
          },
        }],
      },
    });
    await expect(inTransaction((transaction) => (
      publication.readStatus(
        transaction,
        ids.publication,
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        executable: expectedExecutable,
        attempts: [{
          status: 'failed',
          failure: {
            schemaVersion: 1,
            data: {
              code: 'PUBLICATION_WORKFLOW_START_FAILED',
              classification: 'workflow_start',
              retryable: expectedRetryable,
            },
          },
        }],
      },
    });
  });

  it('releases a successful Submission private owner through the existing Asset GC lane', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-private-owner-release'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    await seedSucceededRegistryAuditEvidence();

    const completed = await inTransaction(async (transaction) => {
      const materialized = await persistence.materializeRelease(
        transaction,
        { fence, release },
      );
      if (!materialized.ok) {
        throw new Error(`Materialization failed: ${materialized.code}`);
      }
      const finalization = await persistence.completeFinalization(
        transaction,
        { fence, release },
      );
      if (!finalization.ok) {
        throw new Error(`Completion failed: ${finalization.code}`);
      }
      return finalization;
    });
    expect(completed).toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [expect.any(String)],
      },
    });
    await expect(inTransaction((transaction) => persistence.completeFinalization(
      transaction,
      { fence, release },
    ))).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: false,
        cleanupOutboxIds: [],
      },
    });

    const retained = await testDatabase.database.query<{
      reference_count: number;
      state: string;
      object_reference_count: number;
      quota_released: boolean;
      private_usage_bytes: number;
      private_allocation_count: number;
      outbox_count: number;
      outbox_id: string | null;
    }>(`
      select (
          select count(*)::int
          from workshop_submission_private_image_references
          where submission_id = $1
        ) reference_count,
        object.state,
        object.reference_count object_reference_count,
        object.quota_released_at is not null quota_released,
        usage.unpublished_private_blob_bytes::int private_usage_bytes,
        (
          select count(*)::int
          from workshop_unpublished_private_image_allocations
          where private_object_id = $2
        ) private_allocation_count,
        (
          select count(*)::int
          from workshop_cleanup_outbox
          where topic = 'asset_gc' and aggregate_id = $2
        ) outbox_count,
        (
          select outbox_id::text
          from workshop_cleanup_outbox
          where topic = 'asset_gc' and aggregate_id = $2
        ) outbox_id
      from workshop_private_image_objects object
      inner join workshop_profile_usage usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $2
    `, [ids.submission, ids.privateObject]);
    expect(retained.rows).toEqual([{
      reference_count: 0,
      state: 'pending_delete',
      object_reference_count: 0,
      quota_released: false,
      private_usage_bytes: facts.metadata.byteLength + fixtureEntryContentBytes(),
      private_allocation_count: 0,
      outbox_count: 1,
      outbox_id: completed.ok ? completed.value.cleanupOutboxIds[0] : null,
    }]);
    const reviewSubmission = await inTransaction((transaction) => (
      createDrizzleWorkshopReviewReadPersistence().readSubmission(
        transaction,
        ids.submission,
      )
    ));
    if (!reviewSubmission.ok) {
      throw new Error(`Review submission failed: ${reviewSubmission.code}`);
    }
    const reviewAsset = await inTransaction((transaction) => (
      createDrizzleWorkshopReviewAssetPersistence().readSubmissionAsset(
        transaction,
        reviewSubmission.value,
        facts.assetId,
      )
    ));
    if (!reviewAsset.ok) throw new Error(`Review asset failed: ${reviewAsset.code}`);
    expect(reviewAsset).toMatchObject({
      ok: true,
      value: {
        submissionId: ids.submission,
        assetId: facts.assetId,
        source: {
          kind: 'release_asset',
          access: 'public',
          releaseId: ids.plannedRelease,
          blobId: facts.metadata.blobId,
          sha256: facts.metadata.sha256,
          byteLength: facts.metadata.byteLength,
        },
      },
    });
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
        transaction,
        {
          actor,
          environment: 'preview',
          draftId: ids.draft,
          assetId: facts.assetId,
        },
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        store: 'public',
        blobId: facts.metadata.blobId,
        sha256: facts.metadata.sha256,
        byteLength: facts.metadata.byteLength,
      },
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set blur_data_url = 'data:image/webp;base64,AAAB'
        where release_publication_id = $1 and asset_id = $2
      `, [ids.publication, ids.asset]);
    });
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
        transaction,
        {
          actor,
          environment: 'preview',
          draftId: ids.draft,
          assetId: facts.assetId,
        },
      )
    ))).resolves.toEqual({ ok: false, code: 'ASSET_NOT_FOUND' });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set blur_data_url = $3
        where release_publication_id = $1 and asset_id = $2
      `, [ids.publication, ids.asset, facts.metadata.blurDataURL]);
    });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        delete from workshop_cleanup_outbox
        where topic = 'asset_gc' and aggregate_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        update workshop_private_image_objects
        set state = 'active', reference_count = 1,
          unreferenced_at = null, pending_delete_at = null,
          delete_next_attempt_at = null, updated_at = statement_timestamp()
        where private_object_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        insert into workshop_submission_private_image_references (
          submission_id, asset_id, private_object_id, blob_id
        ) values ($1, $2, $3, $4)
      `, [ids.submission, ids.asset, ids.privateObject, facts.metadata.blobId]);
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_package_version_workflows
        set status = 'approved', completed_at = null
        where work_item_id = '${ids.workItem}';
        update workshop_publication_attempts
        set status = 'running', finished_at = null
        where attempt_id = '${ids.initialAttempt}';
        update workshop_release_publications as publication
        set status = 'running',
          active_attempt_id = attempt.attempt_id,
          active_workflow_run_id = attempt.workflow_run_id,
          lease_acquired_at = attempt.lease_acquired_at,
          lease_renewed_at = attempt.lease_renewed_at,
          lease_expires_at = attempt.lease_expires_at
        from workshop_publication_attempts as attempt
        where publication.release_publication_id = '${ids.publication}'
          and attempt.attempt_id = '${ids.initialAttempt}';
      `);
    });
    await expect(testDatabase.database.exec(`
      begin;
      update workshop_package_version_workflows
      set status = 'published', completed_at = statement_timestamp()
      where work_item_id = '${ids.workItem}';
      update workshop_release_publications
      set status = 'succeeded',
        active_attempt_id = null,
        active_workflow_run_id = null,
        lease_acquired_at = null,
        lease_renewed_at = null,
        lease_expires_at = null
      where release_publication_id = '${ids.publication}';
      update workshop_publication_attempts
      set status = 'succeeded', finished_at = statement_timestamp()
      where attempt_id = '${ids.initialAttempt}';
      commit;
    `)).rejects.toThrow(
      'Succeeded Workshop publication requires settled Submission private assets',
    );
  });

  it('blocks Registry preparation after the MOD owner is banned', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: true,
      value: { state: 'eligible' },
    });

    await testDatabase.database.query(`
      update workshop_publisher_profiles
      set status = 'banned', updated_at = statement_timestamp()
      where profile_id = $1
    `, [ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });
  });

  it('blocks Registry preparation after a dependency package is withdrawn', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    await testDatabase.database.query(`
      update workshop_packages
      set deleted_at = statement_timestamp(),
        deleted_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp(),
        updated_at = statement_timestamp()
      where package_record_id = $1
    `, [relationTargetPackageRecordId, ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });
  });

  it('requires one current non-yanked release inside every frozen dependency range', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    const [{ release_id: onlyReleaseId }] = (await testDatabase.database.query<{
      release_id: string;
    }>(`
      select release_id
      from workshop_package_releases
      where package_record_id = $1
    `, [relationTargetPackageRecordId])).rows;
    expect(onlyReleaseId).toBeDefined();
    await testDatabase.database.query(`
      update workshop_package_releases
      set yanked_at = statement_timestamp(),
        yanked_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp()
      where release_id = $1
    `, [onlyReleaseId, ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });

    await seedRelationTargetRelease('1.9.0', 0x220);
    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: true,
      value: { state: 'eligible' },
    });
  });

  it('keeps a prepared Registry snapshot building when eligibility drifts before seal', async () => {
    const publication = await prepareCurrentEligibilityFixture();
    const registry = await prepareRegistrySnapshotFixture();
    await testDatabase.database.query(`
      update workshop_package_releases
      set yanked_at = statement_timestamp(),
        yanked_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp()
      where package_record_id = $1
    `, [relationTargetPackageRecordId, ids.profile]);

    await expect(inTransaction(async (transaction) => {
      const read = await publication.persistence.readFinalization(
        transaction,
        publication.fence,
      );
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const eligibility = await publication.persistence.lockCurrentEligibility(
        transaction,
        publication.fence,
        read.value,
      );
      if (!eligibility.ok) {
        throw new Error('Publication eligibility changed before Registry seal');
      }
      await registry.persistence.recordSnapshotReady(transaction, {
        fence: registry.fence,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
    })).rejects.toThrow('Publication eligibility changed before Registry seal');

    await expect(inTransaction((transaction) => registry.persistence.readSnapshot(
      transaction,
      registryFixture.snapshot,
    ))).resolves.toMatchObject({
      status: 'building',
      descriptor: null,
    });
  });

  it('rolls Registry ready back with its eligibility lock transaction', async () => {
    const publication = await prepareCurrentEligibilityFixture();
    const registry = await prepareRegistrySnapshotFixture();

    await expect(inTransaction(async (transaction) => {
      const read = await publication.persistence.readFinalization(
        transaction,
        publication.fence,
      );
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const eligibility = await publication.persistence.lockCurrentEligibility(
        transaction,
        publication.fence,
        read.value,
      );
      if (!eligibility.ok) throw new Error(`Eligibility lock failed: ${eligibility.code}`);
      await registry.persistence.recordSnapshotReady(transaction, {
        fence: registry.fence,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
      throw new Error('injected post-seal transaction failure');
    })).rejects.toThrow('injected post-seal transaction failure');

    await expect(inTransaction((transaction) => registry.persistence.readSnapshot(
      transaction,
      registryFixture.snapshot,
    ))).resolves.toMatchObject({
      status: 'building',
      descriptor: null,
    });
  });

  it.each(['object', 'submission'] as const)(
    'retains finalization %s decode causes and the non-retryable integrity boundary',
    async (source) => {
      const services = createStepService();
      const persistence = createDrizzleWorkshopPublicationPersistence();
      const workflowRunId = `publication-invalid-${source}`;
      const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
      await services.registerAndClaimAttempt({
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        workflowRunId,
      });
      await services.buildAndPublishArtifact(fence);
      await publishPreparedAssets(services, fence);
      const release = await inTransaction(async (transaction) => {
        const read = unwrapPublicationPersistenceResult(await persistence.readFinalization(transaction, fence));
        const lock = unwrapPublicationPersistenceResult(await persistence.lockFinalization(transaction, fence, read));
        return projectPackageRelease(read, lock.publishedAt);
      });
      const submissionCause = new TypeError('Frozen submission schema is not supported');
      if (source === 'object') {
        await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
          update workshop_release_publication_objects set url = 'invalid-object-url'
          where release_publication_id = $1
        `, [ids.publication]));
      } else {
        // Simulate a reader rejecting a formerly supported frozen submission.
        vi.spyOn(submissionContentCodec.decodedSchema, 'parse').mockImplementationOnce(() => {
          throw submissionCause;
        });
      }
      const ownerError = await inTransaction(async (transaction) => {
        const result = await persistence.finalizeReleasePostCas(
          transaction, { fence, release }, async () => null,
        );
        expect(result).toMatchObject({ ok: false, code: 'data_integrity', cause: expect.any(Error) });
        return unwrapPublicationPersistenceResult(result);
      }).catch((error: unknown) => error);
      expect(ownerError).toMatchObject({
        cause: source === 'submission'
          ? submissionCause
          : { name: 'ZodError', issues: expect.any(Array) },
      });
      if (source === 'submission') expect((ownerError as Error).cause).toBe(submissionCause);
      expect(projectWorkshopPublicationError(ownerError)).toMatchObject({
        classification: 'source_integrity', retryable: false,
      });
      expect((await testDatabase.database.query<{ count: number }>(
        'select count(*)::int count from workshop_package_releases where release_publication_id = $1',
        [ids.publication],
      )).rows).toEqual([{ count: 0 }]);
      expect((await testDatabase.database.query<{ status: string }>(
        'select status from workshop_release_publications where release_publication_id = $1',
        [ids.publication],
      )).rows).toEqual([{ status: 'running' }]);
    },
  );

  it('takes over an expired lease with an accurate fenced audit trail', async () => {
    await seedPackageRelationPublication();
    const services = createStepService();
    const workflowRunId = 'publication-integration-run-expired';
    const oldFence = { ...initialPublicationAddress(workflowRunId), generation: 1 };

    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(oldFence);
    await publishPreparedAssets(services, oldFence);
    await prepareRegistrySnapshotFixture();

    // Advance only the persisted lease horizon while keeping a schema-valid,
    // exact publication/attempt fence. The takeover itself runs with every
    // trigger and constraint enabled below.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set lease_acquired_at = created_at,
          lease_renewed_at = created_at,
          lease_expires_at = created_at + interval '1 millisecond',
          started_at = created_at,
          updated_at = created_at
        where attempt_id = $1
      `, [ids.initialAttempt]);
      await testDatabase.database.query(`
        update workshop_release_publications publication
        set lease_acquired_at = attempt.lease_acquired_at,
          lease_renewed_at = attempt.lease_renewed_at,
          lease_expires_at = attempt.lease_expires_at,
          updated_at = attempt.updated_at
        from workshop_publication_attempts attempt
        where publication.release_publication_id = $1
          and attempt.attempt_id = $2
      `, [ids.publication, ids.initialAttempt]);
    });

    const [registryLease] = (await testDatabase.database.query<{
      retry_available_at: string;
    }>(`
      select to_char(
        lease_expires_at at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) retry_available_at
      from workshop_registry_publication_requests
      where request_id = '${registryFixture.request}'
    `)).rows;
    const blockedDetail = await readPublicationStatus(
      ids.publication,
    );
    expect(blockedDetail).toMatchObject({
      status: 'running',
      executable: false,
      retryAvailableAt: registryLease!.retry_available_at,
      attempts: [{ status: 'running', generation: 1, workflowRunId }],
    });
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: blockedDetail.status,
          canRetry: false,
          retryAvailableAt: registryLease!.retry_available_at,
          updatedAt: blockedDetail.updatedAt,
        }],
      },
    });

    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set lease_expires_at = statement_timestamp() - interval '1 second'
        where request_id = '${registryFixture.request}'
      `);
    });
    const expiredDetail = await readPublicationStatus(
      ids.publication,
    );
    expect(expiredDetail).toMatchObject({
      status: 'running',
      executable: true,
      retryAvailableAt: null,
    });

    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });

    await expect(
      readPublicationStatus(ids.publication),
    ).resolves.toMatchObject({
      status: 'pending',
      executable: true,
      attempts: [
        {
          attemptId: ids.initialAttempt,
          status: 'failed',
          generation: 1,
          workflowRunId,
          failure: {
            data: {
              code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
              classification: 'infrastructure',
              retryable: true,
            },
          },
        },
        {
          attemptId: ids.retryAttempt,
          status: 'pending',
          generation: null,
        },
      ],
    });

    const retryWorkflowRunId = 'publication-integration-run-after-expiry';
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryWorkflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    await expect(services.buildAndPublishArtifact(oldFence)).rejects.toMatchObject({
      code: 'PUBLICATION_FENCE_LOST',
    });

    const lifecycle = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      old_attempt_status: string;
      old_failure_code: string;
      old_failure_retryable: boolean;
      retry_attempt_status: string;
      retry_generation: number;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        expired.status old_attempt_status,
        expired.failure_envelope #>> '{data,code}' old_failure_code,
        (expired.failure_envelope #>> '{data,retryable}')::boolean old_failure_retryable,
        retry.status retry_attempt_status,
        retry.generation retry_generation
      from workshop_release_publications publication
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_publication_attempts expired
        on expired.attempt_id = $2
      inner join workshop_publication_attempts retry
        on retry.attempt_id = $3
      where publication.release_publication_id = $1
    `, [ids.publication, ids.initialAttempt, ids.retryAttempt]);
    expect(lifecycle.rows).toEqual([{
      publication_status: 'running',
      workflow_status: 'approved',
      old_attempt_status: 'failed',
      old_failure_code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
      old_failure_retryable: true,
      retry_attempt_status: 'running',
      retry_generation: 2,
    }]);
  });

});

describe('Workshop publication manual retry', () => {
  function identityFor(
    requestActor: WorkshopActor,
  ): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
    return {
      readActor: async () => requestActor,
      async withExistingActor() {
        throw new Error('Unexpected existing actor path');
      },
      async withMutationActor(_request, mutation) {
        const decision = await inTransaction(transaction => mutation(requestActor, transaction));
        if (decision.status === 'rollback') throw decision.error;
        return { actor: requestActor, created: false, lookupKeyRotated: false, result: decision.value };
      },
    };
  }

  function dispatchWith(
    start: (work: WorkshopWorkflowDispatchWork) => Promise<unknown>,
  ): WorkshopWorkflowDispatchService {
    return createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: { start },
      runTransaction: inTransaction,
    });
  }

  function retryAs(requestActor: WorkshopActor = actor) {
    return retryWorkshopPublication(
      identityFor(requestActor),
      new Request(
        `https://daoyuan.example/workshop/api/review/publications/${ids.publication}/attempts`,
        { method: 'POST' },
      ),
      { releasePublicationId: ids.publication, clientRequestId: ids.retryAttempt },
      {},
      startCommittedPublicationWorkflow,
    );
  }

  async function failInitialStart(): Promise<void> {
    await expect(dispatchWith(async () => {
      throw new Error('Publication provider is temporarily unavailable');
    }).dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    expect(await readPublicationStatus(ids.publication)).toMatchObject({
      status: 'failed',
      executable: true,
    });
  }

  function recordingStarts(workflowRunId: string) {
    const starts: WorkshopWorkflowDispatchWork[] = [];
    dispatchRuntime.current = dispatchWith(async (work) => {
      starts.push(work);
      return { workflowRunId };
    });
    return starts;
  }

  it('starts a committed retry after a failed start and does not restart its replay', async () => {
    await failInitialStart();
    const starts = recordingStarts('publication-manual-retry-run');

    await expect(retryAs()).resolves.toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      changed: true,
    });
    expect(starts).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
    const started = await readPublicationStatus(ids.publication);
    expect(started.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ workflowRunId: 'publication-manual-retry-run' });

    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(starts).toHaveLength(1);
  });

  it('keeps a committed retry recoverable when its workflow start outcome is unknown', async () => {
    await failInitialStart();
    dispatchRuntime.current = Object.freeze({
      async dispatch() {
        throw new Error('Workflow dispatch persistence is unavailable');
      },
    });

    await expect(retryAs()).rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    const committed = await readPublicationStatus(ids.publication);
    expect(committed).toMatchObject({ status: 'pending', attemptCount: 2 });
    expect(committed.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ status: 'pending', workflowRunId: null });

    const starts = recordingStarts('publication-recovered-retry-run');
    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(starts).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
  });

  it('rejects a publisher without review capability before registering or starting', async () => {
    await failInitialStart();
    const starts = recordingStarts('publication-forbidden-retry-run');

    await expect(retryAs({ ...actor, roles: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(starts).toEqual([]);
    expect((await readPublicationStatus(ids.publication)).attempts).toHaveLength(1);
  });
});
import { readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';
