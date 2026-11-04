import { createDrizzlePublicationWorkflowDispatchPersistence } from '@daoyuan/publication/server/workflow-dispatch-persistence';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/pglite';
import { eq, sql } from 'drizzle-orm';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  privateStoreIdentityForEnvironment,
  type PublicationObjectDescriptor,
} from '@daoyuan/publication/domain';
import { submissionContentCodec, submissionContentEnvelopeSchemaV1 } from '@daoyuan/domain/submission/content';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import {
  classifyPublicationFailure,
  createDrizzleWorkshopPublicationPersistence,
  projectPackageRelease,
  publicationCanonicalIdentity,
  type SealPublicationBuildRecord,
} from '@daoyuan/publication/server';
import {
  projectWorkshopPublicationError,
  unwrapPublicationPersistenceResult,
} from '@daoyuan/publication/server/publication-error';
import { createPublicationAdministrationReads } from '@daoyuan/publication/server/administration-read';
import { registerWorkshopPublicationManualRetry } from '@daoyuan/publication/server/manual-retry';
import { createWorkshopPublicationRecoveryService } from './expired-workflow-recovery';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import * as databaseSchema from '@daoyuan/database/workshop/schema';
import {
  testDatabase,
  fixtureEntryContentBytes,
  seedPublicationAsset,
  createStepService,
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
  buildPlan,
  publicOrigin,
  canonicalHash,
  canonicalBytes,
  readPublicationOperations,
  buildPlanEnvelope,
  draft,
  relationTargetPackageRecordId,
  seedPackageRelationPublication,
  relationTargetPackageId,
  actor,
  submissionEnvelope,
  sourceLineage,
  buildPlanHash,
  publicationAssetFacts,
  openPublicationDatabase,
  closePublicationDatabase,
} from '@daoyuan/publication/testing/persistence-fixture';

function nextMillisecond(value: Date | string): Date {
  const timestamp = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError('Expected a valid fixture timestamp');
  return new Date(timestamp + 1);
}

async function sealPublicationAssetLedger(
  facts: Awaited<ReturnType<typeof publicationAssetFacts>>,
  fence: Readonly<{
    attemptId: string;
    generation: number;
    workflowRunId: string;
  }>,
): Promise<void> {
  const services = createStepService(
    [ids.assetObject, ids.artifactObject, ids.build],
    { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
  );
  await services.buildAndPublishArtifact({
    releasePublicationId: ids.publication,
    ...fence,
  });
}

/**
 * A restored PGlite data directory resumes its sequences after their pre-logged
 * window, so advance the revision once first to make later deltas exact.
 */
async function settleTrustedCatalogRevisionSequence(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      update workshop_trusted_catalog_identity
      set revision = nextval('workshop_trusted_catalog_revision_seq')
    `);
  });
}

async function readTrustedCatalogRevision(): Promise<bigint> {
  const result = await testDatabase.database.query<{ revision: string }>(
    'select revision::text from workshop_trusted_catalog_identity',
  );
  return BigInt(result.rows[0]!.revision);
}

async function readSealedInventoryCounts() {
  const result = await testDatabase.database.query<{
    objects: number;
    builds: number;
    sealed: boolean;
  }>(`
    select (select count(*)::int from workshop_release_publication_objects
      where release_publication_id = $1) objects,
      (select count(*)::int from workshop_publication_builds
      where release_publication_id = $1) builds,
      (select object_plan_sealed_at is not null from workshop_release_publications
      where release_publication_id = $1) sealed
  `, [ids.publication]);
  return result.rows[0];
}

async function readUnpublishedQuotaState() {
  const state = await testDatabase.database.query<{
    unpublished_content_bytes: number;
    unpublished_private_blob_bytes: number;
    allocation_count: number;
    private_allocation_count: number;
    private_object_quota_released: boolean | null;
  }>(`
    select usage.unpublished_content_bytes::int unpublished_content_bytes,
      usage.unpublished_private_blob_bytes::int unpublished_private_blob_bytes,
      (
        select count(*)::int
        from workshop_unpublished_quota_allocations allocation
        where allocation.package_record_id = $2
      ) allocation_count,
      (
        select count(*)::int
        from workshop_unpublished_private_image_allocations allocation
        where allocation.package_record_id = $2
      ) private_allocation_count,
      (
        select object.quota_released_at is not null
        from workshop_private_image_objects object
        where object.private_object_id = $3
      ) private_object_quota_released
    from workshop_profile_usage usage
    where usage.profile_id = $1
  `, [ids.profile, ids.packageRecord, ids.privateObject]);
  return state.rows[0];
}

beforeEach(openPublicationDatabase);
afterEach(closePublicationDatabase);

describe('Drizzle Publication persistence', () => {
  it.each([
    { operation: 'readPlanning', relation: 'workshop_submission_lineage' },
    { operation: 'readSealedBuild', relation: 'workshop_publication_builds' },
    { operation: 'listAssetTasks', relation: 'workshop_submission_lineage' },
    { operation: 'listAssetTasks', relation: 'workshop_private_image_objects' },
    { operation: 'readFinalization', relation: 'workshop_submission_lineage' },
  ] as const)('keeps a failed $operation database read retryable ($relation)', async ({
    operation,
    relation,
  }) => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-read-failure'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await services.buildAndPublishArtifact(fence);
    if (operation === 'readFinalization') await publishPreparedAssets(services, fence);

    // Inject a connection failure at the SQL execution boundary, after earlier
    // reads have succeeded, without replacing the persistence implementation.
    const unavailable = new Error('Database connection temporarily unavailable');
    const unavailableDatabase = drizzle(testDatabase.database, {
      schema: databaseSchema,
      logger: { logQuery(query) {
        if (query.startsWith('select ') && query.includes(`"${relation}"`)) {
          throw unavailable;
        }
      } },
    }) as unknown as WorkshopDatabase;
    const error = await unavailableDatabase.transaction(async transaction => (
      await persistence[operation](transaction, fence)
    )).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(classifyPublicationFailure('finalization', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
    });
    await expect(inTransaction(async transaction => await persistence[operation](transaction, fence)))
      .resolves.toMatchObject({ ok: true });
  });

  it('rolls back a build seal after failed inventory readback and permits retry', async () => {
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const unavailable = new Error('Database connection temporarily unavailable');
    let inventoryReads = 0;
    const unavailableDatabase = drizzle(testDatabase.database, {
      schema: databaseSchema,
      logger: { logQuery(query) {
        if (query.startsWith('select ')
          && query.includes('"workshop_release_publication_object_lineage"')
          && ++inventoryReads === 2) {
          throw unavailable;
        }
      } },
    }) as unknown as WorkshopDatabase;
    const services = createStepService(
      [ids.artifactObject, ids.build, ids.artifactObject, ids.build],
      undefined,
      undefined,
      undefined,
      operation => unavailableDatabase.transaction(operation),
    );
    const fence = { ...initialPublicationAddress('publication-integration-seal-readback-failure'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const error = await services.buildAndPublishArtifact(fence).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(classifyPublicationFailure('artifact_build', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    await expect(inTransaction(transaction => persistence.readSealedBuild(transaction, fence)))
      .resolves.toEqual({ ok: true, value: null });
    await expect(testDatabase.database.query(`
      select (select count(*)::int from workshop_publication_builds
        where release_publication_id = $1) builds,
        (select count(*)::int from workshop_release_publication_objects
        where release_publication_id = $1) objects
    `, [ids.publication])).resolves.toMatchObject({ rows: [{ builds: 0, objects: 0 }] });

    await services.buildAndPublishArtifact(fence);
    await expect(inTransaction(transaction => persistence.readSealedBuild(transaction, fence)))
      .resolves.toMatchObject({
        ok: true,
        value: { artifact: { status: 'verified' } },
      });
  });

  it.each([
    { images: 0 },
    { images: 100 },
  ])('seals a $images-image inventory with one guarded multi-row write', async ({ images }) => {
    const captured = await captureZeroImageSealRecord(`publication-integration-batched-seal-${images}`);
    if (images > 0) await seedMaximumInventoryAssetIdentities();
    const record = images === 0 ? captured : withMaximumAssetInventory(captured);
    expect(record.objects).toHaveLength(images + 1);
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const plan = record.build.data.buildPlan.data;

    await settleTrustedCatalogRevisionSequence();
    const revisionBefore = await readTrustedCatalogRevision();
    const statements: QueryLogEntry[] = [];
    const sealed = await inLoggedTransaction(testDatabase.database, statements, (transaction) => (
      persistence.sealBuild(transaction, record)
    ));
    if (!sealed.ok) throw new Error(`Expected a sealed build: ${sealed.code}`);
    // The statement-level trusted-catalog trigger fires once for the whole
    // inventory instead of once per object.
    expect(await readTrustedCatalogRevision() - revisionBefore).toBe(1n);
    expect(statements.filter(({ query }) => (
      query.startsWith('insert into "workshop_release_publication_objects"')
    ))).toHaveLength(1);

    const ledger = [...sealed.value.assets, sealed.value.artifact]
      .sort((left, right) => left.ordinal - right.ordinal);
    expect(ledger.map(({ objectId, ordinal, pathname, object }) => ({
      objectId, ordinal, pathname, object,
    }))).toEqual(record.objects);
    for (const object of ledger) {
      const artifact = object.object.kind === 'artifact';
      expect(object).toMatchObject({
        releasePublicationId: ids.publication,
        buildPlanHash: record.build.data.buildPlanHash,
        objectInventoryHash: record.objectInventoryHash,
        owner: { packageRecordId: ids.packageRecord, packageId, version: plan.sourceLineage.version },
        environment: plan.environment,
        store: artifact ? 'private' : 'public',
        storeIdentity: artifact
          ? privateStoreIdentityForEnvironment(plan.environment)
          : plan.publicStoreIdentity,
        publicOrigin: plan.publicOrigin,
        status: 'planned',
        writtenAt: null,
        verifiedAt: null,
        updatedAt: object.createdAt,
      });
    }
    await expect(testDatabase.database.query(`
      select count(*)::int objects,
        count(*) filter (where updated_by_attempt_id = $2
          and updated_by_generation = 1
          and updated_by_workflow_run_id = $3)::int fenced
      from workshop_release_publication_objects
      where release_publication_id = $1
    `, [ids.publication, record.fence.attemptId, record.fence.workflowRunId])).resolves.toMatchObject({
      rows: [{ objects: images + 1, fenced: images + 1 }],
    });
    await expect(inTransaction((transaction) => persistence.readSealedBuild(transaction, record.fence)))
      .resolves.toEqual(sealed);

    // An exact replay returns the stored identity without writing the inventory again.
    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, record)))
      .resolves.toEqual(sealed);
    expect(await readTrustedCatalogRevision() - revisionBefore).toBe(1n);
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: images + 1,
      builds: 1,
      sealed: true,
    });
  });

  it('rolls back a failed maximum-image seal completely and permits retry', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-batched-seal-rollback'),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    // The last image repeats the first image's bytes under its own asset
    // identity; the ledger's per-publication uniqueness rejects it mid-statement.
    const [first] = record.objects;
    const conflicting: SealPublicationBuildRecord = {
      ...record,
      objects: record.objects.map((object, index) => (
        index === 99 && object.object.kind === 'asset' && first?.object.kind === 'asset'
          ? {
              ...object,
              pathname: first.pathname,
              object: { ...first.object, assetId: object.object.assetId },
            }
          : object
      )),
    };
    const revisionBefore = await readTrustedCatalogRevision();
    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, conflicting)))
      .rejects.toBeInstanceOf(Error);
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: 0,
      builds: 0,
      sealed: false,
    });
    expect(await readTrustedCatalogRevision()).toBe(revisionBefore);

    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, record)))
      .resolves.toMatchObject({ ok: true });
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: 101,
      builds: 1,
      sealed: true,
    });
  });

  it('applies the publication-object row guard to every row of a multi-row insert', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-batched-seal-guard'),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const rollback = new Error('Discard the sealed inventory after reading its rows');
    let rows: Record<string, unknown>[] = [];
    await expect(inTransaction(async (transaction) => {
      const sealed = await persistence.sealBuild(transaction, record);
      if (!sealed.ok) throw new Error(`Expected a sealed build: ${sealed.code}`);
      const result = await transaction.execute<{ objects: Record<string, unknown>[] }>(sql`
        select coalesce(jsonb_agg(to_jsonb(object) order by ordinal), '[]'::jsonb) objects
        from workshop_release_publication_objects object
        where release_publication_id = ${ids.publication}
      `);
      rows = result.rows[0]!.objects;
      throw rollback;
    })).rejects.toBe(rollback);
    expect(rows).toHaveLength(101);
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0, sealed: false });

    const insertRows = (value: readonly Record<string, unknown>[]) => testDatabase.database.query(`
      insert into workshop_release_publication_objects
      select * from jsonb_populate_recordset(
        null::workshop_release_publication_objects, $1::jsonb
      )
    `, [JSON.stringify(value)]);
    const withLastRow = (patch: Record<string, unknown>) => rows.map((row, index) => (
      index === rows.length - 1 ? { ...row, ...patch } : row
    ));
    // Only the final row carries a stale generation fence.
    await expect(insertRows(withLastRow({ updated_by_generation: 2 })))
      .rejects.toMatchObject({ code: '23514' });
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0 });
    // Only the final row claims a provider-written status before sealing.
    await expect(insertRows(withLastRow({ status: 'written' })))
      .rejects.toMatchObject({ code: '23514' });
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0 });

    await insertRows(rows);
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 101 });
  });

  it('continues to reject corrupted frozen Submission content', async () => {
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-integration-corrupt-submission'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(
          submission_candidate_envelope, '{data,summary}', '"Corrupted content"'::jsonb
        )
        where validation_run_id = $1
      `, [ids.validationRun]);
    });
    await expect(inTransaction(transaction => (
      createDrizzleWorkshopPublicationPersistence().readPlanning(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('resolves mixed frozen asset sources by their exact release and asset pair', async () => {
    const facts = await seedPublicationAsset();
    const inherited: {
      releaseId: string; assetId: string; objectId: string;
      publicationId: string; version: string; etag: string;
    }[] = [];
    for (const [index, seed] of [0x330, 0x350].entries()) {
      inherited.push({
        releaseId: await seedRelationTargetRelease(`0.${index + 1}.0`, seed),
        assetId: publicationFixtureUuid(seed + 9),
        objectId: publicationFixtureUuid(seed + 10),
        publicationId: publicationFixtureUuid(seed + 1),
        version: `0.${index + 1}.0`,
        etag: `inherited-source-${index}`,
      });
    }
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await inTransaction(async transaction => {
        for (const source of inherited) {
          await transaction.update(databaseSchema.workshopPackageReleases)
            .set({ packageRecordId: ids.packageRecord })
            .where(eq(databaseSchema.workshopPackageReleases.releaseId, source.releaseId));
          const pathname = buildReleaseImageBlobPathname({
            packageRecordId: ids.packageRecord, version: source.version,
            sha256: facts.metadata.sha256,
          });
          const timestamp = new Date('2026-07-19T00:00:00Z');
          await transaction.insert(databaseSchema.workshopReleasePublicationObjects).values({
            objectId: source.objectId, releasePublicationId: source.publicationId,
            ordinal: 0, buildPlanHash: 'a'.repeat(64), objectInventoryHash: 'b'.repeat(64),
            packageRecordId: ids.packageRecord, version: source.version,
            kind: 'asset', assetId: source.assetId, environment: 'preview',
            store: 'public', storeIdentity: buildPlan.publicStoreIdentity, publicOrigin,
            pathname, blobId: facts.metadata.blobId, sha256: facts.metadata.sha256,
            byteLength: facts.metadata.byteLength, normalizerVersion: facts.metadata.normalizerVersion,
            mimeType: facts.metadata.mimeType, width: facts.metadata.width,
            height: facts.metadata.height, blurDataUrl: facts.metadata.blurDataURL,
            status: 'verified', url: `${publicOrigin}/${pathname}`,
            downloadUrl: getDownloadUrl(`${publicOrigin}/${pathname}`), etag: source.etag,
            contentType: 'image/webp', updatedByAttemptId: ids.initialAttempt,
            updatedByGeneration: 1, updatedByWorkflowRunId: 'historical-publication',
            createdAt: timestamp, writtenAt: timestamp, verifiedAt: timestamp, updatedAt: timestamp,
          });
          await transaction.insert(databaseSchema.workshopPackageReleaseAssets).values({
            releaseId: source.releaseId, packageRecordId: ids.packageRecord,
            assetId: source.assetId, objectId: source.objectId,
            label: 'Inherited image', virtualPath: `assets/${source.assetId}.webp`,
          });
        }
      });
    });
    const mixedContent = submissionContentCodec.encode({
      ...facts.submissionEnvelope.data,
      assets: {
        ...facts.submissionEnvelope.data.assets,
        ...Object.fromEntries(inherited.map(source => [`asset_${source.assetId}`, {
          label: 'Inherited image', path: `assets/${source.assetId}.webp`,
          blobId: facts.metadata.blobId,
          source: {
            kind: 'inherited_release', environment: 'preview', releaseId: source.releaseId,
            assetId: `asset_${source.assetId}`, ...facts.metadata,
          },
        }])),
      },
    });
    async function replaceSubmission(envelope: typeof mixedContent) {
      const hash = canonicalHash(envelope);
      const plan = { ...facts.buildPlanEnvelope, data: {
        ...facts.buildPlanEnvelope.data,
        sourceLineage: { ...facts.buildPlanEnvelope.data.sourceLineage, contentHash: hash },
      } };
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await inTransaction(async transaction => {
          await transaction.update(databaseSchema.workshopValidationRuns).set({
            submissionCandidateEnvelope: envelope, submissionContentHash: hash,
            submissionPayloadBytes: canonicalBytes(envelope),
          }).where(eq(databaseSchema.workshopValidationRuns.validationRunId, ids.validationRun));
          await transaction.update(databaseSchema.workshopSubmissions).set({ contentHash: hash })
            .where(eq(databaseSchema.workshopSubmissions.submissionId, ids.submission));
          await transaction.update(databaseSchema.workshopReleasePublications).set({
            inputEnvelope: plan, inputHash: canonicalHash(plan),
          }).where(eq(databaseSchema.workshopReleasePublications.releasePublicationId, ids.publication));
        });
      });
    }
    await replaceSubmission(mixedContent);
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-integration-mixed-sources'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const planning = () => inTransaction(transaction => persistence.readPlanning(transaction, fence));
    await expect(planning()).resolves.toMatchObject({
      ok: true, value: { assets: expect.arrayContaining([
        expect.objectContaining({ assetId: facts.assetId, access: 'private', etag: 'publication-asset-source-etag' }),
        ...inherited.map(source => expect.objectContaining({
          assetId: `asset_${source.assetId}`, access: 'public', etag: source.etag,
        })),
      ]) },
    });

    // The same metadata in another release cannot satisfy the frozen pair.
    const displaced = structuredClone(mixedContent);
    const displacedSource = displaced.data.assets[`asset_${inherited[0]!.assetId}`]!.source;
    if (displacedSource.kind !== 'inherited_release') throw new Error('Expected inherited source');
    displacedSource.releaseId = inherited[1]!.releaseId;
    await replaceSubmission(displaced);
    await expect(planning()).resolves.toEqual({ ok: false, code: 'data_integrity' });
    await replaceSubmission(mixedContent);

    const invalidContent = structuredClone(mixedContent);
    invalidContent.data.entries = {};
    invalidContent.data.ordering.worldbookOrder = ['entry_missing'];
    await replaceSubmission(invalidContent);
    const invalidPlanning = await planning();
    expect(invalidPlanning).toMatchObject({
      ok: false, code: 'data_integrity', cause: { name: 'ZodError', issues: expect.any(Array) },
    });
    expect(() => unwrapPublicationPersistenceResult(invalidPlanning)).toThrow(
      expect.objectContaining({ cause: expect.any(Error) }),
    );
    await replaceSubmission(mixedContent);

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await inTransaction(transaction => transaction.delete(databaseSchema.workshopPackageReleaseAssets)
        .where(eq(databaseSchema.workshopPackageReleaseAssets.objectId, inherited[1]!.objectId)));
    });
    await expect(planning()).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('reads coherent publication state through pending, running and succeeded transitions', async () => {
    const readStatusSnapshot = (releasePublicationId: string) => createPublicationAdministrationReads(
      testDatabase.execute,
    ).readPublicationStatus(releasePublicationId, { environment: {} });
    const service = createStepService();
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'pending', attempts: [{ status: 'pending' }],
    });
    const workflowRunId = 'publication-status-snapshot';
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication, attemptId: ids.initialAttempt, workflowRunId,
    });
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'running', executable: false, attempts: [{ status: 'running' }],
    });
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(fence);
    await publishPreparedAssets(service, fence);
    const persistence = createDrizzleWorkshopPublicationPersistence();
    await inTransaction(async transaction => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(read.code);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(lock.code);
      const release = projectPackageRelease(read.value, lock.value.publishedAt);
      const finalized = await persistence.finalizeReleasePostCas(transaction, { fence, release }, async () => null);
      if (!finalized.ok) throw new Error(finalized.code);
    });
    await expect(createWorkshopPublicationRecoveryService(
      'preview', testDatabase.execute,
    ).settleExpiredPreRegistry()).resolves.toEqual([]);
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'succeeded', executable: false, releaseId: ids.plannedRelease,
      attempts: [{ status: 'succeeded' }],
    });
  });

  it('fails list and detail closed when the aggregate fences another attempt', async () => {
    const services = createStepService();
    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-integration-invalid-review-fence',
    })).resolves.toEqual({ status: 'acquired', generation: 1 });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set active_attempt_id = $2
        where release_publication_id = $1
      `, [ids.publication, ids.retryAttempt]);
    });

    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });

    const error = await createPublicationAdministrationReads(
      testDatabase.execute,
    ).readPublicationStatus(ids.publication, { environment: {} }).catch((cause: unknown) => cause);
    expect(error).toMatchObject({ cause: expect.any(TypeError) });
    expect(projectWorkshopPublicationError(error)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INPUT_INVALID',
      classification: 'source_integrity', retryable: false, phase: 'decode_status',
    });
  });

  it('fails closed when a canonical BuildPlan drifts from relational approval lineage', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence();
    const driftedEnvelope = {
      ...buildPlanEnvelope,
      data: {
        ...buildPlanEnvelope.data,
        sourceLineage: {
          ...buildPlanEnvelope.data.sourceLineage,
          approvalDecisionId: ids.retryAttempt,
        },
      },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb,
          input_hash = $3
        where release_publication_id = $1
      `, [
        ids.publication,
        JSON.stringify(driftedEnvelope),
        canonicalHash(driftedEnvelope),
      ]);
    });

    const result = await inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ));
    expect(result).toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });
    if (result.ok) throw new Error('Expected invalid publication lineage');
    expect(() => unwrapPublicationPersistenceResult(result)).toThrow(
      expect.objectContaining({ cause: result.cause }),
    );
  });

  it('enumerates and reads only unverified asset work by stable object identity', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-asset-work'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await sealPublicationAssetLedger(facts, fence);

    const readWork = () => inTransaction((transaction) => (
      persistence.listUnverifiedAssetObjectIds(transaction, fence)
    ));
    const readTask = () => inTransaction((transaction) => (
      persistence.listAssetTasks(transaction, fence, [ids.assetObject])
    ));
    await expect(readWork()).resolves.toEqual({
      ok: true,
      value: {
        assetObjectCount: 1,
        objectIds: [ids.assetObject],
      },
    });
    const planned = await readTask();
    expect(planned).toMatchObject({
      ok: true,
      value: [{
        ledger: {
          objectId: ids.assetObject,
          status: 'planned',
          object: {
            kind: 'asset',
            assetId: facts.assetId,
            sha256: facts.metadata.sha256,
          },
        },
        source: {
          assetId: facts.assetId,
          pathname: facts.sourcePathname,
          etag: 'publication-asset-source-etag',
        },
      }],
    });
    if (!planned.ok || planned.value[0] === undefined) {
      throw new TypeError('Publication asset task was not planned');
    }
    const destinationUrl = publicationObjectUrl(
      planned.value[0].ledger.publicOrigin,
      planned.value[0].ledger.pathname,
    );
    const destination = {
      store: 'public' as const,
      url: destinationUrl,
      downloadUrl: getDownloadUrl(destinationUrl),
      etag: 'publication-asset-destination-etag',
      contentType: 'image/webp' as const,
    };
    // A shipped executor may have committed written before its verification
    // transaction. Keep that persisted recovery state reachable to the new owner.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set status = 'written', url = $2, download_url = $3, etag = $4,
          content_type = $5, written_at = statement_timestamp(),
          updated_at = statement_timestamp(), updated_by_attempt_id = $6,
          updated_by_generation = $7, updated_by_workflow_run_id = $8
        where object_id = $1
      `, [ids.assetObject, destination.url, destination.downloadUrl, destination.etag,
        destination.contentType, fence.attemptId, fence.generation, fence.workflowRunId]);
    });
    await expect(readWork()).resolves.toMatchObject({
      ok: true,
      value: { objectIds: [ids.assetObject] },
    });
    await expect(readTask()).resolves.toMatchObject({
      ok: true,
      value: [{ ledger: { status: 'written' } }],
    });

    await expect(inTransaction((transaction) => persistence.recordPublishedObject(
      transaction,
      {
        fence,
        objectId: ids.assetObject,
        destination,
      },
    ))).resolves.toMatchObject({
      ok: true,
      value: { status: 'verified' },
    });
    await expect(readWork()).resolves.toEqual({
      ok: true,
      value: { assetObjectCount: 1, objectIds: [] },
    });
    await expect(readTask()).resolves.toEqual({ ok: true, value: [] });
  });

  it('commits both object ledger transitions atomically and keeps exact replay fenced', async () => {
    const facts = await seedPublicationAsset();
    const service = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-atomic-object'), generation: 1 };
    await service.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await sealPublicationAssetLedger(facts, fence);
    const tasks = await inTransaction(transaction => persistence.listAssetTasks(transaction, fence, [ids.assetObject]));
    if (!tasks.ok || !tasks.value[0]) throw new Error('Expected planned asset');
    const url = publicationObjectUrl(tasks.value[0].ledger.publicOrigin, tasks.value[0].ledger.pathname);
    const record = { fence, objectId: ids.assetObject, destination: {
      store: 'public' as const, url, downloadUrl: getDownloadUrl(url),
      etag: 'atomic-object-etag', contentType: 'image/webp' as const,
    } };
    const invalidDestination = await inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, destination: { ...record.destination, url: 'invalid-object-url' },
    }));
    expect(invalidDestination).toMatchObject({
      ok: false, code: 'object_conflict', cause: { name: 'ZodError', issues: expect.any(Array) },
    });
    expect(() => unwrapPublicationPersistenceResult(invalidDestination)).toThrow(
      expect.objectContaining({ cause: expect.any(Error) }),
    );
    await expect(inTransaction(async transaction => {
      unwrapPublicationPersistenceResult(await persistence.recordPublishedObject(transaction, record));
      throw new Error('Lost commit');
    })).rejects.toThrow('Lost commit');
    await expect(inTransaction(transaction => persistence.listAssetTasks(transaction, fence, [ids.assetObject])))
      .resolves.toMatchObject({ ok: true, value: [{ ledger: { status: 'planned', destination: null } }] });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified', destination: record.destination } });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified' } });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, destination: { ...record.destination, etag: 'displaced-etag' },
    }))).resolves.toMatchObject({ ok: false, code: 'object_conflict' });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, fence: { ...fence, generation: fence.generation + 1 },
    }))).resolves.toMatchObject({ ok: false, code: 'fence_lost' });
  });

  it('retains Submission private assets while publication is pending or failed', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const readRetention = () => testDatabase.database.query<{
      reference_count: number;
      object_reference_count: number;
      object_state: string;
      private_usage_bytes: number;
      private_allocation_count: number;
      gc_outbox_count: number;
    }>(`
      select (
          select count(*)::int
          from workshop_submission_private_image_references
          where submission_id = $1
        ) reference_count,
        object.reference_count object_reference_count,
        object.state object_state,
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
        ) gc_outbox_count
      from workshop_private_image_objects object
      inner join workshop_profile_usage usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $2
    `, [ids.submission, ids.privateObject]);
    const retained = [{
      reference_count: 1,
      object_reference_count: 1,
      object_state: 'active',
      private_usage_bytes: facts.metadata.byteLength + fixtureEntryContentBytes(),
      private_allocation_count: 1,
      gc_outbox_count: 0,
    }];
    await expect(readRetention()).resolves.toMatchObject({ rows: retained });

    const workflowRunId = 'publication-integration-private-owner-failed';
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.recordExecutionFailure({
      address: {
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        generation: 1,
        workflowRunId,
      },
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication failed before a trusted public release existed',
      },
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(readRetention()).resolves.toMatchObject({ rows: retained });
  });

  it('keeps the PostgreSQL release asset pathname CHECK in parity with the public builder', async () => {
    const facts = await seedPublicationAsset();
    const fence = { ...initialPublicationAddress('publication-pathname-parity'), generation: 1 };
    await expect(createStepService().registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await sealPublicationAssetLedger(facts, fence);
    const canonicalPathname = buildReleaseImageBlobPathname({
      packageRecordId: ids.packageRecord,
      version: draft.version,
      sha256: facts.metadata.sha256,
    });
    await expect(testDatabase.database.query<{ pathname: string }>(`
      select pathname
      from workshop_release_publication_objects
      where object_id = $1
    `, [ids.assetObject])).resolves.toMatchObject({
      rows: [{ pathname: canonicalPathname }],
    });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      for (const pathname of [
        canonicalPathname.replace(ids.packageRecord, relationTargetPackageRecordId),
        canonicalPathname.replace(`/releases/${draft.version}/`, '/releases/9.0.0/'),
        canonicalPathname.replace(facts.metadata.sha256, 'a'.repeat(64)),
      ]) {
        await expect(testDatabase.database.query(`
          update workshop_release_publication_objects
          set pathname = $2
          where object_id = $1
        `, [ids.assetObject, pathname])).rejects.toThrow(
          'workshop_release_publication_objects_pathname',
        );
      }
    });
  });

  it('materializes the exact release before atomically completing success state', async () => {
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const workflowRunId = 'publication-integration-run-registry-cas';
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    const record = { fence, release } as const;

    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      {
        fence,
        release: {
          ...release,
          artifact: { ...release.artifact, etag: 'different-immutable-etag' },
        },
      },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });

    await expect(inTransaction(transaction => persistence.finalizeReleasePostCas(
      transaction, record, async () => { throw new Error('Registry finalization failed'); },
    ))).rejects.toThrow('Registry finalization failed');
    expect((await testDatabase.database.query<{ count: number }>(
      'select count(*)::int count from workshop_package_releases where release_publication_id = $1',
      [ids.publication],
    )).rows).toEqual([{ count: 0 }]);

    await testDatabase.database.exec(`
      create function workshop_test_reject_attempt_success() returns trigger
      language plpgsql as $$
      begin
        raise exception 'injected attempt completion failure';
      end;
      $$;
      create trigger workshop_test_reject_attempt_success
      before update of status on workshop_publication_attempts
      for each row when (new.status = 'succeeded')
      execute function workshop_test_reject_attempt_success();
    `);
    await expect(inTransaction(async (transaction) => {
      const finalized = await persistence.finalizeReleasePostCas(transaction, record, async () => {
        // Registry can observe the materialized release, while core success is
        // withheld until its ledger mutation has completed.
        expect(await persistence.readStatus(transaction, ids.publication)).toMatchObject({
          ok: true, value: { status: 'running', releaseId: ids.plannedRelease },
        });
        return null;
      });
      if (!finalized.ok) throw new Error(`Completion failed: ${finalized.code}`);
      return finalized.value;
    })).rejects.toThrow();
    const rolledBack = await testDatabase.database.query<{
      publication_status: string;
      attempt_status: string;
      workflow_status: string;
      first_published_at: Date | null;
      release_count: number;
    }>(`
      select publication.status publication_status,
        attempt.status attempt_status,
        workflow.status workflow_status,
        package.first_published_at,
        (select count(*)::int from workshop_package_releases
          where release_publication_id = $1) release_count
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.attempt_id = publication.active_attempt_id
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_packages package
        on package.package_record_id = publication.package_record_id
      where publication.release_publication_id = $1
    `, [ids.publication]);
    expect(rolledBack.rows).toEqual([{
      publication_status: 'running',
      attempt_status: 'running',
      workflow_status: 'approved',
      first_published_at: null,
      release_count: 0,
    }]);
    await testDatabase.database.exec(`
      drop trigger workshop_test_reject_attempt_success
        on workshop_publication_attempts;
      drop function workshop_test_reject_attempt_success();
    `);

    await expect(inTransaction(async (transaction) => {
      const finalized = await persistence.finalizeReleasePostCas(transaction, record, () => (
        persistence.readStatus(transaction, ids.publication)
      ));
      if (!finalized.ok) throw new Error(`Completion failed: ${finalized.code}`);
      return {
        materialized: finalized.value.materialized,
        statusBeforeCompletion: finalized.value.registry,
        completed: finalized.value.completed,
      };
    })).resolves.toEqual({
      materialized: { releaseId: ids.plannedRelease, changed: true },
      statusBeforeCompletion: expect.objectContaining({
        ok: true,
        value: expect.objectContaining({
          status: 'running',
          releaseId: ids.plannedRelease,
        }),
      }),
      completed: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      record,
    ))).resolves.toEqual({
      ok: true,
      value: { releaseId: ids.plannedRelease, changed: false },
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      {
        fence,
        release: {
          ...release,
          artifact: { ...release.artifact, etag: 'different-immutable-etag' },
        },
      },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
    await expect(inTransaction((transaction) => persistence.completeFinalization(
      transaction,
      record,
    ))).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: false,
        cleanupOutboxIds: [],
      },
    });
    await expect(inTransaction(transaction => persistence.finalizeReleasePostCas(
      transaction, record, async () => 'registry-already-finalized',
    ))).resolves.toEqual({
      ok: true,
      value: {
        materialized: { releaseId: ids.plannedRelease, changed: false },
        registry: 'registry-already-finalized',
        completed: { releaseId: ids.plannedRelease, changed: false, cleanupOutboxIds: [] },
      },
    });
    await expect(inTransaction((transaction) => persistence.listOperations(
      transaction,
      {
        allowedPackageTypes: ['mod'],
        query: { packageType: 'all', cursor: null, limit: 20 },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('finalizes a frozen package relation after its target is withdrawn', async () => {
    await seedPackageRelationPublication();
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const workflowRunId = 'publication-integration-run-withdrawn-relation-target';
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const [{ deleted_at: targetDeletedAt }] = (await testDatabase.database.query<{
      deleted_at: Date;
    }>(`
      with transition as (
        select package_record_id,
          greatest(
            statement_timestamp(),
            availability_updated_at + interval '1 millisecond',
            updated_at + interval '1 millisecond'
          ) occurred_at
        from workshop_packages
        where package_record_id = $1
      )
      update workshop_packages package
      set deleted_at = transition.occurred_at,
        deleted_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = transition.occurred_at,
        updated_at = transition.occurred_at
      from transition
      where package.package_record_id = transition.package_record_id
      returning package.deleted_at
    `, [relationTargetPackageRecordId, ids.profile])).rows;

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      expect(read.value.relationPackageRecords).toEqual({
        [relationTargetPackageId]: relationTargetPackageRecordId,
      });
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    expect(release.relations).toEqual([{
      relationKind: 'dependency',
      targetKind: 'package',
      targetId: relationTargetPackageId,
      targetPackageRecordId: relationTargetPackageRecordId,
      versionRange: '^1.0.0',
    }]);
    const record = { fence, release } as const;

    const sourceDeletedAt = nextMillisecond(release.publishedAt);
    const sourceRestoredAt = nextMillisecond(sourceDeletedAt);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_packages
        set first_published_at = $2,
          deleted_at = $3,
          deleted_by_profile_id = $4,
          availability_revision = availability_revision + 1,
          availability_updated_at = $3,
          updated_at = $3
        where package_record_id = $1
      `, [ids.packageRecord, new Date(release.publishedAt), sourceDeletedAt, ids.profile]);
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      record,
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_packages
        set deleted_at = null,
          deleted_by_profile_id = null,
          availability_revision = availability_revision + 1,
          availability_updated_at = $2,
          updated_at = $2
        where package_record_id = $1
      `, [ids.packageRecord, sourceRestoredAt]);
    });

    await expect(inTransaction(async (transaction) => {
      const materialized = await persistence.materializeRelease(transaction, record);
      if (!materialized.ok) throw new Error(`Materialization failed: ${materialized.code}`);
      const completed = await persistence.completeFinalization(transaction, record);
      if (!completed.ok) throw new Error(`Completion failed: ${completed.code}`);
      return { materialized: materialized.value, completed: completed.value };
    })).resolves.toEqual({
      materialized: { releaseId: ids.plannedRelease, changed: true },
      completed: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });

    const finalized = await testDatabase.database.query<{
      source_first_published_at: Date;
      source_updated_at: Date;
      target_deleted_at: Date;
      target_id: string;
      target_package_record_id: string;
    }>(`
      select source.first_published_at source_first_published_at,
        source.updated_at source_updated_at,
        target.deleted_at target_deleted_at,
        relation.target_id,
        relation.target_package_record_id
      from workshop_package_releases release
      inner join workshop_packages source
        on source.package_record_id = release.package_record_id
      inner join workshop_package_release_relations relation
        on relation.release_id = release.release_id
      inner join workshop_packages target
        on target.package_record_id = relation.target_package_record_id
      where release.release_id = $1
    `, [ids.plannedRelease]);
    expect(finalized.rows).toEqual([{
      source_first_published_at: new Date(release.publishedAt),
      source_updated_at: sourceRestoredAt,
      target_deleted_at: targetDeletedAt,
      target_id: relationTargetPackageId,
      target_package_record_id: relationTargetPackageRecordId,
    }]);
  });

  it('finalizes from frozen publication facts after manual retry takeover', async () => {
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const initialWorkflowRunId = 'publication-integration-run-post-cas-repair';
    const initialFence = { ...initialPublicationAddress(initialWorkflowRunId), generation: 1 };
    await services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: initialWorkflowRunId,
    });
    await services.buildAndPublishArtifact(initialFence);
    await publishPreparedAssets(services, initialFence);
    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, initialFence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(
        transaction,
        initialFence,
        read.value,
      );
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    const retryWorkflowRunId = 'publication-integration-run-post-cas-takeover';
    const retryFence = {
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      generation: 2,
      workflowRunId: retryWorkflowRunId,
    } as const;
    await services.recordExecutionFailure({
      address: initialFence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure',
      },
    });
    await inTransaction((transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ));
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryWorkflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    await expect(inTransaction(async (transaction) => {
      const first = await persistence.materializeRelease(transaction, {
        fence: retryFence,
        release,
      });
      expect(first).toEqual({
        ok: true,
        value: { releaseId: ids.plannedRelease, changed: true },
      });
      const replay = await persistence.materializeRelease(transaction, {
        fence: retryFence,
        release,
      });
      expect(replay).toEqual({
        ok: true,
        value: { releaseId: ids.plannedRelease, changed: false },
      });
      return persistence.completeFinalization(transaction, {
        fence: retryFence,
        release,
      });
    })).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });
    const persisted = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      attempt_status: string;
      attempt_finished_after_release: boolean;
      workflow_completed_after_release: boolean;
      publication_updated_after_release: boolean;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        attempt.status attempt_status,
        attempt.finished_at > release.published_at attempt_finished_after_release,
        workflow.completed_at > release.published_at workflow_completed_after_release,
        publication.updated_at > release.published_at publication_updated_after_release
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
        and attempt.attempt_id = $2
      inner join workshop_package_releases release
        on release.release_publication_id = publication.release_publication_id
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      where publication.release_publication_id = $1
    `, [ids.publication, ids.retryAttempt]);
    expect(persisted.rows).toEqual([{
      publication_status: 'succeeded',
      workflow_status: 'published',
      attempt_status: 'succeeded',
      attempt_finished_after_release: true,
      workflow_completed_after_release: true,
      publication_updated_after_release: true,
    }]);
    for (const replacement of [
      'release.published_at - interval \'1 second\'',
      'attempt.finished_at + interval \'1 second\'',
    ]) {
      await expect(testDatabase.database.query(`
        update workshop_package_version_workflows workflow
        set completed_at = ${replacement}
        from workshop_release_publications publication
        inner join workshop_package_releases release
          on release.release_publication_id = publication.release_publication_id
        inner join workshop_publication_attempts attempt
          on attempt.release_publication_id = publication.release_publication_id
          and attempt.attempt_id = $2
        where workflow.work_item_id = $3
          and publication.release_publication_id = $1
      `, [ids.publication, ids.retryAttempt, ids.workItem])).rejects.toMatchObject({
        code: '23514',
      });
    }
    const preserved = await testDatabase.database.query<{
      workflow_completed_after_release: boolean;
      workflow_completed_no_later_than_attempt: boolean;
    }>(`
      select workflow.completed_at > release.published_at
          workflow_completed_after_release,
        workflow.completed_at <= attempt.finished_at
          workflow_completed_no_later_than_attempt
      from workshop_package_version_workflows workflow
      inner join workshop_release_publications publication
        on publication.submission_id = $4
      inner join workshop_package_releases release
        on release.release_publication_id = publication.release_publication_id
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
        and attempt.attempt_id = $2
      where workflow.work_item_id = $3
        and publication.release_publication_id = $1
    `, [ids.publication, ids.retryAttempt, ids.workItem, ids.submission]);
    expect(preserved.rows).toEqual([{
      workflow_completed_after_release: true,
      workflow_completed_no_later_than_attempt: true,
    }]);
  });

  it('keeps workflow lifecycle atomic across failure and manual retry', async () => {
    const services = createStepService();
    const initialQuota = await readUnpublishedQuotaState();
    expect(initialQuota).toEqual({
      unpublished_content_bytes: canonicalBytes(submissionEnvelope),
      unpublished_private_blob_bytes: fixtureEntryContentBytes(),
      allocation_count: 1,
      private_allocation_count: 0,
      private_object_quota_released: null,
    });
    const claimed = await services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-integration-run-failed',
    });
    expect(claimed).toEqual({ status: 'acquired', generation: 1 });
    await services.recordExecutionFailure({
      address: {
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        generation: 1,
        workflowRunId: 'publication-integration-run-failed',
      },
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure',
      },
    });
    const failed = await readPublicationStatus(ids.publication);
    expect(failed).toMatchObject({ status: 'failed', executable: true });
    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: 'publication-integration-run-retry',
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    const lifecycle = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      failed_attempt_status: string;
      retry_attempt_status: string;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        failed.status failed_attempt_status,
        retry.status retry_attempt_status
      from workshop_release_publications publication
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_publication_attempts failed
        on failed.attempt_id = $2
      inner join workshop_publication_attempts retry
        on retry.attempt_id = $3
      where publication.release_publication_id = $1
    `, [ids.publication, ids.initialAttempt, ids.retryAttempt]);
    expect(lifecycle.rows).toEqual([{
      publication_status: 'running',
      workflow_status: 'approved',
      failed_attempt_status: 'failed',
      retry_attempt_status: 'running',
    }]);
    await expect(readUnpublishedQuotaState()).resolves.toEqual(initialQuota);
  });

  it.each([1, 2] as const)('resumes a historical sealed Manifest v%s after the private upload fails', async (version) => {
    // Model the persisted history before this repair, including v2 output under
    // the original v1 profile. The matching ZIP bytes have independent golden coverage.
    const { openingPresets, ordering, entries, ...scriptlessContent } = submissionEnvelope.data;
    const { openingPresetOrder, scriptOrder: _scriptOrder, ...legacyOrdering } = ordering;
    void _scriptOrder;
    // Historical content predates script entries. Its Regex bodies were inline;
    // current readers admit them only once moved to resources, so this replay
    // keeps the inline-content kinds.
    const legacyContent = {
      ...scriptlessContent,
      entries: Object.fromEntries(Object.entries(entries).filter(([, entry]) => !('source' in entry))),
    };
    const historicalOrdering = { ...legacyOrdering, regexOrder: [] };
    const content = version === 1
      ? submissionContentEnvelopeSchemaV1.parse({ schemaVersion: 1, data: { ...legacyContent, ordering: historicalOrdering } })
      : { ...submissionEnvelope, schemaVersion: 2 as const, data: { ...legacyContent, openingPresets, ordering: { ...historicalOrdering, openingPresetOrder } } };
    const historicalContentHash = canonicalHash(content);
    const plan = {
      ...buildPlanEnvelope,
      schemaVersion: 1 as const,
      data: {
        ...buildPlanEnvelope.data,
        buildProfile: PUBLICATION_BUILD_PROFILE_V1,
        sourceLineage: { ...sourceLineage, contentHash: historicalContentHash },
      },
    };
    publicationBuildPlanEnvelopeSchemaV1.parse(plan);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs set submission_candidate_envelope = $1::jsonb,
          submission_content_hash = $2, submission_payload_bytes = $3 where validation_run_id = $4
      `, [JSON.stringify(content), historicalContentHash, canonicalBytes(content), ids.validationRun]);
      await testDatabase.database.query(`update workshop_submissions set content_hash = $1 where submission_id = $2`, [historicalContentHash, ids.submission]);
      await testDatabase.database.query(`update workshop_release_publications set input_envelope = $1::jsonb, input_hash = $2 where release_publication_id = $3`, [JSON.stringify(plan), canonicalHash(plan), ids.publication]);
    });

    let writes = 0;
    const services = createStepService([ids.artifactObject, ids.build, publicationFixtureUuid(0x421)], undefined, () => {
      writes += 1;
      if (writes === 1) throw new Error('Interrupted private upload after sealing');
    });
    const initialFence = { ...initialPublicationAddress('historical-sealed-upload'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(initialFence.workflowRunId));
    await expect(services.buildAndPublishArtifact(initialFence)).rejects.toThrow();
    expect(writes).toBe(1);

    const persisted = await testDatabase.database.query<{ build_envelope: unknown }>(`select build_envelope from workshop_publication_builds where release_publication_id = $1`, [ids.publication]);
    const current = z.object({ data: z.unknown() }).parse(persisted.rows[0]?.build_envelope);
    const historicalWire = { schemaVersion: version, data: current.data };
    const historicalBuild = (version === 1 ? publicationBuildEnvelopeSchemaV1 : publicationBuildEnvelopeSchemaV2).parse(historicalWire);
    expect(historicalBuild.data.signedManifest.manifest.schemaVersion).toBe(version);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`update workshop_publication_builds set build_envelope = $1::jsonb, build_hash = $2 where release_publication_id = $3`, [JSON.stringify(historicalWire), canonicalHash(historicalWire), ids.publication]);
    });
    const readIdentity = () => testDatabase.database.query(`
      select build.build_id, build.build_hash, build.build_envelope, object.object_id,
        object.pathname, object.object_inventory_hash, object.sha256, object.byte_length
      from workshop_publication_builds build join workshop_release_publication_objects object
        on object.object_id = build.artifact_object_id where build.release_publication_id = $1
    `, [ids.publication]);
    const originalIdentity = await readIdentity();
    expect(originalIdentity.rows).toHaveLength(1);
    const incomplete = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence().readSealedBuild(transaction, initialFence));
    expect(incomplete).toMatchObject({ ok: true, value: { artifact: { status: 'planned' } } });
    await services.recordExecutionFailure({ address: initialFence, failure: {
      code: 'PUBLICATION_TEST_FAILURE', classification: 'infrastructure', retryable: true,
      safeMessage: 'Private artifact upload was interrupted after sealing',
    } });
    await inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      }));
    const retryFence = { ...initialFence, attemptId: ids.retryAttempt, generation: 2, workflowRunId: 'historical-sealed-upload-retry' };
    await expect(services.registerAndClaimAttempt({ releasePublicationId: ids.publication, attemptId: ids.retryAttempt, workflowRunId: retryFence.workflowRunId })).resolves.toMatchObject({ status: 'acquired', generation: 2 });
    await expect(services.buildAndPublishArtifact(retryFence)).resolves.toMatchObject({
      artifactSha256: historicalBuild.data.artifact.sha256,
      byteLength: historicalBuild.data.artifact.byteLength,
    });
    expect(writes).toBe(2);
    expect(await readIdentity()).toEqual(originalIdentity);
    const completed = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence().readSealedBuild(transaction, retryFence));
    expect(completed).toMatchObject({ ok: true, value: { artifact: { status: 'verified' } } });
  });

  it('reuses the first complete build and object identity on a later manual retry', async () => {
    const facts = await seedPublicationAsset();
    let privatePutCount = 0;
    let cryptoResolveCount = 0;
    const services = createStepService([
      ids.assetObject,
      ids.artifactObject,
      ids.build,
      publicationFixtureUuid(0x401),
      publicationFixtureUuid(0x402),
      publicationFixtureUuid(0x403),
    ], {
      pathname: facts.sourcePathname,
      bytes: facts.sourceBytes,
    }, () => {
      privatePutCount += 1;
    }, () => {
      cryptoResolveCount += 1;
    });
    const initialFence = { ...initialPublicationAddress('publication-integration-artifact-failed'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(initialFence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    const initialArtifact = await services.buildAndPublishArtifact(initialFence);
    expect(privatePutCount).toBe(1);
    expect(cryptoResolveCount).toBe(1);
    const readPersistedIdentity = () => testDatabase.database.query<{
      object_id: string;
      ordinal: number;
      pathname: string;
      object_inventory_hash: string;
      artifact_sha256: string;
      artifact_byte_length: number;
      build_id: string;
      build_hash: string;
    }>(`
      select object.object_id,
        object.ordinal,
        object.pathname,
        object.object_inventory_hash,
        object.sha256 artifact_sha256,
        object.byte_length::int artifact_byte_length,
        build.build_id,
        build.build_hash
      from workshop_release_publication_objects object
      inner join workshop_publication_builds build
        on build.artifact_object_id = object.object_id
      where object.release_publication_id = $1
        and object.kind = 'artifact'
    `, [ids.publication]);
    const initialIdentity = await readPersistedIdentity();
    await services.recordExecutionFailure({
      address: initialFence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure after artifact verification',
      },
    });
    await expect(inTransaction((transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });

    const retryFence = {
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      generation: 2,
      workflowRunId: 'publication-integration-artifact-retry',
    } as const;
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryFence.workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });
    const retriedArtifact = await services.buildAndPublishArtifact(retryFence);
    expect(retriedArtifact).toEqual(initialArtifact);
    expect(privatePutCount).toBe(1);
    expect(cryptoResolveCount).toBe(1);
    await expect(readPersistedIdentity()).resolves.toEqual(initialIdentity);
  });

  it('rejects every canonical dimension of a drifted complete build replay', async () => {
    const facts = await seedPublicationAsset();
    const initialServices = createStepService([
      ids.assetObject,
      ids.artifactObject,
      ids.build,
    ], {
      pathname: facts.sourcePathname,
      bytes: facts.sourceBytes,
    });
    const fence = { ...initialPublicationAddress('publication-integration-plan-replay-drift'), generation: 1 };
    await initialServices.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await initialServices.buildAndPublishArtifact(fence);

    const persistence = createDrizzleWorkshopPublicationPersistence();
    const state = await inTransaction((transaction) => (
      persistence.readSealedBuild(transaction, fence)
    ));
    if (!state.ok || state.value === null) throw new Error('Expected sealed build');
    const objects = [...state.value.assets, state.value.artifact]
      .sort((left, right) => left.ordinal - right.ordinal)
      .map(({ objectId, ordinal, pathname, object }) => ({
        objectId,
        ordinal,
        pathname: publicationObjectPathnameSchema.parse(pathname) as ServerOwnedBlobPathname,
        object,
      }));
    const candidate = {
      fence,
      build: state.value.build,
      objectInventoryHash: state.value.build.data.objectInventoryHash,
      objects,
    };
    const assetIndex = objects.findIndex(({ object }) => object.kind === 'asset');
    const artifactIndex = objects.findIndex(({ object }) => object.kind === 'artifact');
    if (assetIndex < 0 || artifactIndex < 0) throw new Error('Expected complete inventory');
    const assetObject = objects[assetIndex]!.object;
    const artifactObject = objects[artifactIndex]!.object;
    if (assetObject.kind !== 'asset' || artifactObject.kind !== 'artifact') {
      throw new Error('Expected typed complete inventory');
    }
    const withObject = (index: number, object: PublicationObjectDescriptor) => (
      objects.map((entry, entryIndex) => entryIndex === index ? { ...entry, object } : entry)
    );
    const driftedManifest = {
      ...state.value.build.data.signedManifest.manifest,
      signature: {
        ...state.value.build.data.signedManifest.manifest.signature,
        value: `${'B'.repeat(85)}A`,
      },
    };
    const driftedManifestIdentity = publicationCanonicalIdentity(driftedManifest);
    const buildWithDriftedSignedOutput = {
      ...state.value.build.data,
      signedManifest: {
        ...state.value.build.data.signedManifest,
        manifest: driftedManifest,
        sha256: driftedManifestIdentity.sha256,
        byteLength: driftedManifestIdentity.payloadBytes,
      },
    };
    const persistedBuildEnvelope = state.value.build.envelope as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    const buildEnvelope = {
      ...persistedBuildEnvelope,
      data: {
        ...persistedBuildEnvelope.data,
        signedManifest: buildWithDriftedSignedOutput.signedManifest,
      },
    };
    const buildIdentity = publicationCanonicalIdentity(buildEnvelope);
    const driftedBuild = {
      data: buildWithDriftedSignedOutput,
      envelope: buildEnvelope,
      hash: buildIdentity.sha256,
    };
    const variants: SealPublicationBuildRecord[] = [
      {
        ...candidate,
        objects: withObject(assetIndex, {
          ...assetObject,
          width: assetObject.width + 1,
        }),
      },
      {
        ...candidate,
        objects: withObject(artifactIndex, {
          ...artifactObject,
          sha256: 'f'.repeat(64),
        }),
      },
      {
        ...candidate,
        objects: objects.map((entry, index) => index === assetIndex
          ? { ...entry, pathname: `${entry.pathname}.drift` as typeof entry.pathname }
          : entry),
      },
      { ...candidate, objects: objects.slice(0, -1) },
      { ...candidate, objectInventoryHash: 'e'.repeat(64) },
      { ...candidate, build: driftedBuild },
    ];
    for (const variant of variants) {
      await expect(inTransaction((transaction) => (
        persistence.sealBuild(transaction, variant)
      ))).resolves.toEqual({ ok: false, code: 'object_conflict' });
    }

    const assetIdDriftEnvelope = {
      ...persistedBuildEnvelope,
      data: {
        ...persistedBuildEnvelope.data,
        assetObjectIds: [
          ...state.value.build.data.assetObjectIds,
          publicationFixtureUuid(0x413),
        ].sort(),
      },
    };
    const assetIdDriftIdentity = publicationCanonicalIdentity(assetIdDriftEnvelope);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_builds
        set build_envelope = $2::jsonb, build_hash = $3
        where release_publication_id = $1
      `, [
        ids.publication,
        JSON.stringify(assetIdDriftEnvelope),
        assetIdDriftIdentity.sha256,
      ]);
    });
    await expect(inTransaction((transaction) => (
      persistence.readSealedBuild(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('stages publication fan-out and closes it once at the parent seal', async () => {
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-atomic-seal-negative'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const database = testDatabase.database;
    const inventoryHash = 'd'.repeat(64);
    const artifactSha256 = 'e'.repeat(64);
    const insertArtifact = () => database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, version, kind, environment,
        store, store_identity, public_origin, pathname, sha256, byte_length,
        mime_type, status, updated_by_attempt_id, updated_by_generation,
        updated_by_workflow_run_id
      ) values (
        $1, $2, 0, $3, $4, $5, $6, 'artifact', 'preview', 'private',
        'workshop-preview-blob-private', $7, $8, $9, 1024,
        $10, 'planned', $11, 1, $12
      )
    `, [
      ids.artifactObject,
      ids.publication,
      buildPlanHash,
      inventoryHash,
      ids.packageRecord,
      draft.version,
      publicOrigin,
      buildReleaseArtifactBlobPathname({
        packageRecordId: ids.packageRecord,
        version: draft.version,
      }),
      artifactSha256,
      DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      ids.initialAttempt,
      fence.workflowRunId,
    ]);
    const rollback = async () => {
      await database.exec('rollback').catch(() => undefined);
    };

    await database.exec('begin');
    await insertArtifact();
    await expect(database.exec('commit')).resolves.toBeDefined();

    await database.exec('begin');
    await expect(database.query(`
      update workshop_release_publications
      set object_plan_count = 1, object_plan_hash = $2,
        object_plan_sealed_at = statement_timestamp()
      where release_publication_id = $1
    `, [ids.publication, inventoryHash])).rejects.toThrow(/complete build/u);
    await rollback();

    await database.exec('begin');
    const builtAt = '2026-08-20T00:00:00.000Z';
    const buildEnvelope = {
      schemaVersion: 1,
      data: {
        buildId: ids.build,
        releasePublicationId: ids.publication,
        buildPlanHash,
        buildProfileHash: 'c'.repeat(64),
        objectInventoryHash: inventoryHash,
        artifactObjectId: ids.artifactObject,
        assetObjectIds: [],
        artifact: { sha256: artifactSha256, byteLength: 1024 },
        builtAt,
      },
    };
    await database.query(`
      insert into workshop_publication_builds (
        build_id, release_publication_id, planned_release_id, attempt_id,
        generation, workflow_run_id, artifact_object_id, build_plan_hash,
        build_profile_hash, object_inventory_hash, build_envelope, build_hash,
        built_at, created_at
      ) values ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10::jsonb,
        $11, $12, $12)
    `, [
      ids.build,
      ids.publication,
      ids.plannedRelease,
      ids.initialAttempt,
      fence.workflowRunId,
      ids.artifactObject,
      buildPlanHash,
      'c'.repeat(64),
      inventoryHash,
      JSON.stringify(buildEnvelope),
      'b'.repeat(64),
      builtAt,
    ]);
    await expect(database.exec('commit')).resolves.toBeDefined();

    await database.exec('begin');
    await database.query(`
      update workshop_release_publications
      set object_plan_count = 1, object_plan_hash = $2,
        object_plan_sealed_at = statement_timestamp()
      where release_publication_id = $1
    `, [ids.publication, inventoryHash]);
    await expect(database.exec('commit')).resolves.toBeDefined();
  });

  it('blocks manual retry until an active dispatch lease expires', async () => {
    const dispatch = createDrizzlePublicationWorkflowDispatchPersistence();
    const publication = createDrizzleWorkshopPublicationPersistence();
    const claim = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    expect(claim).not.toBeNull();

    const operations = await readPublicationOperations();
    expect(operations).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          canRetry: false,
          retryAvailableAt: expect.any(String),
        }],
      },
    });
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'pending',
        executable: false,
        retryAvailableAt: expect.any(String),
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set created_at = created_at - interval '10 seconds',
          dispatch_updated_at = statement_timestamp() - interval '2 seconds',
          dispatch_lease_expires_at = statement_timestamp() - interval '1 second'
        where attempt_id = $1
      `, [ids.initialAttempt]);
    });

    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('fences an acknowledged Workflow handoff before allowing supersession', async () => {
    const dispatch = createDrizzlePublicationWorkflowDispatchPersistence();
    const publication = createDrizzleWorkshopPublicationPersistence();

    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
    const claim = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    if (!claim) throw new TypeError('Expected publication dispatch claim');
    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      claim,
      'publication-integration-acknowledged-run',
    ))).resolves.toEqual({ status: 'acknowledged' });
    const [acknowledged] = (await testDatabase.database.query<{
      retry_available_at: string;
    }>(`
      select to_char(
        (dispatch_acknowledged_at + interval '30 seconds') at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) retry_available_at
      from workshop_publication_attempts
      where attempt_id = $1
    `, [ids.retryAttempt])).rows;
    if (!acknowledged) throw new TypeError('Expected acknowledged attempt');

    // Exact idempotency replay wins before retry fencing and never supersedes
    // its already-acknowledged attempt.
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: false } });

    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'pending',
        executable: false,
        retryAvailableAt: acknowledged.retry_available_at,
      },
    });
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          canRetry: false,
          retryAvailableAt: acknowledged.retry_available_at,
        }],
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.supersedingAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set dispatch_acknowledged_at = statement_timestamp() - interval '31 seconds'
        where attempt_id = $1
      `, [ids.retryAttempt]);
    });

    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: { status: 'pending', executable: true, retryAvailableAt: null },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.supersedingAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('takes over an expired dispatch lease and fences duplicate provider runs', async () => {
    const dispatch = createDrizzlePublicationWorkflowDispatchPersistence();
    const competingClaims = await Promise.all([
      inTransaction(
        (transaction) => dispatch.claimPublication(transaction, ids.publication),
      ),
      inTransaction(
        (transaction) => dispatch.claimPublication(transaction, ids.publication),
      ),
    ]);
    const [firstClaim] = competingClaims.filter((claim) => claim !== null);
    expect(competingClaims.filter((claim) => claim !== null)).toHaveLength(1);
    expect(firstClaim).toMatchObject({
      work: {
        kind: 'publication',
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
      },
    });
    if (!firstClaim) throw new TypeError('Expected one dispatch lease winner');

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set created_at = created_at - interval '10 seconds',
          dispatch_updated_at = statement_timestamp() - interval '2 seconds',
          dispatch_lease_expires_at = statement_timestamp() - interval '1 second'
        where attempt_id = $1
      `, [ids.initialAttempt]);
    });

    const takeover = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    expect(takeover?.leaseToken).not.toBe(firstClaim.leaseToken);
    if (!takeover) throw new TypeError('Expected an expired dispatch lease takeover');
    await expect(testDatabase.database.query<{
      dispatch_attempt_count: number;
    }>(`
      select dispatch_attempt_count
      from workshop_publication_attempts
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toMatchObject({
      rows: [{ dispatch_attempt_count: 2 }],
    });

    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      takeover,
      'publication-provider-run-winner',
    ))).resolves.toEqual({ status: 'acknowledged' });
    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      firstClaim,
      'publication-provider-run-stale',
    ))).resolves.toEqual({ status: 'lost' });

    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(inTransaction((transaction) => publication.claimAttempt(transaction, {
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-provider-run-stale',
    }))).resolves.toEqual({ ok: false, code: 'fence_lost' });
    await expect(inTransaction((transaction) => publication.claimAttempt(transaction, {
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-provider-run-winner',
    }))).resolves.toMatchObject({
      ok: true,
      value: { status: 'acquired', lease: { generation: 1 } },
    });
  });
});
