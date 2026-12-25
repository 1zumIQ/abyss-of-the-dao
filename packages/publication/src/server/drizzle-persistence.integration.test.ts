import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { builtinDlcDefinitions, BUNDLE_CORE_VERSION } from '@daoyuan/content/workshop-identity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';
import * as z from 'zod';
import { drizzle } from 'drizzle-orm/pglite';
import { eq, sql } from 'drizzle-orm';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  PUBLICATION_BUILD_PROFILE_V3,
  publicationBuildPlanCodec,
  publicationBuildPlanEnvelopeSchemaV1,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  type PublicationObjectDescriptor,
} from '@daoyuan/publication/domain';
import {
  PUBLICATION_MAX_ASSET_OBJECTS,
  PUBLICATION_MAX_OBJECTS,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  privateStoreIdentityForEnvironment,
} from '@daoyuan/publication/domain/shared';
import { submissionContentCodec, submissionContentEnvelopeSchemaV1 } from '@daoyuan/domain/submission/content';
import { legacyEntryContentMarker } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  asServerOwnedPathname,
  buildReleaseArtifactBlobPathname,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import {
  inLoggedTransaction,
  inRowCountedTransaction,
  type QueryLogEntry,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { classifyPublicationFailure } from './errors';
import { projectPackageRelease } from './release-projector';
import {
  createDrizzleWorkshopPublicationPersistence,
} from '@daoyuan/publication/server/drizzle-persistence';
import {
  decodePersistedPublicationBuildPlan,
  publicationCanonicalIdentity,
} from '@daoyuan/publication/server/canonical';
import {
  type PublicationBuildFacts,
  type SealPublicationBuildRecord,
} from '@daoyuan/publication/server/persistence';
import {
  publicationFinalizationCheckpoint,
  publicationFinalizationIdentity,
} from '@daoyuan/publication/server/verified-build-content';
import {
  projectWorkshopPublicationError,
  unwrapPublicationPersistenceResult,
} from '@daoyuan/publication/server/publication-error';
import { createPublicationAdministrationReads } from '@daoyuan/publication/server/administration-read';
import { registerWorkshopPublicationManualRetry } from '@daoyuan/publication/server/manual-retry';
import { PublicationObjectStorageError } from '@daoyuan/publication/server/object-storage';
import {
  approvalCatalogOf,
  approvalCatalogReference,
  storeApprovalCardManifests,
  type ApprovalCardManifestRecord,
} from '@daoyuan/publication/server/approval-catalog';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createWorkshopPublicationReconciliationService } from './workflow-reconciliation';
import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as databaseSchema from '@daoyuan/database/workshop/schema';
import {
  testDatabase,
  fixtureEntryContentBytes,
  seedPublicationAsset,
  seedStoredSharedImage,
  recordRegistryReleaseHandoff,
  createRegistryHandoffFake,
  registryWithoutHandoff,
  createObservableStepService,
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
  entryId,
  regexEntryId,
  submissionEnvelope,
  sourceLineage,
  publicationAssetFacts,
  openPublicationDatabase,
  sharePublicationDatabaseAcrossFile,
  closePublicationDatabase,
} from '@daoyuan/publication/testing/persistence-fixture';

function nextMillisecond(value: Date | string): Date {
  const timestamp = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError('Expected a valid fixture timestamp');
  return new Date(timestamp + 1);
}

async function sealPublicationAssetLedger(
  facts: Awaited<ReturnType<typeof publicationAssetFacts>>,
  fence: Readonly<{ attemptId: string }>,
): Promise<void> {
  const services = createStepService(
    registryWithoutHandoff,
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
        select object.quota_released_at is not null
        from workshop_private_image_objects object
        where object.private_object_id = $3
      ) private_object_quota_released
    from workshop_profile_usage usage
    where usage.profile_id = $1
  `, [ids.profile, ids.packageRecord, ids.privateObject]);
  return state.rows[0];
}

const frozenPayloadColumns = {
  build: '"build_envelope"',
  plan: '"input_envelope"',
  submission: '"submission_candidate_envelope"',
  report: '"report_envelope"',
} as const;

/** Rows returned by the selects that transfer each frozen payload column. */
function frozenPayloadRowsRead(
  entries: readonly ReturnedRowsEntry[],
): Record<keyof typeof frozenPayloadColumns, number> {
  const rowsTransferring = (column: string) => entries
    .filter(({ query }) => query.startsWith('select ') && query.includes(column))
    .reduce((total, { rowCount }) => total + rowCount, 0);
  return {
    build: rowsTransferring(frozenPayloadColumns.build),
    plan: rowsTransferring(frozenPayloadColumns.plan),
    submission: rowsTransferring(frozenPayloadColumns.submission),
    report: rowsTransferring(frozenPayloadColumns.report),
  };
}

/** The fixture publication with its artifact and every planned image verified. */
async function sealFinalizablePublication() {
  const services = createStepService(registryWithoutHandoff);
  const fence = initialPublicationAddress();
  await services.registerAndClaimAttempt(fence);
  await services.buildAndPublishArtifact(fence);
  await publishPreparedAssets(services, fence);
  return fence;
}

async function readFinalizationValue(fence: PublicationAddress) {
  const read = await inTransaction((transaction) => (
    createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readFinalization(transaction, fence)
  ));
  if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
  return read.value;
}

function relock(fence: PublicationAddress, build: PublicationBuildFacts) {
  return inTransaction((transaction) => (
    createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).relockFinalization(transaction, fence, build)
  ));
}

/** A finalization read and its lock's publication time, taken before a fixture drift. */
async function readLockedFinalization(fence: PublicationAddress) {
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  return await inTransaction(async (transaction) => {
    const finalization = unwrapPublicationPersistenceResult(
      await persistence.readFinalization(transaction, fence),
    );
    const lock = unwrapPublicationPersistenceResult(
      await persistence.lockFinalization(transaction, fence, finalization),
    );
    return { finalization, publishedAt: lock.publishedAt };
  });
}

/**
 * Runs one finalization operation after a fixture drift. The relock and
 * post-CAS take the facts verified before it, as a later step of the same
 * invocation would.
 */
function finalizeAfterDrift(
  operation: 'readFinalization' | 'relockFinalization' | 'finalizeReleasePostCas',
  fence: PublicationAddress,
  verified: Awaited<ReturnType<typeof readLockedFinalization>>,
) {
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  return inTransaction(async (transaction) => {
    if (operation === 'readFinalization') return await persistence.readFinalization(transaction, fence);
    if (operation === 'relockFinalization') {
      return await persistence.relockFinalization(
        transaction,
        fence,
        publicationFinalizationCheckpoint(verified.finalization).build,
      );
    }
    return await persistence.finalizeReleasePostCas(
      transaction,
      { fence, ...verified },
      async () => { throw new Error('Drifted facts reached Registry finalization'); },
    );
  });
}

/** The finalizable fixture publication, read and locked for post-CAS finalization. */
async function lockedFinalizationRecord() {
  const fence = await sealFinalizablePublication();
  return { fence, ...await readLockedFinalization(fence) } as const;
}

/** A valid release projection that names an artifact the sealed inventory does not hold. */
function withDifferentArtifactEtag(record: Awaited<ReturnType<typeof lockedFinalizationRecord>>) {
  return {
    ...record,
    finalization: {
      ...record.finalization,
      artifact: {
        ...record.finalization.artifact,
        destination: {
          ...record.finalization.artifact.destination,
          etag: 'different-immutable-etag',
        },
      },
    },
  };
}

/** Fails the attempt that sealed the build and claims a manual retry. */
async function claimManualRetry(
  services: ReturnType<typeof createStepService>,
  failedFence: PublicationAddress,
): Promise<PublicationAddress> {
  const retryFence = {
    releasePublicationId: ids.publication,
    attemptId: ids.retryAttempt,
  } as const;
  await services.recordExecutionFailure({
    phase: 'build_artifact',
    address: failedFence,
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
  await expect(services.registerAndClaimAttempt(retryFence)).resolves.toEqual({ status: 'acquired' });
  return retryFence;
}

type FrozenSubmissionEnvelope = ReturnType<typeof submissionContentCodec.encode>;

/** Replaces the frozen Submission and re-points the plan's lineage at its hash. */
async function replaceFrozenSubmission(
  facts: Awaited<ReturnType<typeof publicationAssetFacts>>,
  envelope: FrozenSubmissionEnvelope,
): Promise<void> {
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

/**
 * The private fixture image plus the same bytes inherited from two earlier
 * releases, with a claimed attempt whose frozen Submission names all three.
 */
async function seedMixedFrozenAssetSources() {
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
        const pathname = buildWorkshopDymodReleaseAssetPathnameV1({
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
  const replaceSubmission = (envelope: FrozenSubmissionEnvelope) => replaceFrozenSubmission(facts, envelope);
  await replaceSubmission(mixedContent);
  const fence = initialPublicationAddress();
  await createStepService(registryWithoutHandoff).registerAndClaimAttempt(initialPublicationAddress());
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  const planning = () => inTransaction(transaction => persistence.readPlanning(transaction, fence));
  return { facts, inherited, mixedContent, replaceSubmission, planning };
}

/** A claimed attempt with its sealed asset still planned, and the record that publishes it. */
async function plannedAssetObjectRecord() {
  const facts = await seedPublicationAsset();
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  const fence = initialPublicationAddress();
  await createStepService(registryWithoutHandoff).registerAndClaimAttempt(initialPublicationAddress());
  await sealPublicationAssetLedger(facts, fence);
  const tasks = await inTransaction(transaction => persistence.listAssetTasks(transaction, fence, [ids.assetObject]));
  if (!tasks.ok || !tasks.value[0]) throw new Error('Expected planned asset');
  const url = publicationObjectUrl(tasks.value[0].ledger.publicOrigin, tasks.value[0].ledger.pathname);
  const record = { fence, objectId: ids.assetObject, destination: {
    store: 'public' as const, url, downloadUrl: getDownloadUrl(url),
    etag: 'atomic-object-etag', contentType: 'image/webp' as const,
  } };
  return { persistence, record };
}

/**
 * Reads and locks finalization under the initial attempt, then fails that
 * attempt and claims a manual retry that inherits its frozen facts.
 */
async function lockFinalizationThenRetry() {
  const services = createStepService(registryWithoutHandoff);
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  const initialFence = initialPublicationAddress();
  await services.registerAndClaimAttempt(initialFence);
  await services.buildAndPublishArtifact(initialFence);
  await publishPreparedAssets(services, initialFence);
  const locked = await readLockedFinalization(initialFence);
  const retryFence = await claimManualRetry(services, initialFence);
  return { ...locked, initialFence, retryFence, persistence };
}

/** The asset fixture's complete sealed build and the exact record that would replay it. */
async function sealedBuildReplay() {
  const facts = await seedPublicationAsset();
  const initialServices = createStepService(registryWithoutHandoff, [
    ids.assetObject,
    ids.artifactObject,
    ids.build,
  ], {
    pathname: facts.sourcePathname,
    bytes: facts.sourceBytes,
  });
  const fence = initialPublicationAddress();
  await initialServices.registerAndClaimAttempt(initialPublicationAddress());
  await initialServices.buildAndPublishArtifact(fence);

  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  const sealed = await inTransaction((transaction) => (
    persistence.readSealedBuild(transaction, fence)
  ));
  if (!sealed.ok || sealed.value === null) throw new Error('Expected sealed build');
  const state = sealed.value;
  const objects = [...state.assets, state.artifact]
    .sort((left, right) => left.ordinal - right.ordinal)
    .map(({ objectId, ordinal, pathname, object }) => ({
      objectId,
      ordinal,
      pathname: publicationObjectPathnameSchema.parse(pathname) as ServerOwnedBlobPathname,
      object,
    }));
  const candidate: SealPublicationBuildRecord = {
    fence,
    build: state.build,
    objectInventoryHash: state.build.data.objectInventoryHash,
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
  const persistedBuildEnvelope = state.build.envelope as {
    schemaVersion: number;
    data: Record<string, unknown>;
  };
  return {
    persistence, fence, state, candidate, objects,
    assetIndex, artifactIndex, assetObject, artifactObject, persistedBuildEnvelope,
  };
}

type SealedBuildReplay = Awaited<ReturnType<typeof sealedBuildReplay>>;

function withObjectAt(
  objects: SealedBuildReplay['objects'],
  index: number,
  object: PublicationObjectDescriptor,
) {
  return objects.map((entry, entryIndex) => entryIndex === index ? { ...entry, object } : entry);
}

/** The sealed build with a coherently re-hashed manifest whose signature differs. */
function withDriftedSignedManifest({ state, persistedBuildEnvelope }: SealedBuildReplay) {
  const driftedManifest = {
    ...state.build.data.signedManifest.manifest,
    signature: {
      ...state.build.data.signedManifest.manifest.signature,
      value: `${'B'.repeat(85)}A`,
    },
  };
  const driftedManifestIdentity = publicationCanonicalIdentity(driftedManifest);
  const buildWithDriftedSignedOutput = {
    ...state.build.data,
    signedManifest: {
      ...state.build.data.signedManifest,
      manifest: driftedManifest,
      sha256: driftedManifestIdentity.sha256,
      byteLength: driftedManifestIdentity.payloadBytes,
    },
  };
  const buildEnvelope = {
    ...persistedBuildEnvelope,
    data: {
      ...persistedBuildEnvelope.data,
      signedManifest: buildWithDriftedSignedOutput.signedManifest,
    },
  };
  return {
    data: buildWithDriftedSignedOutput,
    envelope: buildEnvelope,
    hash: publicationCanonicalIdentity(buildEnvelope).sha256,
  };
}

async function readReleaseCount(): Promise<number> {
  const result = await testDatabase.database.query<{ count: number }>(
    'select count(*)::int count from workshop_package_releases where release_publication_id = $1',
    [ids.publication],
  );
  return result.rows[0]!.count;
}

async function readBuildHash(): Promise<string> {
  const result = await testDatabase.database.query<{ build_hash: string }>(
    'select build_hash from workshop_publication_builds where release_publication_id = $1',
    [ids.publication],
  );
  return result.rows[0]!.build_hash;
}

sharePublicationDatabaseAcrossFile();
beforeEach(openPublicationDatabase);
afterEach(closePublicationDatabase);

/** Entries as content written before entry operations stated them: additions without the field. */
function withoutEntryOperations(entries: Readonly<Record<string, object>>): Record<string, object> {
  return Object.fromEntries(Object.entries(entries).map(([entryId, entry]) => {
    const { operation: _operation, ...addition } = entry as Readonly<Record<string, unknown>>;
    return [entryId, addition];
  }));
}

describe('Drizzle Publication persistence', () => {
  it.each([
    { operation: 'readPlanning', relation: 'workshop_submission_lineage' },
    { operation: 'readSealedBuild', relation: 'workshop_publication_builds' },
    { operation: 'listAssetTasks', relation: 'workshop_submission_lineage' },
    { operation: 'listAssetTasks', relation: 'workshop_private_image_objects' },
    { operation: 'readFinalization', relation: 'workshop_submission_lineage' },
    { operation: 'relockFinalization', relation: 'workshop_submission_lineage' },
  ] as const)('keeps a failed $operation database read retryable ($relation)', async ({
    operation,
    relation,
  }) => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      registryWithoutHandoff,
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    const fence = initialPublicationAddress();
    await services.registerAndClaimAttempt(initialPublicationAddress());
    await services.buildAndPublishArtifact(fence);
    if (operation === 'readFinalization' || operation === 'relockFinalization') {
      await publishPreparedAssets(services, fence);
    }
    // A relock rechecks the build its invocation's full read verified.
    const verifiedBuild = operation === 'relockFinalization'
      ? publicationFinalizationCheckpoint(await readFinalizationValue(fence)).build
      : undefined;
    const read = async (transaction: WorkshopDatabaseTransaction) => (
      operation === 'relockFinalization'
        ? await persistence.relockFinalization(transaction, fence, verifiedBuild!)
        : await persistence[operation](transaction, fence)
    );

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
    const error = await unavailableDatabase.transaction(read).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(classifyPublicationFailure('finalization', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
    });
    await expect(inTransaction(read)).resolves.toMatchObject({ ok: true });
  });

  it('rolls back a build seal after failed inventory readback and permits retry', async () => {
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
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
      registryWithoutHandoff,
      [ids.artifactObject, ids.build, ids.artifactObject, ids.build],
      undefined,
      undefined,
      undefined,
      operation => unavailableDatabase.transaction(operation),
    );
    const fence = initialPublicationAddress();
    await services.registerAndClaimAttempt(initialPublicationAddress());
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
    { images: PUBLICATION_MAX_ASSET_OBJECTS },
  ])('seals a $images-image inventory with one guarded multi-row write', async ({ images }) => {
    const captured = await captureZeroImageSealRecord();
    if (images > 0) await seedMaximumInventoryAssetIdentities();
    const record = images === 0 ? captured : withMaximumAssetInventory(captured);
    expect(record.objects).toHaveLength(images + 1);
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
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
        count(*) filter (where updated_by_attempt_id = $2)::int fenced
      from workshop_release_publication_objects
      where release_publication_id = $1
    `, [ids.publication, record.fence.attemptId])).resolves.toMatchObject({
      rows: [{ objects: images + 1, fenced: images + 1 }],
    });
    await expect(inTransaction((transaction) => persistence.readSealedBuild(transaction, record.fence)))
      .resolves.toEqual(sealed);

    await expect(inTransaction((transaction) => (
      persistence.listUnverifiedAssetObjectIds(transaction, record.fence)
    ))).resolves.toEqual({ ok: true, value: sealed.value.assets.map(({ objectId }) => objectId) });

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

  it('keeps sealed plan counts positive and tied to their seal independently of policy', async () => {
    const setPlan = (count: number, hash: string | null) => withReplicaFixtureWrites(testDatabase.database, () => (
      testDatabase.database.query(`
        update workshop_release_publications
        set object_plan_count = $2, object_plan_hash = $3, object_plan_sealed_at = created_at
        where release_publication_id = $1 returning object_plan_count
      `, [ids.publication, count, hash])
    ));
    const invalid = { code: '23514', constraint: 'workshop_release_publications_object_plan_shape' };
    const hash = 'a'.repeat(64);
    await expect(setPlan(0, hash)).rejects.toMatchObject(invalid);
    await expect(setPlan(1, null)).rejects.toMatchObject(invalid);
    // A future plan with 2,048 images and an artifact fits the same storage.
    expect((await setPlan(2049, hash)).rows).toEqual([{ object_plan_count: 2049 }]);
  });

  it('refuses a gap in the inventory before writing the seal', async () => {
    const record = await captureZeroImageSealRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await expect(inTransaction(transaction => persistence.sealBuild(transaction, {
      ...record,
      objects: record.objects.map(object => ({ ...object, ordinal: 1 })),
    }))).resolves.toMatchObject({ ok: false, code: 'object_conflict' });
    expect(await readSealedInventoryCounts()).toEqual({ objects: 0, builds: 0, sealed: false });
  });

  it('rolls back a failed maximum-image seal completely and permits retry', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord(),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    // The last image repeats the first image's bytes under its own asset
    // identity; the ledger's per-publication uniqueness rejects it mid-statement.
    const [first] = record.objects;
    const conflicting: SealPublicationBuildRecord = {
      ...record,
      objects: record.objects.map((object, index) => (
        index === PUBLICATION_MAX_ASSET_OBJECTS - 1 && object.object.kind === 'asset' && first?.object.kind === 'asset'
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
      objects: PUBLICATION_MAX_OBJECTS,
      builds: 1,
      sealed: true,
    });
  });

  it('applies the publication-object row guard to every row of a multi-row insert', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord(),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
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
    // Only the final row claims a provider-written status before sealing.
    await expect(insertRows(withLastRow({ status: 'written' })))
      .rejects.toMatchObject({ code: '23514' });
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0 });

    await expect(insertRows(withLastRow({ ordinal: -1 }))).rejects.toMatchObject({
      code: '23514', constraint: 'workshop_release_publication_objects_inventory',
    });
    // SQL accepts future inventories. The service enforces the current plan.
    await insertRows(withLastRow({ ordinal: 4096 }));
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: PUBLICATION_MAX_OBJECTS });
  });

  it('continues to reject corrupted frozen Submission content', async () => {
    const services = createStepService(registryWithoutHandoff);
    const fence = initialPublicationAddress();
    await services.registerAndClaimAttempt(initialPublicationAddress());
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
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readPlanning(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('resolves mixed frozen asset sources by their exact release and asset pair', async () => {
    const { facts, inherited, planning } = await seedMixedFrozenAssetSources();

    await expect(planning()).resolves.toMatchObject({
      ok: true, value: { assets: expect.arrayContaining([
        expect.objectContaining({ assetId: facts.assetId, access: 'private', etag: 'publication-asset-source-etag' }),
        ...inherited.map(source => expect.objectContaining({
          assetId: `asset_${source.assetId}`, access: 'public', etag: source.etag,
        })),
      ]) },
    });
  });

  it('refuses an inherited asset whose metadata another release holds', async () => {
    const { inherited, mixedContent, replaceSubmission, planning } = await seedMixedFrozenAssetSources();
    const displaced = structuredClone(mixedContent);
    const displacedSource = displaced.data.assets[`asset_${inherited[0]!.assetId}`]!.source;
    if (displacedSource.kind !== 'inherited_release') throw new Error('Expected inherited source');
    displacedSource.releaseId = inherited[1]!.releaseId;

    await replaceSubmission(displaced);

    await expect(planning()).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('keeps the validation cause when frozen mixed-source content is invalid', async () => {
    const { mixedContent, replaceSubmission, planning } = await seedMixedFrozenAssetSources();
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
  });

  it('refuses an inherited asset its release no longer holds', async () => {
    const { inherited, planning } = await seedMixedFrozenAssetSources();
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
    const service = createStepService(registryWithoutHandoff);
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'pending', attempts: [{ status: 'pending' }],
    });
    const fence = initialPublicationAddress();
    await service.registerAndClaimAttempt(fence);
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'running', canRetry: false, attempts: [{ status: 'running' }],
    });
    await service.buildAndPublishArtifact(fence);
    await publishPreparedAssets(service, fence);
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await inTransaction(async transaction => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(read.code);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(lock.code);
      const finalized = await persistence.finalizeReleasePostCas(transaction, {
        fence, finalization: read.value, publishedAt: lock.value.publishedAt,
      }, async () => null);
      if (!finalized.ok) throw new Error(finalized.code);
    });
    await expect(createWorkshopPublicationReconciliationService(
      'preview', inTransaction, registryWithoutHandoff,
    ).listUnsettled()).resolves.toEqual([]);
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'succeeded', canRetry: false, releaseId: ids.plannedRelease,
      attempts: [{ status: 'succeeded' }],
    });
  });

  it('fails list and detail closed when the aggregate fences another attempt', async () => {
    const services = createStepService(registryWithoutHandoff);
    const publication = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await expect(services.registerAndClaimAttempt(initialPublicationAddress()))
      .resolves.toEqual({ status: 'acquired' });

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

  it('reads publication status without reading its frozen build plan', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set input_envelope = '{"schemaVersion":4,"data":{"poison":true}}'::jsonb
        where release_publication_id = $1
      `, [ids.publication]);
    });
    const queries: QueryLogEntry[] = [];

    const status = await inLoggedTransaction(testDatabase.database, queries, (transaction) => (
      publication.readStatus(transaction, ids.publication)
    ));

    expect(status).toMatchObject({
      ok: true,
      value: {
        status: 'pending',
        canRetry: false,
        packageId,
        version: draft.version,
        attempts: [{ status: 'pending' }],
      },
    });
    expect(queries.filter(({ query }) => query.includes(frozenPayloadColumns.plan))).toEqual([]);
    await expect(inTransaction(transaction => publication.claimAttempt(
      transaction, initialPublicationAddress(),
    ))).resolves.toMatchObject({ ok: false, code: 'data_integrity' });
  });

  it('fails execution closed when a canonical BuildPlan drifts from relational approval lineage and reports a non-retryable status', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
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

    const address = initialPublicationAddress();
    await expect(inTransaction(transaction => publication.claimAttempt(
      transaction, address,
    ))).resolves.toMatchObject({ ok: false, code: 'data_integrity' });
    await createStepService(registryWithoutHandoff).recordExecutionFailure({
      address,
      phase: 'register_attempt',
      failure: {
        code: 'PUBLICATION_INPUT_INVALID',
        classification: 'source_integrity',
        retryable: false,
        safeMessage: 'Frozen publication data is inconsistent',
      },
    });
    await expect(testDatabase.database.query(`
      select status, started_at
      from workshop_publication_attempts where attempt_id = $1
    `, [address.attemptId])).resolves.toMatchObject({
      rows: [{ status: 'failed', started_at: null }],
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed',
      canRetry: false,
      attempts: [{
        failure: { data: { code: 'PUBLICATION_INPUT_INVALID', retryable: false } },
      }],
    });
  });

  it('enumerates and reads only unverified asset work by stable object identity', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(registryWithoutHandoff);
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    const fence = initialPublicationAddress();
    await expect(services.registerAndClaimAttempt(initialPublicationAddress())).resolves.toEqual({ status: 'acquired' });
    await sealPublicationAssetLedger(facts, fence);

    const readWork = () => inTransaction((transaction) => (
      persistence.listUnverifiedAssetObjectIds(transaction, fence)
    ));
    const readTask = () => inTransaction((transaction) => (
      persistence.listAssetTasks(transaction, fence, [ids.assetObject])
    ));
    await expect(readWork()).resolves.toEqual({
      ok: true,
      value: [ids.assetObject],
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
          updated_at = statement_timestamp(), updated_by_attempt_id = $6
        where object_id = $1
      `, [ids.assetObject, destination.url, destination.downloadUrl, destination.etag,
        destination.contentType, fence.attemptId]);
    });
    await expect(readWork()).resolves.toMatchObject({
      ok: true,
      value: [ids.assetObject],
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
      value: [],
    });
    await expect(readTask()).resolves.toEqual({ ok: true, value: [] });
  });

  it('refuses an invalid object destination and keeps its validation cause', async () => {
    const { persistence, record } = await plannedAssetObjectRecord();

    const invalidDestination = await inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, destination: { ...record.destination, url: 'invalid-object-url' },
    }));

    expect(invalidDestination).toMatchObject({
      ok: false, code: 'object_conflict', cause: { name: 'ZodError', issues: expect.any(Array) },
    });
    expect(() => unwrapPublicationPersistenceResult(invalidDestination)).toThrow(
      expect.objectContaining({ cause: expect.any(Error) }),
    );
  });

  it('rolls both object ledger transitions back with their transaction', async () => {
    const { persistence, record } = await plannedAssetObjectRecord();
    const lostCommit = new Error('Lost commit');

    await expect(inTransaction(async transaction => {
      unwrapPublicationPersistenceResult(await persistence.recordPublishedObject(transaction, record));
      throw lostCommit;
    })).rejects.toBe(lostCommit);

    await expect(inTransaction(transaction => persistence.listAssetTasks(transaction, record.fence, [ids.assetObject])))
      .resolves.toMatchObject({ ok: true, value: [{ ledger: { status: 'planned', destination: null } }] });
  });

  it('records a published object as verified and replays the exact record', async () => {
    const { persistence, record } = await plannedAssetObjectRecord();

    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified', destination: record.destination } });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified' } });
  });

  it.each([
    {
      label: 'another destination etag',
      change: { destination: { etag: 'displaced-etag' } },
      code: 'object_conflict',
    },
    {
      label: 'another attempt',
      change: { fence: { attemptId: ids.retryAttempt } },
      code: 'fence_lost',
    },
  ] as const)('refuses to replay a verified object record from $label', async ({ change, code }) => {
    const { persistence, record } = await plannedAssetObjectRecord();
    await inTransaction(async transaction => unwrapPublicationPersistenceResult(
      await persistence.recordPublishedObject(transaction, record),
    ));

    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record,
      fence: { ...record.fence, ...('fence' in change ? change.fence : {}) },
      destination: { ...record.destination, ...('destination' in change ? change.destination : {}) },
    }))).resolves.toMatchObject({ ok: false, code });
  });

  it('retains Submission private assets while publication is pending or failed', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      registryWithoutHandoff,
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const readRetention = () => testDatabase.database.query<{
      reference_count: number;
      object_reference_count: number;
      object_state: string;
      private_usage_bytes: number;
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
      gc_outbox_count: 0,
    }];
    await expect(readRetention()).resolves.toMatchObject({ rows: retained });

    await expect(services.registerAndClaimAttempt(initialPublicationAddress()))
      .resolves.toEqual({ status: 'acquired' });
    await services.recordExecutionFailure({
      phase: 'build_artifact',
      address: initialPublicationAddress(),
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

  it.each([
    ['package-shared', undefined],
    ['release-keyed', PUBLICATION_BUILD_PROFILE_V3],
  ] as const)('keeps the PostgreSQL %s asset pathname CHECK in parity with the public builder', async (_layout, buildProfile) => {
    const facts = await seedPublicationAsset({ buildProfile });
    const fence = initialPublicationAddress();
    await expect(createStepService(registryWithoutHandoff).registerAndClaimAttempt(initialPublicationAddress())).resolves.toEqual({ status: 'acquired' });
    await sealPublicationAssetLedger(facts, fence);
    const canonicalPathname = buildProfile === undefined
      ? buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId: ids.packageRecord, sha256: facts.metadata.sha256 })
      : buildWorkshopDymodReleaseAssetPathnameV1({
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

    const sharedPathname = buildWorkshopDymodReleaseAssetPathnameV2({
      packageRecordId: ids.packageRecord, sha256: facts.metadata.sha256,
    });
    const releasePathname = buildWorkshopDymodReleaseAssetPathnameV1({
      packageRecordId: ids.packageRecord, version: draft.version, sha256: facts.metadata.sha256,
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      for (const pathname of [
        sharedPathname.replace(ids.packageRecord, relationTargetPackageRecordId),
        sharedPathname.replace(facts.metadata.sha256, 'a'.repeat(64)),
        `packages/${ids.packageRecord}/${facts.metadata.sha256}.webp`,
        releasePathname.replace(ids.packageRecord, relationTargetPackageRecordId),
        releasePathname.replace(`/releases/${draft.version}/`, '/releases/9.0.0/'),
        releasePathname.replace(facts.metadata.sha256, 'a'.repeat(64)),
      ]) {
        await expect(testDatabase.database.query(`
          update workshop_release_publication_objects
          set pathname = $2
          where object_id = $1
        `, [ids.assetObject, pathname])).rejects.toMatchObject({
          code: '23514',
          constraint: 'workshop_release_publication_objects_pathname',
        });
      }
    });
  });

  it('refuses to materialize a release naming an artifact the sealed inventory does not hold', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);

    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction,
      withDifferentArtifactEtag(record),
      async () => { throw new Error('Invalid release reached Registry finalization'); },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('rolls the materialized release back when Registry finalization fails', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    const registryFailure = new Error('Registry finalization failed');

    await expect(inTransaction(transaction => persistence.finalizeReleasePostCas(
      transaction, record, async () => { throw registryFailure; },
    ))).rejects.toBe(registryFailure);

    await expect(readReleaseCount()).resolves.toBe(0);
  });

  it('withholds success from Registry and rolls everything back when attempt completion fails', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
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
    let statusSeenByRegistry: unknown;

    await expect(inTransaction(async (transaction) => {
      const finalized = await persistence.finalizeReleasePostCas(transaction, record, async () => {
        statusSeenByRegistry = await persistence.readStatus(transaction, ids.publication);
        return null;
      });
      if (!finalized.ok) throw new Error(`Completion failed: ${finalized.code}`);
      return finalized.value;
    })).rejects.toThrow();

    // Registry can observe the materialized release, while core success is
    // withheld until its ledger mutation has completed.
    expect(statusSeenByRegistry).toMatchObject({
      ok: true, value: { status: 'running', releaseId: ids.plannedRelease },
    });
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
  });

  it('materializes the exact release before atomically completing success state', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);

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
    await expect(inTransaction((transaction) => persistence.listOperations(
      transaction,
      {
        allowedPackageTypes: ['mod'],
        query: { packageType: 'all', cursor: null, limit: 20 },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('refuses a finalization replay naming another artifact than the materialized release', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
      await persistence.finalizeReleasePostCas(transaction, record, async () => null),
    ));

    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction,
      withDifferentArtifactEtag(record),
      async () => { throw new Error('Invalid replay reached Registry finalization'); },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('replays an exact finalization without changing the materialized release', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
      await persistence.finalizeReleasePostCas(transaction, record, async () => null),
    ));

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
  });

  it('stores each materialized release entry as an addition with its slot and no target', async () => {
    const record = await lockedFinalizationRecord();
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    await inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
      await persistence.finalizeReleasePostCas(transaction, record, async () => null),
    ));
    const rows = await testDatabase.database.query<Record<string, unknown>>(`
      select operation, target_owner_id, target_entry_id, order_group, ordinal, default_enabled
      from workshop_package_release_entries
    `);
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      expect(row).toMatchObject({ operation: 'add', target_owner_id: null, target_entry_id: null });
      expect(row.order_group).not.toBeNull();
      expect(row.ordinal).not.toBeNull();
      expect(row.default_enabled).not.toBeNull();
    }
  });

  it('projects a replacement with its target and no slot or switch', async () => {
    const { finalization, publishedAt } = await lockedFinalizationRecord();
    const read = structuredClone(finalization);
    const manifest = read.build.data.signedManifest.manifest;
    const content = read.submissionContent.data;
    if (manifest.schemaVersion < 3 || !('contentVersion' in manifest.payload)) throw new Error('Expected a tagged manifest');
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_mountain' };
    const indexed = manifest.payload.entries[entryId]!;
    Object.assign(manifest.payload, {
      contentVersion: 4,
      // Entry-content 4 index entries state their operation.
      entries: {
        ...Object.fromEntries(Object.entries(manifest.payload.entries).map(([id, entry]) => [id, { ...entry, operation: 'add' }])),
        [entryId]: { type: indexed.type, operation: 'replace', path: indexed.path },
      },
      ordering: { ...manifest.payload.ordering, worldbookOrder: [] },
    });
    Object.assign(content, {
      entries: {
        ...content.entries,
        [entryId]: { type: 'worldbook', operation: 'replace', target, patch: [{ op: 'replace', path: '/worldbook/content', value: 'Snow.' }] },
      },
      ordering: { ...content.ordering, worldbookOrder: [] },
    });
    // The release records the build envelope, which carries the same manifest.
    Object.assign((read.build.envelope as { data: typeof read.build.data }).data.signedManifest.manifest.payload, manifest.payload);
    const release = projectPackageRelease(read, publishedAt);
    expect(release.entries.find((entry) => entry.entryId === entryId)).toEqual({
      entryId,
      kind: 'worldbook',
      operation: 'replace',
      target,
      archivePath: indexed.path,
      contentHash: expect.any(String),
      byteLength: expect.any(Number),
    });
    // Replacements sort after every addition.
    expect(release.entries.at(-1)?.entryId).toBe(entryId);
    expect(release.entries.filter(({ operation }) => operation === 'add').length).toBe(release.entries.length - 1);
  });

  it('projects a built-in dependency without a Workshop package record', async () => {
    const { finalization, publishedAt } = await lockedFinalizationRecord();
    const read = structuredClone(finalization);
    const targetId = builtinDlcDefinitions[0]!.packageId;
    const dependencies = { [targetId]: BUNDLE_CORE_VERSION };
    read.build.data.signedManifest.manifest.payload.dependencies = dependencies;
    (read.build.envelope as { data: typeof read.build.data }).data.signedManifest.manifest.payload.dependencies = dependencies;
    Object.assign(read.submissionContent.data, { dependencies });
    expect(projectPackageRelease(read, publishedAt).relations).toEqual([{
      relationKind: 'dependency', targetKind: 'component', targetId,
      versionRange: BUNDLE_CORE_VERSION, targetPackageRecordId: null,
    }]);
  });

  it('refuses a new release that names a card component other than the core', async () => {
    const { finalization, publishedAt } = await lockedFinalizationRecord();
    expect(projectPackageRelease(finalization, publishedAt).relations).toContainEqual(
      expect.objectContaining({ targetKind: 'component', targetId: 'daoyuan.core' }),
    );
    const read = structuredClone(finalization);
    const payload = read.build.data.signedManifest.manifest.payload;
    payload.dependencies = { ...payload.dependencies, 'daoyuan.realm.xuantian': '^5.2.0' };
    (read.build.envelope as { data: typeof read.build.data }).data.signedManifest.manifest.payload.dependencies = payload.dependencies;
    expect(() => projectPackageRelease(read, publishedAt)).toThrow(
      expect.objectContaining({ code: 'PUBLICATION_RELEASE_PROJECTION_INVALID' }),
    );
  });

  it('finalizes a frozen package relation after its target is withdrawn', async () => {
    await seedPackageRelationPublication();
    const services = createStepService(registryWithoutHandoff);
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    const fence = initialPublicationAddress();
    await expect(services.registerAndClaimAttempt(fence)).resolves.toEqual({ status: 'acquired' });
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

    const record = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      expect(read.value.relationPackageRecords).toEqual({
        [relationTargetPackageId]: relationTargetPackageRecordId,
      });
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return { fence, finalization: read.value, publishedAt: lock.value.publishedAt } as const;
    });
    const release = projectPackageRelease(record.finalization, record.publishedAt);
    expect(release.relations).toEqual([{
      relationKind: 'dependency',
      targetKind: 'package',
      targetId: relationTargetPackageId,
      targetPackageRecordId: relationTargetPackageRecordId,
      versionRange: '^1.0.0',
    }]);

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
    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction,
      record,
      async () => { throw new Error('Deleted source reached Registry finalization'); },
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

    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction, record, async () => null,
    ))).resolves.toEqual({
      ok: true,
      value: {
        materialized: { releaseId: ids.plannedRelease, changed: true },
        registry: null,
        completed: { releaseId: ids.plannedRelease, changed: true, cleanupOutboxIds: [] },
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

  it('refuses finalization from the attempt a manual retry replaced', async () => {
    const { initialFence, finalization, publishedAt, persistence } = await lockFinalizationThenRetry();

    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction, { fence: initialFence, finalization, publishedAt }, async () => null,
    ))).resolves.toMatchObject({ ok: false, code: 'fence_lost' });
  });

  it('finalizes from frozen publication facts after a manual retry', async () => {
    const { retryFence, finalization, publishedAt, persistence } = await lockFinalizationThenRetry();

    await expect(inTransaction((transaction) => persistence.finalizeReleasePostCas(
      transaction, { fence: retryFence, finalization, publishedAt }, async () => null,
    ))).resolves.toEqual({
      ok: true,
      value: {
        materialized: { releaseId: ids.plannedRelease, changed: true },
        registry: null,
        completed: { releaseId: ids.plannedRelease, changed: true, cleanupOutboxIds: [] },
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
  });

  it.each([
    ['before the release', 'release.published_at - interval \'1 second\''],
    ['after the attempt finished', 'attempt.finished_at + interval \'1 second\''],
  ])('rejects a workflow completion time %s', async (_label, replacement) => {
    const { retryFence, finalization, publishedAt, persistence } = await lockFinalizationThenRetry();
    await inTransaction(async (transaction) => unwrapPublicationPersistenceResult(
      await persistence.finalizeReleasePostCas(
        transaction, { fence: retryFence, finalization, publishedAt }, async () => null,
      ),
    ));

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
    const services = createStepService(registryWithoutHandoff);
    const initialQuota = await readUnpublishedQuotaState();
    expect(initialQuota).toEqual({
      unpublished_content_bytes: canonicalBytes(submissionEnvelope),
      unpublished_private_blob_bytes: fixtureEntryContentBytes(),
      allocation_count: 1,
      private_object_quota_released: null,
    });
    const claimed = await services.registerAndClaimAttempt(initialPublicationAddress());
    expect(claimed).toEqual({ status: 'acquired' });
    await services.recordExecutionFailure({
      phase: 'build_artifact',
      address: initialPublicationAddress(),
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure',
      },
    });
    const failed = await readPublicationStatus(ids.publication);
    expect(failed).toMatchObject({ status: 'failed', canRetry: true });
    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
    });
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    })).resolves.toEqual({ status: 'acquired' });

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
      entries: withoutEntryOperations(Object.fromEntries(Object.entries(entries).filter(([, entry]) => !('source' in entry)))),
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
    const services = createStepService(registryWithoutHandoff, [ids.artifactObject, ids.build, publicationFixtureUuid(0x421)], undefined, () => {
      writes += 1;
      if (writes === 1) throw new Error('Interrupted private upload after sealing');
    });
    const initialFence = initialPublicationAddress();
    await services.registerAndClaimAttempt(initialPublicationAddress());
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
    const incomplete = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readSealedBuild(transaction, initialFence));
    expect(incomplete).toMatchObject({ ok: true, value: { artifact: { status: 'planned' } } });
    await services.recordExecutionFailure({ phase: 'build_artifact', address: initialFence, failure: {
      code: 'PUBLICATION_TEST_FAILURE', classification: 'infrastructure', retryable: true,
      safeMessage: 'Private artifact upload was interrupted after sealing',
    } });
    await inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      }));
    const retryFence = { ...initialFence, attemptId: ids.retryAttempt };
    await expect(services.registerAndClaimAttempt(retryFence)).resolves.toMatchObject({ status: 'acquired' });
    await expect(services.buildAndPublishArtifact(retryFence)).resolves.toMatchObject({
      artifactSha256: historicalBuild.data.artifact.sha256,
      byteLength: historicalBuild.data.artifact.byteLength,
    });
    expect(writes).toBe(2);
    expect(await readIdentity()).toEqual(originalIdentity);
    const completed = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readSealedBuild(transaction, retryFence));
    expect(completed).toMatchObject({ ok: true, value: { artifact: { status: 'verified' } } });
  });

  it('reuses the first complete build and object identity on a later manual retry', async () => {
    const facts = await seedPublicationAsset();
    let privatePutCount = 0;
    let cryptoResolveCount = 0;
    const services = createStepService(registryWithoutHandoff, [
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
    const initialFence = initialPublicationAddress();
    await expect(services.registerAndClaimAttempt(initialPublicationAddress())).resolves.toEqual({ status: 'acquired' });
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
      phase: 'build_artifact',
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
    });

    const retryFence = {
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    } as const;
    await expect(services.registerAndClaimAttempt(retryFence)).resolves.toEqual({ status: 'acquired' });
    const retriedArtifact = await services.buildAndPublishArtifact(retryFence);
    expect(retriedArtifact).toEqual(initialArtifact);
    expect(privatePutCount).toBe(1);
    expect(cryptoResolveCount).toBe(1);
    await expect(readPersistedIdentity()).resolves.toEqual(initialIdentity);
  });

  it.each<[string, (replay: SealedBuildReplay) => SealPublicationBuildRecord]>([
    ['an asset dimension', ({ candidate, objects, assetIndex, assetObject }) => ({
      ...candidate,
      objects: withObjectAt(objects, assetIndex, { ...assetObject, width: assetObject.width + 1 }),
    })],
    ['the artifact digest', ({ candidate, objects, artifactIndex, artifactObject }) => ({
      ...candidate,
      objects: withObjectAt(objects, artifactIndex, { ...artifactObject, sha256: 'f'.repeat(64) }),
    })],
    ['an asset pathname', ({ candidate, objects, assetIndex }) => ({
      ...candidate,
      objects: objects.map((entry, index) => index === assetIndex
        ? { ...entry, pathname: `${entry.pathname}.drift` as typeof entry.pathname }
        : entry),
    })],
    ['the inventory size', ({ candidate, objects }) => ({ ...candidate, objects: objects.slice(0, -1) })],
    ['the inventory hash', ({ candidate }) => ({ ...candidate, objectInventoryHash: 'e'.repeat(64) })],
    ['the signed output', (replay) => ({ ...replay.candidate, build: withDriftedSignedManifest(replay) })],
  ])('rejects a complete build replay that drifts in %s', async (_dimension, drift) => {
    const replay = await sealedBuildReplay();

    await expect(inTransaction((transaction) => (
      replay.persistence.sealBuild(transaction, drift(replay))
    ))).resolves.toEqual({ ok: false, code: 'object_conflict' });
  });

  it('refuses a sealed build whose stored asset object IDs drifted from its inventory', async () => {
    const { persistence, fence, state, persistedBuildEnvelope } = await sealedBuildReplay();
    const assetIdDriftEnvelope = {
      ...persistedBuildEnvelope,
      data: {
        ...persistedBuildEnvelope.data,
        assetObjectIds: [
          ...state.build.data.assetObjectIds,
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
});

describe('approval catalogs that name their CardManifests', () => {
  /**
   * Rewrites the stored plan as Plan v5 with `reference` (by default, the
   * stored catalog's own) and stores `cardManifests` (by default, its rows).
   */
  async function referenceStoredPlan(options: Readonly<{
    reference?: (split: ReturnType<typeof approvalCatalogReference>) => ReturnType<typeof approvalCatalogReference>;
    cardManifests?: readonly ApprovalCardManifestRecord[];
  }> = {}) {
    const { rows: [stored] } = await testDatabase.database.query<{ input_envelope: unknown; input_hash: string }>(`
      select input_envelope, input_hash from workshop_release_publications
      where release_publication_id = $1
    `, [ids.publication]);
    if (!stored) throw new Error('The publication fixture has no stored plan');
    const plan = decodePersistedPublicationBuildPlan(stored.input_envelope, stored.input_hash).data;
    const catalog = approvalCatalogOf(plan, []);
    const split = (options.reference ?? ((value) => value))(approvalCatalogReference(catalog));
    const { approvalCatalog: _embedded, ...planData } = plan as typeof plan & { approvalCatalog?: unknown };
    const envelope = publicationBuildPlanCodec.encode({
      ...planData,
      approvalCatalogReference: split.reference,
      approvalCatalogHash: split.approvalCatalogHash,
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications set input_envelope = $2::jsonb, input_hash = $3
        where release_publication_id = $1
      `, [ids.publication, JSON.stringify(envelope), canonicalHash(envelope)]);
    });
    await inTransaction((transaction) => runPromise(
      storeApprovalCardManifests(transaction, options.cardManifests ?? split.cardManifests),
    ));
    return { catalog, envelope };
  }

  const readPlanning = async () => {
    const fence = initialPublicationAddress();
    await createStepService(registryWithoutHandoff).registerAndClaimAttempt(fence);
    return inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readPlanning(transaction, fence)
    ));
  };

  it('builds from the materialized catalog and seals Build v6 without the CardManifests', async () => {
    const { catalog, envelope } = await referenceStoredPlan();
    expect(envelope.schemaVersion).toBe(5);

    const fence = await sealFinalizablePublication();
    const planning = await inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readPlanning(transaction, fence)
    ));
    const { rows: [sealed] } = await testDatabase.database.query<{ build_envelope: { schemaVersion: number } }>(
      'select build_envelope from workshop_publication_builds',
    );

    expect(planning).toMatchObject({ ok: true, value: { trustedCatalog: catalog } });
    expect(sealed?.build_envelope.schemaVersion).toBe(6);
    expect(JSON.stringify(sealed?.build_envelope)).not.toContain('"cardManifests"');
  });

  it.each([
    ['names a CardManifest that is not stored', () => ({
      reference: (split: ReturnType<typeof approvalCatalogReference>) => ({
        ...split,
        reference: { ...split.reference, cardManifestHashes: ['e'.repeat(64)] },
      }),
      cardManifests: [],
    })],
    ['names a stored CardManifest that does not match its hash', () => {
      const manifestHash = 'f'.repeat(64);
      return {
        reference: (split: ReturnType<typeof approvalCatalogReference>) => ({
          ...split,
          reference: { ...split.reference, cardManifestHashes: [manifestHash] },
        }),
        cardManifests: [{ manifestHash, manifestEnvelope: { schemaVersion: 1, data: {} } }],
      };
    }],
  ])('fails planning closed when the plan %s', async (_case, options) => {
    await referenceStoredPlan(options());

    await expect(readPlanning()).resolves.toMatchObject({
      ok: false, code: 'data_integrity', cause: { name: 'ApprovalCatalogIntegrityError' },
    });
  });

  it.each([
    ['update', "update workshop_approval_card_manifests set manifest_envelope = '{}'::jsonb"],
    ['delete', 'delete from workshop_approval_card_manifests'],
  ])('refuses to %s a stored CardManifest', async (_case, statement) => {
    await referenceStoredPlan();

    await expect(testDatabase.database.query(statement))
      .rejects.toThrow('Workshop approval CardManifests are immutable');
  });
});

describe('Registry handoff stage', () => {
  const handoffRequestId = publicationFixtureUuid(0x9b0);

  /** Claims the initial attempt with Publication bound to a Registry that has not accepted it yet. */
  async function claimBeforeHandoff() {
    const registry = createRegistryHandoffFake();
    const { services } = createObservableStepService({ registryHandoff: registry.handoff });
    await services.registerAndClaimAttempt(initialPublicationAddress());
    const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction, registry.handoff);
    return Object.freeze({ registry, services, recovery });
  }

  it.each([
    { accepted: false, listed: [{ ...initialPublicationAddress(), attemptStatus: 'running' }] },
    { accepted: true, listed: [] },
  ])('scans a running attempt only while Registry has not accepted it (accepted: $accepted)', async ({ accepted, listed }) => {
    const { registry, recovery } = await claimBeforeHandoff();
    if (accepted) registry.accept(ids.publication, handoffRequestId);

    await expect(recovery.listUnsettled()).resolves.toEqual(listed);
  });

  it('leaves an attempt Registry accepted after the terminal scan for Registry to settle', async () => {
    const { registry, recovery } = await claimBeforeHandoff();
    const [running] = await recovery.listUnsettled();
    if (!running) throw new Error('Expected the running attempt in the scan');
    registry.accept(ids.publication, handoffRequestId);

    await expect(recovery.settleTerminal(running)).resolves.toBe('handed_off');
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
      attempts: [{ status: 'running' }],
    });
  });

  it('refuses to fail an attempt Registry accepted', async () => {
    const { registry, services } = await claimBeforeHandoff();
    registry.accept(ids.publication, handoffRequestId);

    await expect(services.recordExecutionFailure({
      phase: 'build_artifact',
      address: initialPublicationAddress(),
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'A build invocation failed after the handoff',
      },
    })).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
      attempts: [{ status: 'running' }],
    });
  });
});

describe('Publication build replay reads', () => {
  it.each([false, true])('checks for a sealed build without loading the frozen plan (sealed: %s)', async (sealed) => {
    const services = createStepService(registryWithoutHandoff);
    const fence = initialPublicationAddress();
    await services.registerAndClaimAttempt(fence);
    if (sealed) await services.buildAndPublishArtifact(fence);
    const statements: ReturnedRowsEntry[] = [];

    const read = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readSealedBuild(transaction, fence)
    ));

    expect(frozenPayloadRowsRead(statements)).toMatchObject({ plan: 0, build: sealed ? 1 : 0 });
    expect(read).toMatchObject({ ok: true, value: sealed ? { build: { hash: await readBuildHash() } } : null });
  });
});

describe('Publication finalization reads', () => {
  it('reads the sealed build and frozen submission once and never the frozen plan when reading finalization', async () => {
    const fence = await sealFinalizablePublication();
    const statements: ReturnedRowsEntry[] = [];

    const read = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readFinalization(transaction, fence)
    ));

    expect(frozenPayloadRowsRead(statements)).toEqual({ build: 1, plan: 0, submission: 1, report: 0 });
    expect(read).toMatchObject({ ok: true, value: { build: { hash: await readBuildHash() } } });
  });

  it('rechecks a verified finalization under lock without transferring a frozen payload', async () => {
    const fence = await sealFinalizablePublication();
    const checkpoint = publicationFinalizationCheckpoint(await readFinalizationValue(fence));
    const statements: ReturnedRowsEntry[] = [];

    const relocked = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).relockFinalization(transaction, fence, checkpoint.build)
    ));

    if (!relocked.ok) throw new Error(`Finalization relock failed: ${relocked.code}`);
    expect(publicationFinalizationIdentity(relocked.value)).toBe(checkpoint.identity);
    expect(frozenPayloadRowsRead(statements)).toEqual({ build: 0, plan: 0, submission: 0, report: 0 });
  });

  it('keeps only the identity and lock facts in a finalization checkpoint', async () => {
    const read = await readFinalizationValue(await sealFinalizablePublication());

    const checkpoint = publicationFinalizationCheckpoint(read);

    expect(checkpoint.build).not.toHaveProperty('envelope');
    expect(checkpoint.build.data.buildPlan.data).not.toHaveProperty('approvalCatalog');
    expect(Object.keys(checkpoint).sort()).toEqual(['build', 'identity', 'relationPackageRecords']);
    expect(checkpoint.identity).toBe(publicationFinalizationIdentity(read));
  });

  it('reports a changed object ledger to the recheck', async () => {
    const fence = await sealFinalizablePublication();
    const checkpoint = publicationFinalizationCheckpoint(await readFinalizationValue(fence));
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set etag = 'rewritten-artifact-etag'
        where release_publication_id = $1 and kind = 'artifact'
      `, [ids.publication]);
    });

    const relocked = await relock(fence, checkpoint.build);

    if (!relocked.ok) throw new Error(`Finalization relock failed: ${relocked.code}`);
    expect(publicationFinalizationIdentity(relocked.value)).not.toBe(checkpoint.identity);
  });

  it.each([
    'relockFinalization',
    'finalizeReleasePostCas',
  ] as const)('fails closed when the locked build is not the verified build (%s)', async (operation) => {
    const fence = await sealFinalizablePublication();
    const verified = await readLockedFinalization(fence);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_builds set build_hash = $2
        where release_publication_id = $1
      `, [ids.publication, 'f'.repeat(64)]);
    });

    await expect(finalizeAfterDrift(operation, fence, verified))
      .resolves.toEqual({ ok: false, code: 'data_integrity' });
    await expect(readReleaseCount()).resolves.toBe(0);
  });

  it('keeps the execution fence on the recheck', async () => {
    const services = createStepService(registryWithoutHandoff);
    const initialFence = initialPublicationAddress();
    await services.registerAndClaimAttempt(initialFence);
    await services.buildAndPublishArtifact(initialFence);
    await publishPreparedAssets(services, initialFence);
    const checkpoint = publicationFinalizationCheckpoint(await readFinalizationValue(initialFence));
    await claimManualRetry(services, initialFence);

    await expect(relock(initialFence, checkpoint.build))
      .resolves.toEqual({ ok: false, code: 'fence_lost' });
  });

  it.each([
    'readFinalization',
    'relockFinalization',
    'finalizeReleasePostCas',
  ] as const)('fails closed when relational approval lineage drifts from the sealed build\'s plan (%s)', async (operation) => {
    const fence = await sealFinalizablePublication();
    const verified = await readLockedFinalization(fence);
    // The plan and its hash stay untouched, so the build still names the plan.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_package_version_workflows set base_release_id = $2
        where work_item_id = $1
      `, [ids.workItem, publicationFixtureUuid(0x758)]);
    });

    const result = await finalizeAfterDrift(operation, fence, verified);

    expect(result).toMatchObject({ ok: false, code: 'data_integrity' });
    await expect(readReleaseCount()).resolves.toBe(0);
  });

  it.each([
    { operation: 'readFinalization', code: 'state_conflict' },
    { operation: 'relockFinalization', code: 'state_conflict' },
    { operation: 'finalizeReleasePostCas', code: 'data_integrity' },
  ] as const)('fails closed when the frozen plan identity no longer matches the sealed build ($operation)', async ({
    operation,
    code,
  }) => {
    const fence = await sealFinalizablePublication();
    const verified = await readLockedFinalization(fence);
    // A coherent plan rewrite whose lineage still equals the relational columns.
    const driftedEnvelope = {
      ...buildPlanEnvelope,
      data: { ...buildPlanEnvelope.data, frozenAt: '2026-07-19T00:00:01.000Z' },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb, input_hash = $3
        where release_publication_id = $1
      `, [ids.publication, JSON.stringify(driftedEnvelope), canonicalHash(driftedEnvelope)]);
    });

    await expect(finalizeAfterDrift(operation, fence, verified))
      .resolves.toEqual({ ok: false, code });
    await expect(readReleaseCount()).resolves.toBe(0);
  });

  it.each([
    ['envelope', `submission_candidate_envelope = jsonb_set(
      submission_candidate_envelope, '{data,summary}', '"Corrupted content"'::jsonb
    )`],
    ['payload bytes', 'submission_payload_bytes = submission_payload_bytes + 1'],
  ] as const)('rejects a frozen Submission whose stored identity no longer matches when reading finalization (%s)', async (_label, assignment) => {
    const fence = await sealFinalizablePublication();
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs set ${assignment}
        where validation_run_id = $1
      `, [ids.validationRun]);
    });

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readFinalization(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('accepts a backfilled frozen Submission that keeps its recorded identity when reading finalization', async () => {
    const fence = await sealFinalizablePublication();
    const unmarked = await readFinalizationValue(fence);
    const stored = unmarked.submissionContent.data.entries[regexEntryId];
    if (stored === undefined || stored.operation !== 'add' || !('source' in stored) || stored.source.kind !== 'draft_private') {
      throw new Error('Expected a draft-private Regex reference fixture');
    }
    // The backfilled v3 form: only the moved body is a marker naming its
    // resource. Shipped v3 content predates entry operations.
    const markedEnvelope = {
      schemaVersion: 3,
      data: {
        ...submissionEnvelope.data,
        contentVersion: 3,
        entries: {
          ...withoutEntryOperations(submissionEnvelope.data.entries),
          [regexEntryId]: {
            type: 'regex',
            content: legacyEntryContentMarker(stored.source, {
              name: stored.name,
              enabled: stored.enabled,
              localId: 'localId' in stored ? stored.localId : null,
            }),
          },
        },
      },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs set submission_candidate_envelope = $2::jsonb
        where validation_run_id = $1
      `, [ids.validationRun, JSON.stringify(markedEnvelope)]);
    });

    const read = await readFinalizationValue(fence);

    expect(read.submissionContent).toMatchObject({
      envelope: markedEnvelope,
      hash: unmarked.submissionContent.hash,
      payloadBytes: unmarked.submissionContent.payloadBytes,
    });
    expect(read.submissionContent.data).toEqual(unmarked.submissionContent.data);
  });

  it.each([
    'materializes',
    'replays',
  ] as const)('completes post-CAS finalization from the transaction\'s verified read without re-reading frozen payloads (%s)', async (mode) => {
    const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
    const fence = await sealFinalizablePublication();
    const finalize = async (transaction: WorkshopDatabaseTransaction) => {
      const read = unwrapPublicationPersistenceResult(
        await persistence.readFinalization(transaction, fence),
      );
      const lock = unwrapPublicationPersistenceResult(
        await persistence.lockFinalization(transaction, fence, read),
      );
      return unwrapPublicationPersistenceResult(await persistence.finalizeReleasePostCas(
        transaction,
        { fence, finalization: read, publishedAt: lock.publishedAt },
        async () => null,
      ));
    };
    if (mode === 'replays') await inTransaction(finalize);
    const statements: ReturnedRowsEntry[] = [];

    const finalized = await inRowCountedTransaction(testDatabase.database, statements, finalize);

    const changed = mode === 'materializes';
    expect(frozenPayloadRowsRead(statements)).toEqual({ build: 1, plan: 0, submission: 1, report: 0 });
    expect(finalized).toMatchObject({
      materialized: { releaseId: ids.plannedRelease, changed },
      completed: { releaseId: ids.plannedRelease, changed, cleanupOutboxIds: [] },
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'succeeded', releaseId: ids.plannedRelease,
    });
  });
});

type PublicationAddress = Readonly<{
  releasePublicationId: string;
  attemptId: string;
}>;

type ImageRow = Readonly<{
  object_id: string;
  release_publication_id: string;
  version: string;
  status: string;
  pathname: string;
  url: string | null;
  download_url: string | null;
  etag: string | null;
  content_type: string | null;
  written_at: Date | null;
  verified_at: Date | null;
  updated_at: Date;
  updated_by_attempt_id: string;
}>;

async function readImageRows(): Promise<readonly ImageRow[]> {
  const result = await testDatabase.database.query<ImageRow>(`
    select object_id, release_publication_id, version, status, pathname, url,
      download_url, etag, content_type, written_at, verified_at, updated_at,
      updated_by_attempt_id
    from workshop_release_publication_objects
    where kind = 'asset'
    order by object_id
  `);
  return result.rows;
}

async function imageRow(objectId: string): Promise<ImageRow> {
  const row = (await readImageRows()).find((candidate) => candidate.object_id === objectId);
  if (!row) throw new Error(`Expected image row ${objectId}`);
  return row;
}

/** The fixture publication with one image, sealed under the current plan. */
async function sealSharedImagePublication() {
  const facts = await seedPublicationAsset();
  const observable = createObservableStepService({
    registryHandoff: registryWithoutHandoff,
    generatedObjectIds: [
      ids.assetObject, ids.artifactObject, ids.build,
      publicationFixtureUuid(0x441), publicationFixtureUuid(0x442), publicationFixtureUuid(0x443),
    ],
    privateSource: { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
  });
  const fence = initialPublicationAddress();
  await observable.services.registerAndClaimAttempt(fence);
  await observable.services.buildAndPublishArtifact(fence);
  const pathname = buildWorkshopDymodReleaseAssetPathnameV2({
    packageRecordId: ids.packageRecord,
    sha256: facts.metadata.sha256,
  });
  return { facts, fence, pathname, ...observable };
}

async function finalizePublication(fence: PublicationAddress) {
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  return inTransaction(async (transaction) => {
    const read = await persistence.readFinalization(transaction, fence);
    if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
    const lock = await persistence.lockFinalization(transaction, fence, read.value);
    if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
    const release = projectPackageRelease(read.value, lock.value.publishedAt);
    const finalized = await persistence.finalizeReleasePostCas(
      transaction,
      { fence, finalization: read.value, publishedAt: lock.value.publishedAt },
      () => recordRegistryReleaseHandoff(transaction, release),
    );
    if (!finalized.ok) throw new Error(`Finalization failed: ${finalized.code}`);
    return release;
  });
}

function reuse(fence: PublicationAddress) {
  return inTransaction((transaction) => (
    createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).reuseVerifiedSharedAssets(transaction, fence)
  ));
}

describe('package-shared publication images', () => {
  it('adopts the image an earlier release verified, without Blob work, and finalizes on it', async () => {
    const { facts, fence, pathname, services, blobPlatform } = await sealSharedImagePublication();
    const earlier = await seedStoredSharedImage(facts, { identitySeed: 0x700 });
    const earlierBefore = await imageRow(earlier.objectId);
    await expect(imageRow(ids.assetObject)).resolves.toMatchObject({ status: 'planned', pathname });

    // The step service settles the image in the listing transaction: no asset step exists.
    await expect(services.listUnverifiedAssetObjectIds(fence)).resolves.toEqual({ objectIds: [] });
    const adopted = await imageRow(ids.assetObject);
    expect(adopted).toMatchObject({
      status: 'verified',
      pathname,
      url: earlier.url,
      download_url: earlier.downloadUrl,
      etag: earlier.etag,
      content_type: 'image/webp',
      updated_by_attempt_id: fence.attemptId,
    });
    expect(adopted.written_at).not.toBeNull();
    expect(adopted.verified_at).not.toBeNull();
    await expect(imageRow(earlier.objectId)).resolves.toEqual(earlierBefore);
    // Nothing was uploaded: the in-memory public store never received the object.
    await expect(blobPlatform.publicStore.head(asServerOwnedPathname(pathname))).resolves.toBeNull();

    const release = await finalizePublication(fence);
    expect(release.assets).toEqual([expect.objectContaining({
      objectId: ids.assetObject,
      pathname,
      url: earlier.url,
      downloadUrl: earlier.downloadUrl,
      etag: earlier.etag,
    })]);
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'succeeded',
    });
    await expect(imageRow(earlier.objectId)).resolves.toEqual(earlierBefore);
  });

  it('reports each adopted image once and is idempotent', async () => {
    const { facts, fence } = await sealSharedImagePublication();
    await seedStoredSharedImage(facts, { identitySeed: 0x700 });
    await expect(reuse(fence)).resolves.toEqual({ ok: true, value: { reusedCount: 1 } });
    await expect(reuse(fence)).resolves.toEqual({ ok: true, value: { reusedCount: 0 } });
  });

  it('never adopts a different image of the package and uploads changed bytes to a new key', async () => {
    const { facts, fence, pathname, services, blobPlatform } = await sealSharedImagePublication();
    const otherSha = 'c'.repeat(64);
    const other = await seedStoredSharedImage(facts, { identitySeed: 0x700, sha256: otherSha });
    expect(other.pathname).not.toBe(pathname);

    await expect(reuse(fence)).resolves.toEqual({ ok: true, value: { reusedCount: 0 } });
    await expect(imageRow(ids.assetObject)).resolves.toMatchObject({ status: 'planned', url: null });
    await expect(publishPreparedAssets(services, fence)).resolves.toEqual({ verifiedCount: 1 });
    await expect(imageRow(ids.assetObject)).resolves.toMatchObject({
      status: 'verified',
      url: `${publicOrigin}/${pathname}`,
    });
    await expect(blobPlatform.publicStore.head(asServerOwnedPathname(pathname))).resolves.toMatchObject({
      pathname,
      size: facts.metadata.byteLength,
    });
  });

  it.each([
    ['another package', (sha256: string) => ({ packageRecordId: relationTargetPackageRecordId, sha256 })],
    ['another environment', () => ({ environment: 'production' as const })],
    ['another public origin', () => ({ publicOrigin: 'https://workshop-other.public.blob.example.test' })],
    ['an unverified upload', () => ({ status: 'written' as const })],
  ] as const)('never adopts the same bytes stored by %s', async (_label, variation) => {
    const { facts, fence } = await sealSharedImagePublication();
    const candidate = await seedStoredSharedImage(facts, {
      identitySeed: 0x700,
      ...variation(facts.metadata.sha256),
    });
    const candidateBefore = await imageRow(candidate.objectId);

    await expect(reuse(fence)).resolves.toEqual({ ok: true, value: { reusedCount: 0 } });
    await expect(imageRow(ids.assetObject)).resolves.toMatchObject({ status: 'planned', url: null });
    await expect(imageRow(candidate.objectId)).resolves.toEqual(candidateBefore);
  });

  it('reads one stored row for an image that several earlier releases share', async () => {
    const { facts, fence, pathname } = await sealSharedImagePublication();
    await seedStoredSharedImage(facts, {
      identitySeed: 0x700, version: '0.5.0', publicOrigin: 'https://workshop-other.public.blob.example.test',
    });
    for (const [index, version] of ['0.6.0', '0.7.0', '0.8.0'].entries()) {
      await seedStoredSharedImage(facts, { identitySeed: 0x710 + index * 0x10, version });
    }
    const statements: ReturnedRowsEntry[] = [];

    await expect(inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
      createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).reuseVerifiedSharedAssets(transaction, fence)
    ))).resolves.toEqual({ ok: true, value: { reusedCount: 1 } });
    expect(statements.filter(({ query }) => query.includes('"verified_at" asc')).map(({ rowCount }) => rowCount))
      .toEqual([1]);
    await expect(imageRow(ids.assetObject)).resolves.toMatchObject({
      status: 'verified', url: `${publicOrigin}/${pathname}`,
    });
  });

  it('fails a stale fence closed and changes nothing', async () => {
    const { facts, fence } = await sealSharedImagePublication();
    await seedStoredSharedImage(facts, { identitySeed: 0x700 });
    const before = await readImageRows();
    await expect(reuse({ ...fence, attemptId: ids.retryAttempt }))
      .resolves.toMatchObject({ ok: false, code: 'fence_lost' });
    await expect(readImageRows()).resolves.toEqual(before);
  });

  it('lets publications share a package image key while release-scoped keys stay unique', async () => {
    const { facts } = await sealSharedImagePublication();
    const first = await seedStoredSharedImage(facts, { identitySeed: 0x700, version: '0.8.0' });
    const second = await seedStoredSharedImage(facts, { identitySeed: 0x710, version: '0.9.0' });
    // The fixture publication's planned row names the same key as well.
    await expect(readImageRows()).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ object_id: ids.assetObject, pathname: first.pathname }),
      expect.objectContaining({ object_id: first.objectId, pathname: first.pathname }),
      expect.objectContaining({ object_id: second.objectId, pathname: first.pathname }),
    ]));

    const releasePathname = buildWorkshopDymodReleaseAssetPathnameV1({
      packageRecordId: ids.packageRecord, version: '0.9.0', sha256: facts.metadata.sha256,
    });
    const artifactPathname = buildReleaseArtifactBlobPathname({
      packageRecordId: ids.packageRecord, version: '0.9.0',
    });
    // Release-scoped rows of two publications with the same version name one key.
    const insertObject = (objectId: string, releasePublicationId: string, kind: 'asset' | 'artifact') => (
      withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
        insert into workshop_release_publication_objects (
          object_id, release_publication_id, ordinal, build_plan_hash,
          object_inventory_hash, package_record_id, version, kind, asset_id,
          environment, store, store_identity, public_origin, pathname, blob_id,
          sha256, byte_length, normalizer_version, mime_type, width, height,
          blur_data_url, status, updated_by_attempt_id
        ) values (
          $1, $2, 0, $3, $3, $4, '0.9.0', $5::workshop_publication_object_kind,
          case when $5 = 'asset' then $6::uuid end, 'preview',
          case when $5 = 'asset' then 'public' else 'private' end,
          case when $5 = 'asset' then 'workshop-preview-blob-public' else 'workshop-preview-blob-private' end,
          $7, case when $5 = 'asset' then $8 else $9 end,
          case when $5 = 'asset' then 'sha256:' || $10 end, $10, $11,
          case when $5 = 'asset' then 'static-lossless-webp-v3' end,
          case when $5 = 'asset' then 'image/webp' else 'application/octet-stream' end,
          case when $5 = 'asset' then 64 end, case when $5 = 'asset' then 64 end,
          case when $5 = 'asset' then $12 end, 'planned', $13
        )
      `, [
        objectId, releasePublicationId, 'd'.repeat(64), ids.packageRecord, kind, ids.asset,
        publicOrigin, releasePathname, artifactPathname, facts.metadata.sha256,
        facts.metadata.byteLength, facts.metadata.blurDataURL, ids.initialAttempt,
      ]))
    );
    for (const [kind, seed] of [['asset', 0x720], ['artifact', 0x730]] as const) {
      await insertObject(publicationFixtureUuid(seed), publicationFixtureUuid(seed + 1), kind);
      await expect(insertObject(
        publicationFixtureUuid(seed + 2), publicationFixtureUuid(seed + 3), kind,
      )).rejects.toMatchObject({
        code: '23505',
        constraint: 'workshop_release_publication_objects_release_destination_unique',
      });
    }
  });

  it('keeps the earlier release image intact across a failed attempt and its manual retry', async () => {
    const { facts, fence, pathname, services, blobPlatform } = await sealSharedImagePublication();
    const earlier = await seedStoredSharedImage(facts, { identitySeed: 0x700 });
    const earlierBefore = await imageRow(earlier.objectId);
    await expect(services.listUnverifiedAssetObjectIds(fence)).resolves.toEqual({ objectIds: [] });
    await services.recordExecutionFailure({
      phase: 'prepare_registry_publication',
      address: fence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication failed after adopting a stored image',
      },
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({ status: 'failed' });
    const adopted = await imageRow(ids.assetObject);
    expect(adopted).toMatchObject({ status: 'verified', etag: earlier.etag });
    await expect(imageRow(earlier.objectId)).resolves.toEqual(earlierBefore);

    await inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.retryAttempt,
    }));
    const retryFence = { ...fence, attemptId: ids.retryAttempt };
    await expect(services.registerAndClaimAttempt(retryFence)).resolves.toEqual({ status: 'acquired' });
    await services.buildAndPublishArtifact(retryFence);
    await expect(services.listUnverifiedAssetObjectIds(retryFence)).resolves.toEqual({ objectIds: [] });
    await expect(imageRow(ids.assetObject)).resolves.toEqual(adopted);
    await finalizePublication(retryFence);

    await expect(imageRow(earlier.objectId)).resolves.toEqual(earlierBefore);
    await expect(blobPlatform.publicStore.head(asServerOwnedPathname(pathname))).resolves.toBeNull();
  });
});

/** A correctly classified integrity failure: the store held other bytes at a planned key. */
const terminalIntegrityFailure = classifyPublicationFailure(
  'artifact_build',
  new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT'),
).failure;
const retryableFailure = {
  code: 'PUBLICATION_TEST_FAILURE',
  classification: 'infrastructure',
  retryable: true,
  safeMessage: 'Publication integration failure',
} as const;
const recoveryAuditEventId = publicationFixtureUuid(0x7b0);

/** Claims the initial attempt and records `failure` as its outcome. */
async function failInitialAttempt(
  failure: typeof terminalIntegrityFailure | typeof retryableFailure,
) {
  const services = createStepService(registryWithoutHandoff);
  await services.registerAndClaimAttempt(initialPublicationAddress());
  await services.recordExecutionFailure({
    phase: 'build_artifact',
    address: initialPublicationAddress(),
    failure,
  });
  return services;
}

function recoverPublication(
  options: Readonly<{ terminalAttemptId?: string; actor?: typeof actor }> = {},
) {
  return inTransaction((transaction) => registerWorkshopPublicationManualRetry(
    options.actor ?? actor,
    transaction,
    {
      releasePublicationId: ids.publication,
      clientRequestId: ids.retryAttempt,
      terminalAttemptId: options.terminalAttemptId ?? ids.initialAttempt,
    },
    () => recoveryAuditEventId,
  ));
}

async function readRecoveryAuditEvents() {
  const result = await testDatabase.database.query<{
    event_id: string;
    event_type: string;
    actor_profile_id: string;
    details_envelope: unknown;
  }>(`
    select event_id, event_type, actor_profile_id, details_envelope
    from workshop_package_audit_events
    where package_record_id = $1 and event_id <> $2
    order by occurred_at, event_id
  `, [ids.packageRecord, ids.decisionAudit]);
  return result.rows;
}

/** An earlier public release of the fixture package, as its first publication left it. */
async function seedPublishedEarlierRelease(): Promise<string> {
  const releaseId = publicationFixtureUuid(0x7a0);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      update workshop_packages set first_published_at = '2026-07-18T00:00:00Z'
      where package_record_id = $1
    `, [ids.packageRecord]);
    await testDatabase.database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, '0.9.0', 'Snow', 'The earlier public release.',
        array['story']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $6, 1, 'Ed25519', 'preview-key', 'preview', $7,
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z'
      )
    `, [
      releaseId,
      publicationFixtureUuid(0x7a1),
      publicationFixtureUuid(0x7a2),
      ids.packageRecord,
      '5'.repeat(64),
      '6'.repeat(64),
      publicationFixtureUuid(0x7a3),
    ]);
  });
  return releaseId;
}

async function readReleaseRow(releaseId: string) {
  const result = await testDatabase.database.query(
    'select * from workshop_package_releases where release_id = $1',
    [releaseId],
  );
  return result.rows[0];
}

describe('recovery from a terminal publication failure', () => {
  it('audits the recovery and keeps the terminal attempt beside the new one', async () => {
    await failInitialAttempt(terminalIntegrityFailure);

    await expect(recoverPublication()).resolves.toEqual({ changed: true });

    await expect(readRecoveryAuditEvents()).resolves.toEqual([{
      event_id: recoveryAuditEventId,
      event_type: 'publication_terminal_recovery_registered',
      actor_profile_id: actor.profileId,
      details_envelope: {
        schemaVersion: 1,
        data: {
          releasePublicationId: ids.publication,
          failedAttemptId: ids.initialAttempt,
          attemptId: ids.retryAttempt,
        },
      },
    }]);
    const status = await readPublicationStatus(ids.publication);
    expect(status.attempts.map((attempt) => ({
      attemptId: attempt.attemptId,
      reason: attempt.reason,
      status: attempt.status,
      failure: attempt.failure?.data.code ?? null,
    }))).toEqual([
      { attemptId: ids.initialAttempt, reason: 'initial', status: 'failed', failure: terminalIntegrityFailure.code },
      { attemptId: ids.retryAttempt, reason: 'manual_retry', status: 'pending', failure: null },
    ]);
  });

  it('publishes an update of a published package through recovery after an integrity failure', async () => {
    const earlierReleaseId = await seedPublishedEarlierRelease();
    const earlierRelease = await readReleaseRow(earlierReleaseId);
    const services = await failInitialAttempt(terminalIntegrityFailure);
    await recoverPublication();
    const recoveryFence = { releasePublicationId: ids.publication, attemptId: ids.retryAttempt };

    await expect(services.registerAndClaimAttempt(recoveryFence)).resolves.toEqual({ status: 'acquired' });
    await services.buildAndPublishArtifact(recoveryFence);
    await publishPreparedAssets(services, recoveryFence);
    await finalizePublication(recoveryFence);

    const lineage = await testDatabase.database.query(`
      select publication.status publication_status,
        workflow.status workflow_status,
        (select count(*)::int from workshop_package_version_workflows active
          where active.package_record_id = $2 and active.completed_at is null) active_workflows,
        (select array_agg(release.version order by release.version)
          from workshop_package_releases release
          where release.package_record_id = $2) versions,
        (select decision.outcome from workshop_review_decisions decision
          where decision.decision_id = publication.approval_decision_id) approval,
        (select failed.status from workshop_publication_attempts failed
          where failed.attempt_id = $3) terminal_attempt_status
      from workshop_release_publications publication
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      where publication.release_publication_id = $1
    `, [ids.publication, ids.packageRecord, ids.initialAttempt]);
    expect(lineage.rows).toEqual([{
      publication_status: 'succeeded',
      workflow_status: 'published',
      active_workflows: 0,
      versions: ['0.9.0', draft.version],
      approval: 'approved',
      terminal_attempt_status: 'failed',
    }]);
    await expect(readReleaseRow(earlierReleaseId)).resolves.toEqual(earlierRelease);
  });

  it.each([
    ['a retryable failure, which Retry owns', retryableFailure, ids.initialAttempt],
    ['an attempt other than the latest terminal one', terminalIntegrityFailure, ids.supersedingAttempt],
  ])('refuses recovery of %s', async (_label, failure, terminalAttemptId) => {
    await failInitialAttempt(failure);

    await expect(recoverPublication({ terminalAttemptId }))
      .rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });
    await expect(readRecoveryAuditEvents()).resolves.toEqual([]);
  });

  it('refuses recovery to a publisher without review access', async () => {
    await failInitialAttempt(terminalIntegrityFailure);

    await expect(recoverPublication({ actor: { ...actor, roles: [] } }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({ attemptCount: 1 });
  });

  it('replays an exact recovery request without another attempt or audit event', async () => {
    await failInitialAttempt(terminalIntegrityFailure);
    await recoverPublication();

    await expect(recoverPublication()).resolves.toEqual({ changed: false });
    await expect(readRecoveryAuditEvents()).resolves.toHaveLength(1);
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({ attemptCount: 2 });
  });

  it('keeps Retry refused after a terminal failure', async () => {
    await failInitialAttempt(terminalIntegrityFailure);

    await expect(inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.retryAttempt,
    }))).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });
  });
});
