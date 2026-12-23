import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  createDrizzleWorkshopImageMaintenancePersistence,
} from '@daoyuan/assets/server/drizzle-maintenance-persistence';
import { workshopMigrationsFolder } from '@daoyuan/database/tooling/workshop/migration-contract';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { readAuthoringAssets } from '@daoyuan/editor/authoring/server/section-read-query';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';

import { createDrizzleWorkshopReviewAssetPersistence } from '@daoyuan/review/server/drizzle-asset-persistence';
import { createDrizzleWorkshopReviewReadPersistence } from '@daoyuan/review/server/drizzle-read-persistence';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import {
  asServerOwnedPathname,
} from '@daoyuan/blob/workshop';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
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
  projectReleaseDocumentWireV1,
} from '@daoyuan/registry/server/publication';
import {
  createDrizzleRegistryPublicationPersistence,
} from '@daoyuan/registry/server/publication/drizzle-persistence';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import {
  completeCleanupItemRowsRead,
  expectEnvelopeColumnsAreProjected,
  inLoggedTransaction,
  inRowCountedTransaction,
  type QueryLogEntry,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { deleteWorkshopUnpublishedPackage } from '@daoyuan/editor/authoring/server/package-mutations';
import {
  createDrizzleWorkshopPublicationCleanupPersistence,
} from '@daoyuan/publication/server/drizzle-cleanup-persistence';
import {
  createDrizzleWorkshopPublicationPersistence,
} from '@daoyuan/publication/server/drizzle-persistence';
import type { MaterializeReleaseRecord } from '@daoyuan/publication/server/persistence';
import {
  projectWorkshopPublicationError,
  unwrapPublicationPersistenceResult,
} from '@daoyuan/publication/server/publication-error';
import {
  registerWorkshopPublicationManualRetry,
  retryWorkshopPublication,
} from '@daoyuan/publication/server/manual-retry';
import {
  createWorkshopPublicationReconciliationService,
} from '@daoyuan/publication/server/workflow-reconciliation';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import {
  testDatabase,
  seedPublicationAsset,
  seedRejectedRevisionSource,
  createStepService,
  createObservableStepService,
  entryId,
  regexEntryId,
  scriptEntryIds,
  ids,
  initialPublicationAddress,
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
  draft,
  relationTargetPackageRecordId,
  seedPackageRelationPublication,
  relationTargetPackageId,
  actor,
  publisherId,
  openPublicationDatabase,
  sharePublicationDatabaseAcrossFile,
  closePublicationDatabase,
  fixtureEntryContentBytes,
} from '@daoyuan/publication/testing/persistence-fixture';

const startWorkflow = vi.hoisted(() => vi.fn());

async function settleUnstartedPublication() {
  const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction, registryPublicationHandoff);
  const [pending] = await recovery.listUnsettled();
  assert(pending);
  await expect(recovery.settleTerminal(pending)).resolves.toBe('settled');
}

async function prepareCurrentEligibilityFixture() {
  await seedPackageRelationPublication();
  const services = createStepService(registryPublicationHandoff);
  const persistence = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
  const fence = initialPublicationAddress();
  await services.registerAndClaimAttempt(initialPublicationAddress());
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
        source_hash, status, allocated_generation,
        completed_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'release_published', $2,
        $3, $4, $5, 0, '2026-07-19T01:00:00.000Z', $6::jsonb,
        $7, 'succeeded', 1, '2026-07-19T02:00:00.000Z',
        '2026-07-19T01:00:00.000Z', '2026-07-19T02:00:00.000Z'
      )
    `, [
      registryFixture.request,
      `release:${ids.publication}:attempt:${ids.initialAttempt}`,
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

async function prepareRegistryRequestFixture() {
  const persistence = createDrizzleRegistryPublicationPersistence();
  await inTransaction((transaction) => persistence.prepareRequest(transaction, {
    requestId: registryFixture.request,
    environment: 'preview',
    trustDomain: 'preview',
    idempotencyKey: `release:${ids.publication}:attempt:${ids.initialAttempt}`,
    sourceChangedAt: '2026-07-19T01:00:00.000Z',
    sourceEnvelope: registryReleaseSource(),
    packageRecordId: ids.packageRecord,
    relatedPackageRecords: {
      [relationTargetPackageId]: relationTargetPackageRecordId,
    },
    releaseDocumentObjectId: registryFixture.releaseDocumentObject,
  }));
  return persistence;
}

async function prepareRegistrySnapshotFixture() {
  const persistence = await prepareRegistryRequestFixture();
  const request = await inTransaction(transaction => persistence.startRequest(
    transaction,
    registryFixture.request,
  ));
  if (!request?.allocatedGeneration) {
    throw new TypeError('Registry publication fixture could not start its request');
  }
  const requestId = registryFixture.request;
  const publishObject = async (objectId: string) => inTransaction(async (transaction) => {
    await persistence.recordObjectWritten(transaction, {
      requestId,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    await persistence.recordObjectVerified(transaction, { requestId, objectId });
  });
  await publishObject(registryFixture.releaseDocumentObject);
  const plan = await inTransaction(transaction => persistence.planIndexSnapshot(transaction, {
    requestId,
    indexObjectId: registryFixture.indexObject,
    snapshotId: registryFixture.snapshot,
    indexSha256: registryFixture.indexSha256,
    indexByteLength: 512,
  }));
  await publishObject(plan.indexObject.objectId);
  return Object.freeze({
    persistence,
    requestId,
    descriptor: registryDescriptor(request.allocatedGeneration),
  });
}

/**
 * Publishes the fixture release with its one Submission private image and
 * finalizes it twice, so the second pass changes nothing.
 */
async function publishFixtureRelease(revisedImage?: 'same' | 'changed') {
  const facts = await seedPublicationAsset();
  const rejected = revisedImage === undefined
    ? null
    : await seedRejectedRevisionSource(facts, revisedImage);
  const services = createStepService(
    registryPublicationHandoff,
    [ids.assetObject, ids.artifactObject, ids.build],
    { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
  );
  const persistence = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
  const fence = initialPublicationAddress();
  await expect(services.registerAndClaimAttempt(initialPublicationAddress())).resolves.toEqual({ status: 'acquired' });
  await services.buildAndPublishArtifact(fence);
  await publishPreparedAssets(services, fence);

  const record = await inTransaction(async (transaction) => {
    const read = await persistence.readFinalization(transaction, fence);
    if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
    const lock = await persistence.lockFinalization(transaction, fence, read.value);
    if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
    return { fence, finalization: read.value, publishedAt: lock.value.publishedAt } as const;
  });
  await seedSucceededRegistryAuditEvidence();

  const finalize = () => inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
    await persistence.finalizeReleasePostCas(transaction, record, async () => null),
  ).completed);
  const completed = await finalize();
  expect(completed).toEqual({
    releaseId: ids.plannedRelease,
    changed: true,
    cleanupOutboxIds: [expect.any(String)],
  });
  await expect(finalize()).resolves.toEqual({
    releaseId: ids.plannedRelease,
    changed: false,
    cleanupOutboxIds: [],
  });
  return Object.freeze({ facts, completed, rejected });
}

function readDraftAssetPreview(
  assetId: string,
  run: typeof inTransaction = inTransaction,
  draftId: string = ids.draft,
) {
  return run((transaction) => (
    createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
      transaction,
      { actor, environment: 'preview', draftId, assetId },
    )
  ));
}

function readSubmissionImage(submissionId: string, assetId: string) {
  return inTransaction(async (transaction) => {
    const access = await createDrizzleWorkshopReviewReadPersistence().readSubmissionAccess(
      transaction,
      submissionId,
    );
    if (!access.ok) return access;
    return createDrizzleWorkshopReviewAssetPersistence().readSubmissionAsset(
      transaction,
      access.value,
      assetId,
    );
  });
}

async function readPrivateImageRetention(submissionId: string, privateObjectId: string) {
  const { rows } = await testDatabase.database.query<{
    reference_count: number;
    state: string;
    private_usage_bytes: number;
    gc_outbox_count: number;
  }>(`
    select (
        select count(*)::int
        from workshop_submission_private_image_references
        where submission_id = $1
      ) reference_count,
      object.state,
      usage.unpublished_private_blob_bytes::int private_usage_bytes,
      (
        select count(*)::int
        from workshop_cleanup_outbox
        where topic = 'asset_gc' and aggregate_id = $2
      ) gc_outbox_count
    from workshop_private_image_objects object
    inner join workshop_profile_usage usage
      on usage.profile_id = object.owner_profile_id
    where object.private_object_id = $2
  `, [submissionId, privateObjectId]);
  return rows;
}

async function readEntryContentRetention() {
  const { rows } = await testDatabase.database.query<{
    retained_count: number;
    unretained_count: number;
    private_usage_bytes: number;
  }>(`
    select count(*) filter (where object.release_retained_at is not null)::int retained_count,
      count(*) filter (where object.release_retained_at is null)::int unretained_count,
      (
        select unpublished_private_blob_bytes::int
        from workshop_profile_usage
        where profile_id = $1
      ) private_usage_bytes
    from workshop_private_image_objects object
    where object.resource_kind <> 'image'
  `, [ids.profile]);
  return rows;
}

function collectPrivateObject(privateObjectId: string) {
  return inTransaction((transaction) => (
    createDrizzleWorkshopImageMaintenancePersistence().deletePrivateImage(
      transaction,
      { environment: 'preview', privateObjectId, now: new Date() },
      async () => null,
      () => new Date(),
    )
  ));
}

/** The forward reconciliation, applied as the migration runner would: one transaction. */
async function applyReleaseRetentionBackfill(): Promise<void> {
  const migration = await readFile(join(
    workshopMigrationsFolder,
    '20261210022053_backfill_release_retained_private_quota.sql',
  ), 'utf8');
  await testDatabase.database.transaction((transaction) => transaction.exec(migration));
}

vi.mock('@/platform/database', () => ({
  withWorkshopDb: (operation: Parameters<typeof testDatabase.execute>[0]) => testDatabase.execute(operation),
  createWorkshopTransactionRunner: () => (operation: Parameters<Parameters<Parameters<typeof testDatabase.execute>[0]>[0]['transaction']>[0]) => (
    testDatabase.execute((database) => database.transaction(operation))
  ),
}));

vi.mock('#workshop/provider/workflow-start', () => ({
  startWorkshopWorkflow: startWorkflow,
}));

sharePublicationDatabaseAcrossFile();
beforeEach(openPublicationDatabase);
afterEach(async () => {
  startWorkflow.mockReset();
  vi.unstubAllEnvs();
  await closePublicationDatabase();
});

describe('Workshop publication composition', () => {
  it('publishes worldbook, Regex and script entries to a verified artifact, ReleaseDocument, Index and release rows', async () => {
    const { services, blobPlatform, signatureVerifier, signingKeyId } = createObservableStepService({ registryHandoff: registryPublicationHandoff });
    const persistence = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
    const fence = initialPublicationAddress();
    await expect(services.registerAndClaimAttempt(fence)).resolves.toEqual({ status: 'acquired' });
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
    const roundCounter = draft.entries[scriptEntryIds[0]];
    if (roundCounter === undefined || roundCounter.operation === 'replace') throw new Error('Expected an added script');
    expect(JSON.parse(new TextDecoder().decode(roundCounterFile?.bytes))).toEqual(roundCounter.content);

    // Finalization materializes one release row per runtime entry, scripts included.
    await inTransaction(async (transaction) => {
      const lock = unwrapPublicationPersistenceResult(
        await persistence.lockFinalization(transaction, fence, finalization),
      );
      unwrapPublicationPersistenceResult(await persistence.finalizeReleasePostCas(
        transaction,
        { fence, finalization, publishedAt: lock.publishedAt },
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
    const document = projectReleaseDocumentWireV1(finalization,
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

  it('cleans a failed first publication at the image limit through its package-deletion handoff', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord(),
    );
    const objectCount = record.objects.length;
    const imageCount = objectCount - 1;
    await seedMaximumInventoryAssetIdentities();
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff).sealBuild(transaction, record)
    ))).resolves.toMatchObject({ ok: true });
    await createStepService(registryPublicationHandoff).recordExecutionFailure({
      phase: 'build_artifact',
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
      rows: [{ items: objectCount, assets: imageCount, artifacts: 1 }],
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
    const tick = () => new Date(clock += 1_000);
    const readPerDelivery: number[] = [];
    let deletedCount = 0;
    for (;;) {
      const statements: ReturnedRowsEntry[] = [];
      const claim = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
        cleanup.readBatch(transaction, {
          cleanupBatchId,
          environment: 'preview',
          maxItems: 4,
          maxWorkflowRuns: 4,
          now: tick(),
        })
      ));
      if (claim.kind === 'waiting') {
        await inTransaction((transaction) => cleanup.forgetTerminalWorkflowRuns(transaction, {
          cleanupBatchId,
          workflowRunIds: claim.workflowRunIds,
          now: tick(),
        }));
        continue;
      }
      if (claim.kind !== 'cleanup') throw new Error(`Unexpected cleanup claim ${claim.kind}`);
      readPerDelivery.push(completeCleanupItemRowsRead(statements));
      expect(claim.items.map(({ ordinal }) => ordinal)).toEqual(
        Array.from({ length: Math.min(4, objectCount - deletedCount) }, (_, index) => deletedCount + index),
      );
      for (const item of claim.items) {
        expect(item.object.kind).toBe(item.ordinal === imageCount ? 'artifact' : 'asset');
        await inTransaction((transaction) => cleanup.recordItemDeleted(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          now: tick(),
        }));
        deletedCount += 1;
        await expect(readCounters()).resolves.toEqual({
          status: 'pending',
          deleted_item_count: deletedCount,
          deleted_items: deletedCount,
        });
      }
      if (!claim.hasMoreItems) {
        await expect(inTransaction((transaction) => cleanup.completeBatch(transaction, {
          cleanupBatchId,
          now: tick(),
        }))).resolves.toBe('completed');
        break;
      }
    }

    expect(readPerDelivery).toHaveLength(Math.ceil(objectCount / 4));
    expect(readPerDelivery.every((rows) => rows <= 4)).toBe(true);
    expect(readPerDelivery.reduce((total, rows) => total + rows, 0)).toBe(objectCount);
    await expect(readCounters()).resolves.toEqual({
      status: 'succeeded',
      deleted_item_count: objectCount,
      deleted_items: objectCount,
    });
  });

  it('lists only authorized active publication operations with a stable cursor', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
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
          canRetry: false,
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
        canRetry: first.value.items[0]?.canRetry,
        updatedAt: first.value.items[0]?.updatedAt,
      },
    });
    await settleUnstartedPublication();
    const startFailed = await readPublicationOperations();
    expect(startFailed).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'failed',
          latestAttemptId: ids.initialAttempt,
          failure: { code: 'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED' },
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
        canRetry: startFailed.value.items[0]?.canRetry,
        updatedAt: startFailed.value.items[0]?.updatedAt,
      },
    });
    await expect(inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.retryAttempt,
    }))).resolves.toEqual({ changed: true });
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
        canRetry: operation.canRetry,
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
        canRetry: running.value.items[0]?.canRetry,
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
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
    await startCommittedPublicationWorkflow({ releasePublicationId: ids.publication, attemptId: null });
    expect(startWorkflow).not.toHaveBeenCalled();

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff).readStatus(
        transaction,
        ids.publication,
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        canRetry: true,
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

  it('releases a successful Submission private owner through the existing Asset GC lane', async () => {
    const { facts, completed } = await publishFixtureRelease();

    const retained = await testDatabase.database.query<{
      reference_count: number;
      state: string;
      object_reference_count: number;
      quota_released: boolean;
      private_usage_bytes: number;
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
      private_usage_bytes: facts.metadata.byteLength,
      outbox_count: 1,
      outbox_id: completed.cleanupOutboxIds[0],
    }]);
    const reviewSubmission = await inTransaction((transaction) => (
      createDrizzleWorkshopReviewReadPersistence().readSubmissionAccess(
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
    await expect(readDraftAssetPreview(facts.assetId)).resolves.toMatchObject({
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
    await expect(readDraftAssetPreview(facts.assetId))
      .resolves.toEqual({ ok: false, code: 'ASSET_NOT_FOUND' });
  });

  it.each([
    ['an unrelated Draft base field', `
      update workshop_authoring_drafts
      set content_envelope = jsonb_set(content_envelope, '{data,readme}', '42'::jsonb)
      where draft_id = $1
    `, [ids.draft]],
    ['the rest of the frozen submission', `
      update workshop_validation_runs
      set submission_candidate_envelope = jsonb_set(
        submission_candidate_envelope, '{data,package,displayName}', '42'::jsonb
      ) where validation_run_id = $1
    `, [ids.validationRun]],
    ['the plan\'s approval catalog', `
      update workshop_release_publications
      set input_envelope = jsonb_set(input_envelope, '{data,approvalCatalog,data}', '{}'::jsonb)
      where release_publication_id = $1
    `, [ids.publication]],
  ])('previews a published Draft image while %s is corrupt', async (_case, corruption, parameters) => {
    const { facts } = await publishFixtureRelease();
    // Stored hashes are left stale: the preview neither hashes nor parses this data.
    await withReplicaFixtureWrites(testDatabase.database, () => (
      testDatabase.database.query(corruption, parameters)
    ));

    await expect(readDraftAssetPreview(facts.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        store: 'public',
        blobId: facts.metadata.blobId,
        sha256: facts.metadata.sha256,
        byteLength: facts.metadata.byteLength,
      },
    });
  });

  it('previews a published Draft image without transferring its frozen plan or submission whole', async () => {
    const { facts } = await publishFixtureRelease();
    const queries: QueryLogEntry[] = [];

    await expect(readDraftAssetPreview(facts.assetId, (operation) => (
      inLoggedTransaction(testDatabase.database, queries, operation)
    ))).resolves.toMatchObject({
      ok: true,
      value: { store: 'public', blobId: facts.metadata.blobId },
    });
    expectEnvelopeColumnsAreProjected(queries, ['input_envelope', 'submission_candidate_envelope']);
  });

  it.each([
    ['is in an unknown envelope version', () => `jsonb_set(
      submission_candidate_envelope, '{schemaVersion}', '5'::jsonb
    )`],
    ['names another blob than its source', (assetId: string) => `jsonb_set(
      submission_candidate_envelope, '{data,assets,${assetId},blobId}', '"sha256:${'f'.repeat(64)}"'::jsonb
    )`],
    ['is missing', (assetId: string) => `submission_candidate_envelope #- '{data,assets,${assetId}}'`],
  ])('does not preview a published Draft image whose frozen entry %s', async (_case, tampered) => {
    const { facts } = await publishFixtureRelease();
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = ${tampered(facts.assetId)}
      where validation_run_id = $1
    `, [ids.validationRun]));

    await expect(readDraftAssetPreview(facts.assetId))
      .resolves.toEqual({ ok: false, code: 'ASSET_NOT_FOUND' });
  });

  it.each([
    ['the MOD owner is banned', () => testDatabase.database.query(`
      update workshop_publisher_profiles
      set status = 'banned', updated_at = statement_timestamp()
      where profile_id = $1
    `, [ids.profile])],
    ['a dependency package is withdrawn', () => testDatabase.database.query(`
      update workshop_packages
      set deleted_at = statement_timestamp(),
        deleted_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp(),
        updated_at = statement_timestamp()
      where package_record_id = $1
    `, [relationTargetPackageRecordId, ids.profile])],
  ])('blocks Registry preparation after %s', async (_change, change) => {
    const fixture = await prepareCurrentEligibilityFixture();
    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: true,
      value: { state: 'eligible' },
    });

    await change();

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
    const eligibilityChanged = new Error('Publication eligibility changed before Registry seal');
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
      if (!eligibility.ok) throw eligibilityChanged;
      await registry.persistence.recordSnapshotReady(transaction, {
        requestId: registry.requestId,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
    })).rejects.toBe(eligibilityChanged);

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
    const postSealFailure = new Error('injected post-seal transaction failure');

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
        requestId: registry.requestId,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
      throw postSealFailure;
    })).rejects.toBe(postSealFailure);

    await expect(inTransaction((transaction) => registry.persistence.readSnapshot(
      transaction,
      registryFixture.snapshot,
    ))).resolves.toMatchObject({
      status: 'building',
      descriptor: null,
    });
  });

  const submissionCause = new TypeError('Frozen submission schema is not supported');
  it.each([
    {
      // The ledger readback after the read: the post-CAS inventory check decodes it.
      source: 'object',
      corrupt: () => withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
        update workshop_release_publication_objects set url = 'invalid-object-url'
        where release_publication_id = $1
      `, [ids.publication])),
      act: (
        persistence: ReturnType<typeof createDrizzleWorkshopPublicationPersistence>,
        transaction: WorkshopDatabaseTransaction,
        record: MaterializeReleaseRecord,
      ) => persistence.finalizeReleasePostCas(transaction, record, async () => null),
    },
    {
      // A reader rejecting a formerly supported frozen submission: the post-CAS
      // transaction's readFinalization is now the submission's only reader.
      source: 'submission',
      corrupt: async () => {
        vi.spyOn(submissionContentCodec.decodedSchema, 'parse').mockImplementationOnce(() => {
          throw submissionCause;
        });
      },
      act: async (
        persistence: ReturnType<typeof createDrizzleWorkshopPublicationPersistence>,
        transaction: WorkshopDatabaseTransaction,
        record: MaterializeReleaseRecord,
      ) => {
        const read = await persistence.readFinalization(transaction, record.fence);
        if (!read.ok) return read;
        return await persistence.finalizeReleasePostCas(
          transaction,
          { ...record, finalization: read.value },
          async () => null,
        );
      },
    },
  ] as const)(
    'retains finalization $source decode causes and the non-retryable integrity boundary',
    async ({ source, corrupt, act }) => {
      const services = createStepService(registryPublicationHandoff);
      const persistence = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
      const fence = initialPublicationAddress();
      await services.registerAndClaimAttempt(fence);
      await services.buildAndPublishArtifact(fence);
      await publishPreparedAssets(services, fence);
      const record = await inTransaction(async (transaction) => {
        const read = unwrapPublicationPersistenceResult(await persistence.readFinalization(transaction, fence));
        const lock = unwrapPublicationPersistenceResult(await persistence.lockFinalization(transaction, fence, read));
        return { fence, finalization: read, publishedAt: lock.publishedAt };
      });
      await corrupt();
      const ownerError = await inTransaction(async (transaction) => {
        const result = await act(persistence, transaction, record);
        expect(result).toMatchObject({ ok: false, code: 'data_integrity', cause: expect.any(Error) });
        return unwrapPublicationPersistenceResult<unknown>(result);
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

  it('settles only an unchanged terminal candidate and fences the previous attempt after retry', async () => {
    const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction, registryPublicationHandoff);
    const [pending] = await recovery.listUnsettled();
    assert(pending);
    expect(pending).toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      attemptStatus: 'pending',
    });

    const fence = initialPublicationAddress();
    const service = createStepService(registryPublicationHandoff);
    await expect(service.registerAndClaimAttempt(fence)).resolves.toEqual({ status: 'acquired' });
    await expect(recovery.settleTerminal(pending)).resolves.toBe('stale');
    await expect(service.recordExecutionFailure({
      address: fence,
      phase: 'register_attempt',
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'An earlier claim invocation failed',
      },
    })).rejects.toMatchObject({ code: 'PUBLICATION_FENCE_LOST' });
    const retry = () => inTransaction(transaction => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ));
    await expect(retry()).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });

    const [running] = await recovery.listUnsettled();
    assert(running);
    expect(running).toEqual({ ...fence, attemptStatus: 'running' });
    await expect(recovery.settleTerminal(running)).resolves.toBe('settled');
    await expect(recovery.settleTerminal(running)).resolves.toBe('stale');
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed',
      canRetry: true,
      attempts: [{ status: 'failed', failure: {
        data: { code: 'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED' },
      } }],
    });

    await retry();
    const retryFence = { ...fence, attemptId: ids.retryAttempt };
    await expect(service.registerAndClaimAttempt(retryFence)).resolves.toEqual({ status: 'acquired' });
    await expect(service.registerAndClaimAttempt(fence)).resolves.toEqual({
      status: 'terminal', publicationStatus: 'terminated',
    });
    await expect(service.buildAndPublishArtifact(fence)).rejects.toMatchObject({
      failure: { code: 'PUBLICATION_FENCE_LOST' },
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
      canRetry: false,
      attempts: [{ status: 'failed' }, { status: 'running' }],
    });
  });

  it('leaves a Registry handoff committed after the terminal scan for the Queue to settle', async () => {
    const publication = await prepareCurrentEligibilityFixture();
    const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction, registryPublicationHandoff);
    const [running] = await recovery.listUnsettled();
    assert(running);
    await prepareRegistryRequestFixture();
    await expect(recovery.listUnsettled()).resolves.toEqual([]);
    await expect(recovery.settleTerminal(running)).resolves.toBe('handed_off');
    await expect(createStepService(registryPublicationHandoff).recordExecutionFailure({
      address: publication.fence,
      phase: 'build_artifact',
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'An earlier build invocation failed',
      },
    })).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
      canRetry: false,
    });
    await expect(inTransaction(transaction => publication.persistence.readRegistryHandoffFence(
      transaction, publication.fence,
    ))).resolves.toMatchObject({ ok: true, value: publication.fence });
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
        return { actor: requestActor, result: decision.value };
      },
    };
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

  it('starts a committed retry after a failed start and does not restart its replay', async () => {
    await settleUnstartedPublication();


    await expect(retryAs()).resolves.toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      changed: true,
    });
    expect(startWorkflow.mock.calls.map(([work]) => work)).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
    await createStepService(registryPublicationHandoff).registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    });
    const started = await readPublicationStatus(ids.publication);
    expect(started.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ status: 'running' });

    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(startWorkflow).toHaveBeenCalledTimes(1);
  });

  it('keeps a committed retry recoverable when its workflow start outcome is unknown', async () => {
    await settleUnstartedPublication();
    startWorkflow.mockRejectedValueOnce(new Error('Workflow create response was lost'));

    await expect(retryAs()).rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    const committed = await readPublicationStatus(ids.publication);
    expect(committed).toMatchObject({ status: 'pending', attemptCount: 2 });
    expect(committed.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ status: 'pending' });


    startWorkflow.mockClear();
    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(startWorkflow.mock.calls.map(([work]) => work)).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
  });

  it('does not let a replayed approval start a newer retry attempt', async () => {
    await settleUnstartedPublication();
    await inTransaction(transaction => registerWorkshopPublicationManualRetry(actor, transaction, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.retryAttempt,
    }));

    await startCommittedPublicationWorkflow({ releasePublicationId: ids.publication, attemptId: null });
    expect(startWorkflow).not.toHaveBeenCalled();
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      attempts: [
        { attemptId: ids.initialAttempt, status: 'failed' },
        { attemptId: ids.retryAttempt, status: 'pending' },
      ],
    });
  });

  it('rejects a publisher without review capability before registering or starting', async () => {
    await settleUnstartedPublication();


    await expect(retryAs({ ...actor, roles: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(startWorkflow).not.toHaveBeenCalled();
    expect((await readPublicationStatus(ids.publication)).attempts).toHaveLength(1);
  });
});
import { readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';

describe('Workshop publication private quota', () => {
  it('takes released Regex and script objects out of the author quota once', async () => {
    const { facts } = await publishFixtureRelease();

    await expect(readEntryContentRetention()).resolves.toMatchObject([{
      unretained_count: 0,
      private_usage_bytes: facts.metadata.byteLength,
    }]);
    await expect(inTransaction((transaction) => (
      readAuthoringDashboardPage(transaction, actor, DEFAULT_AUTHORING_DASHBOARD_QUERY)
    ))).resolves.toMatchObject({
      usage: {
        unpublishedPrivateBlobBytes: facts.metadata.byteLength,
        privateBlobUsedBytes: facts.metadata.byteLength,
      },
    });
  });

  it('lets only a formal release take over a Regex/script object, once', async () => {
    const retainEntryContent = (assignment: string) => testDatabase.database.query(`
      update workshop_private_image_objects
      set release_retained_at = ${assignment}
      where resource_kind <> 'image'
    `);
    await expect(retainEntryContent('now()')).rejects.toMatchObject({ code: '23514' });

    await publishFixtureRelease();
    await expect(retainEntryContent(`release_retained_at + interval '1 second'`))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('charges nothing again when GC collects a release-retained object', async () => {
    const { facts } = await publishFixtureRelease();
    const { rows: [collected] } = await testDatabase.database.query<{ private_object_id: string }>(`
      select private_object_id
      from workshop_private_image_objects
      where resource_kind <> 'image'
      order by private_object_id
      limit 1
    `);
    assert(collected);
    // As package deletion leaves it: unreferenced and handed to GC.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      for (const table of [
        'workshop_release_entry_content_references',
        'workshop_submission_entry_content_references',
        'workshop_validation_snapshot_entry_content_references',
        'workshop_draft_entry_content_references',
      ]) {
        await testDatabase.database.query(
          `delete from ${table} where private_object_id = $1`,
          [collected.private_object_id],
        );
      }
      await testDatabase.database.query(`
        update workshop_private_image_objects
        set state = 'pending_delete', reference_count = 0, mutable_reference_count = 0,
          unreferenced_at = now(), pending_delete_at = now(), updated_at = now()
        where private_object_id = $1
      `, [collected.private_object_id]);
    });

    await expect(collectPrivateObject(collected.private_object_id))
      .resolves.toEqual({ status: 'completed' });
    await expect(readEntryContentRetention()).resolves.toMatchObject([{
      private_usage_bytes: facts.metadata.byteLength,
    }]);
  });

  it('releases a rejected Submission image owner once its revision publishes the same image', async () => {
    const { facts, rejected } = await publishFixtureRelease('same');
    assert(rejected);

    await expect(readPrivateImageRetention(rejected.submissionId, ids.privateObject)).resolves.toEqual([{
      reference_count: 0,
      state: 'pending_delete',
      private_usage_bytes: facts.metadata.byteLength,
      gc_outbox_count: 1,
    }]);
  });

  it('serves a rejected Submission image from the release of its revision', async () => {
    const { facts, rejected } = await publishFixtureRelease('same');
    assert(rejected);

    await expect(readSubmissionImage(rejected.submissionId, facts.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        submissionId: rejected.submissionId,
        source: {
          kind: 'release_asset',
          access: 'public',
          releaseId: ids.plannedRelease,
          sha256: facts.metadata.sha256,
        },
      },
    });
    await expect(readDraftAssetPreview(facts.assetId, inTransaction, rejected.draftId)).resolves.toMatchObject({
      ok: true,
      value: { store: 'public', sha256: facts.metadata.sha256 },
    });
    await expect(inTransaction((transaction) => (
      readAuthoringAssets(transaction, actor, rejected.draftId)
    ))).resolves.toMatchObject({
      assets: [{ assetId: facts.assetId, byteLength: facts.metadata.byteLength }],
    });
  });

  it('settles a released rejected image charge exactly once', async () => {
    const { facts, rejected } = await publishFixtureRelease('same');
    assert(rejected);

    await expect(collectPrivateObject(ids.privateObject)).resolves.toEqual({ status: 'completed' });
    await expect(collectPrivateObject(ids.privateObject)).resolves.toEqual({ status: 'terminal' });
    await expect(readPrivateImageRetention(rejected.submissionId, ids.privateObject)).resolves.toEqual([{
      reference_count: 0,
      state: 'deleted',
      private_usage_bytes: 0,
      gc_outbox_count: 1,
    }]);
    await expect(readSubmissionImage(rejected.submissionId, facts.assetId)).resolves.toMatchObject({
      ok: true,
      value: { source: { kind: 'release_asset' } },
    });
  });

  it('keeps the image a revision replaced under the same asset ID', async () => {
    const { facts, rejected } = await publishFixtureRelease('changed');
    assert(rejected);

    await expect(readPrivateImageRetention(rejected.submissionId, rejected.privateObjectId)).resolves.toEqual([{
      reference_count: 1,
      state: 'active',
      private_usage_bytes: facts.metadata.byteLength + rejected.metadata.byteLength,
      gc_outbox_count: 0,
    }]);
    await expect(readSubmissionImage(rejected.submissionId, facts.assetId)).resolves.toMatchObject({
      ok: true,
      value: {
        source: {
          access: 'private',
          privateObjectId: rejected.privateObjectId,
          sha256: rejected.metadata.sha256,
        },
      },
    });
    await expect(testDatabase.database.query(`
      delete from workshop_submission_private_image_references
      where submission_id = $1
    `, [rejected.submissionId])).rejects.toMatchObject({ code: '23514' });
  });

  it('refuses to release a rejected Submission image before its revision publishes', async () => {
    const facts = await seedPublicationAsset();
    const rejected = await seedRejectedRevisionSource(facts, 'same');

    await expect(testDatabase.database.query(`
      delete from workshop_submission_private_image_references
      where submission_id = $1
    `, [rejected.submissionId])).rejects.toMatchObject({ code: '23514' });
  });
});

describe('Workshop private quota reconciliation', () => {
  it('reconciles a release finalized before the fix, and a retry changes nothing', async () => {
    const { facts, rejected } = await publishFixtureRelease('same');
    assert(rejected);
    // What finalization left before the fix: credit withheld, rejected owner kept.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_private_image_objects
        set release_retained_at = null
        where resource_kind <> 'image'
      `);
      await testDatabase.database.query(`
        update workshop_profile_usage
        set unpublished_private_blob_bytes = unpublished_private_blob_bytes + $2
        where profile_id = $1
      `, [ids.profile, fixtureEntryContentBytes()]);
      await testDatabase.database.query(`
        delete from workshop_cleanup_outbox
        where topic = 'asset_gc' and aggregate_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        update workshop_private_image_objects
        set state = 'active', pending_delete_at = null, reference_count = 1, unreferenced_at = null
        where private_object_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        insert into workshop_submission_private_image_references (
          submission_id, asset_id, private_object_id, blob_id
        ) values ($1, $2, $3, $4)
      `, [rejected.submissionId, ids.asset, ids.privateObject, facts.metadata.blobId]);
    });
    const reconciled = [{
      reference_count: 0,
      state: 'pending_delete',
      private_usage_bytes: facts.metadata.byteLength,
      gc_outbox_count: 1,
    }];

    await applyReleaseRetentionBackfill();
    await expect(readPrivateImageRetention(rejected.submissionId, ids.privateObject))
      .resolves.toEqual(reconciled);
    await expect(readEntryContentRetention()).resolves.toMatchObject([{ unretained_count: 0 }]);
    await applyReleaseRetentionBackfill();
    await expect(readPrivateImageRetention(rejected.submissionId, ids.privateObject))
      .resolves.toEqual(reconciled);
  });

  it('keeps unpublished Regex and script objects charged', async () => {
    await applyReleaseRetentionBackfill();

    await expect(readEntryContentRetention()).resolves.toMatchObject([{
      retained_count: 0,
      private_usage_bytes: fixtureEntryContentBytes(),
    }]);
  });

  it('keeps the image a revision replaced', async () => {
    const { rejected } = await publishFixtureRelease('changed');
    assert(rejected);

    await applyReleaseRetentionBackfill();
    await expect(readPrivateImageRetention(rejected.submissionId, rejected.privateObjectId))
      .resolves.toMatchObject([{ reference_count: 1, state: 'active', gc_outbox_count: 0 }]);
  });
});
