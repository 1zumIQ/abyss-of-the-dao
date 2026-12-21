import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  ne,
  or,
  sql,
} from 'drizzle-orm';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  PUBLICATION_MAX_ASSET_OBJECTS,
  publicationObjectUrl,
} from '@daoyuan/publication/domain/shared';
import {
  type PublicationObjectLedger,
} from '@daoyuan/publication/domain';
import {
  submissionContentCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  validationAssetSourceSchemaV1,
  type ValidationAssetSourceV1,
} from '@daoyuan/domain/submission/validation-snapshot';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleases,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopSubmissionLineage,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { approvalCatalogOf, readApprovalCardManifests } from '../approval-catalog';
import { publicationCanonicalIdentity } from '../canonical';
import type {
  PublicationAssetTask,
  PublicationFence,
  PublicationObjectPublicationRecord,
  PublicationPersistenceResult,
  PublicationPlanningRead,
  PublicationResolvedAssetSource,
} from '../persistence';
import {
  decodePlanEnvelope,
  exactFence,
  failure,
  lockPublication,
  lockPublicationState,
  mapObject,
  success,
  type ObjectRow,
  type PublicationStateRow,
} from './shared';

function metadataFromSource(source: ValidationAssetSourceV1) {
  const metadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
    blurDataURL: source.blurDataURL,
  });
  return metadata.success ? metadata.data : null;
}
function sameMetadata(
  expected: NormalizedPrivateImageMetadataV1,
  actual: NormalizedPrivateImageMetadataV1,
): boolean {
  return sameNormalizedPrivateImageMetadata(expected, actual);
}

function currentMetadata(
  actual: Readonly<{
    normalizerVersion: string;
    blobId: string;
    sha256: string;
    mimeType: string;
    width: number | null;
    height: number | null;
    byteLength: number;
    blurDataUrl: string | null;
  }>,
): NormalizedPrivateImageMetadataV1 | null {
  const metadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: actual.normalizerVersion,
    blobId: actual.blobId,
    sha256: actual.sha256,
    mimeType: actual.mimeType,
    width: actual.width,
    height: actual.height,
    byteLength: actual.byteLength,
    blurDataURL: actual.blurDataUrl,
  });
  return metadata.success ? metadata.data : null;
}

type FrozenSubmissionContent = Readonly<{
  data: StoredSubmissionContentData;
  envelope: unknown;
  hash: string;
  payloadBytes: number;
}>;

const readFrozenSubmissionContent = Effect.fn('publication.read-frozen-submission-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  publication: PublicationStateRow,
): Effect.fn.Return<PublicationPersistenceResult<FrozenSubmissionContent>, unknown> {
  const [submission] = yield* awaitPort(transaction.select().from(
    workshopSubmissionLineage,
  ).where(eq(
    workshopSubmissionLineage.submissionId,
    publication.submissionId,
  )));
  if (
    !submission
    || submission.contentEnvelope === null
    || submission.payloadBytes === null
    || submission.packageRecordId !== publication.packageRecordId
    || submission.workItemId !== publication.workItemId
    || submission.snapshotId !== publication.snapshotId
    || submission.snapshotHash !== publication.snapshotHash
    || submission.validationRunId !== publication.validationRunId
    || submission.rulesetVersion !== publication.rulesetVersion
    || submission.reportHash !== publication.reportHash
    || submission.contentHash !== publication.contentHash
    || submission.packageId !== publication.packageId
    || submission.version !== publication.version
  ) return failure('data_integrity');

  try {
    if (!frozenRecordIdentityMatches(
      submission.contentEnvelope,
      publicationCanonicalIdentity(submission.contentEnvelope),
      { sha256: submission.contentHash, payloadBytes: submission.payloadBytes },
    )) return failure('data_integrity');
    const data = submissionContentCodec.decode(submission.contentEnvelope).data;
    if (
      data.package.id !== publication.packageId
      || data.package.version !== publication.version
    ) return failure('data_integrity');
    return success(Object.freeze({
      data,
      envelope: submission.contentEnvelope,
      hash: submission.contentHash,
      payloadBytes: submission.payloadBytes,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});

const resolveFrozenAssetSources = Effect.fn('publication.resolve-frozen-asset-sources')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  sources: readonly Readonly<{ assetId: string; source: ValidationAssetSourceV1 }>[],
): Effect.fn.Return<readonly PublicationResolvedAssetSource[] | null, unknown> {
  const privateObjectIds = sources.flatMap(({ source }) => (
    source.kind === 'draft_private' ? [source.privateObjectId] : []
  ));
  const inheritedSources = sources.flatMap(({ assetId, source }) => (
    source.kind === 'inherited_release' ? [{ assetId, releaseId: source.releaseId }] : []
  ));
  const privateRows = privateObjectIds.length === 0 ? [] : (yield* awaitPort(transaction.select({
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    pathname: workshopPrivateImageObjects.pathname,
    etag: workshopPrivateImageObjects.etag,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    blobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    blurDataUrl: workshopPrivateImageObjects.blurDataUrl,
  }).from(workshopPrivateImageObjects).where(and(
    inArray(workshopPrivateImageObjects.privateObjectId, privateObjectIds),
    eq(workshopPrivateImageObjects.packageRecordId, packageRecordId),
  ))));
  const inheritedRows = inheritedSources.length === 0 ? [] : (yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    assetRecordId: workshopPackageReleaseAssetLineage.assetId,
    pathname: workshopPackageReleaseAssetLineage.pathname,
    etag: workshopPackageReleaseAssetLineage.etag,
    normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    blurDataUrl: workshopPackageReleaseAssetLineage.blurDataUrl,
    environment: workshopPackageReleases.environment,
  }).from(workshopPackageReleaseAssetLineage).innerJoin(
    workshopPackageReleases,
    and(
      eq(workshopPackageReleases.releaseId, workshopPackageReleaseAssetLineage.releaseId),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssetLineage.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopPackageReleaseAssetLineage.packageRecordId, packageRecordId),
    or(...inheritedSources.map(({ assetId, releaseId }) => and(
      eq(workshopPackageReleaseAssetLineage.releaseId, releaseId),
      eq(workshopPackageReleaseAssetLineage.assetId, assetId.slice('asset_'.length)),
    ))),
  ))));
  const privateById = new Map(privateRows.map(row => [row.privateObjectId, row]));
  const inheritedById = new Map(inheritedRows.map(row => [
    `${row.releaseId}:asset_${row.assetRecordId}`, row,
  ]));
  const resolved: PublicationResolvedAssetSource[] = [];
  for (const { assetId, source: frozen } of sources) {
    const metadata = metadataFromSource(frozen);
    if (metadata === null) return null;
    if (frozen.kind === 'draft_private') {
      const row = privateById.get(frozen.privateObjectId);
      if (
        !row
        || row.state !== 'active'
        || row.etag === null
        || row.environment !== frozen.environment
      ) return null;
      const current = currentMetadata(row);
      if (current === null || !sameMetadata(metadata, current)) return null;
      resolved.push(Object.freeze({
        assetId,
        sourceKind: 'draft_private',
        environment: row.environment,
        access: 'private',
        pathname: row.pathname as ServerOwnedBlobPathname,
        etag: row.etag,
        metadata: current,
      }));
      continue;
    }

    const row = inheritedById.get(`${frozen.releaseId}:${assetId}`);
    if (
      !row
      || row.releaseId !== frozen.releaseId
      || `asset_${row.assetRecordId}` !== frozen.assetId
      || row.environment !== frozen.environment
      || row.etag === null
      || row.normalizerVersion === null
      || row.blobId === null
      || row.sha256 === null
      || row.width === null
      || row.height === null
      || row.byteLength === null
      || row.blurDataUrl === null
    ) return null;
    const current = currentMetadata({
      normalizerVersion: row.normalizerVersion,
      blobId: row.blobId,
      sha256: row.sha256,
      mimeType: row.mimeType,
      width: row.width,
      height: row.height,
      byteLength: row.byteLength,
      blurDataUrl: row.blurDataUrl,
    });
    if (current === null || !sameMetadata(metadata, current)) return null;
    resolved.push(Object.freeze({
      assetId,
      sourceKind: 'inherited_release',
      environment: row.environment,
      access: 'public',
      pathname: row.pathname as ServerOwnedBlobPathname,
      etag: row.etag,
      metadata: current,
    }));
  }
  return Object.freeze(resolved);
});

const readFrozenAssetSource = Effect.fn('publication.read-frozen-asset-source')(function* (
  transaction: WorkshopDatabaseTransaction,
  publication: PublicationStateRow,
  assetId: string,
): Effect.fn.Return<ValidationAssetSourceV1 | null, unknown> {
  if (publication.reportHash === null) return null;
  // Planning validates the complete immutable submission before sealing the
  // inventory. Asset steps only need that source binding; fetching and hashing
  // unrelated README, styles and entries once per image repeats the whole build.
  const [row] = yield* awaitPort(transaction.select({
    schemaVersion: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} -> 'schemaVersion'`,
    source: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} #> array['data', 'assets', ${assetId}, 'source']`,
  }).from(workshopSubmissionLineage).where(and(
    eq(workshopSubmissionLineage.submissionId, publication.submissionId),
    eq(workshopSubmissionLineage.packageRecordId, publication.packageRecordId),
    eq(workshopSubmissionLineage.workItemId, publication.workItemId),
    eq(workshopSubmissionLineage.snapshotId, publication.snapshotId),
    eq(workshopSubmissionLineage.snapshotHash, publication.snapshotHash),
    eq(workshopSubmissionLineage.validationRunId, publication.validationRunId),
    eq(workshopSubmissionLineage.rulesetVersion, publication.rulesetVersion),
    eq(workshopSubmissionLineage.reportHash, publication.reportHash),
    eq(workshopSubmissionLineage.contentHash, publication.contentHash),
    eq(workshopSubmissionLineage.packageId, publication.packageId),
    eq(workshopSubmissionLineage.version, publication.version),
  )));
  // Every submission version freezes the same V1 asset source shape.
  if (!row || ![1, 2, 3, 4].includes(row.schemaVersion as number)) return null;
  const source = validationAssetSourceSchemaV1.safeParse(row.source);
  return source.success ? source.data : null;
});

export const readPlanning = Effect.fn('publication.read-planning')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<PublicationPlanningRead>, unknown> {
  const publication = yield* lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (!exactFence(publication, fence)) {
    return failure('fence_lost');
  }
  let buildPlan: PublicationPlanningRead['buildPlan'];
  try {
    buildPlan = decodePlanEnvelope(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const cardManifests = yield* readApprovalCardManifests(transaction, buildPlan.data);
  let approvalCatalog: PublicationPlanningRead['trustedCatalog'];
  try {
    approvalCatalog = approvalCatalogOf(buildPlan.data, cardManifests);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const frozenContent = yield* readFrozenSubmissionContent(
    transaction,
    publication,
  );
  if (!frozenContent.ok) return frozenContent;
  const submissionContent = frozenContent.value;

  const assetIds = Object.keys(submissionContent.data.assets).sort();
  const assets = yield* resolveFrozenAssetSources(
    transaction,
    publication.packageRecordId,
    assetIds.map(assetId => ({ assetId, source: submissionContent.data.assets[assetId]!.source })),
  );
  if (assets === null || assets.some(asset => (
    asset.metadata.blobId !== submissionContent.data.assets[asset.assetId]!.blobId
  ))) return failure('data_integrity');
  return success(Object.freeze({
    buildPlan,
    submissionContent,
    trustedCatalog: approvalCatalog,
    assets: Object.freeze(assets),
  }));
});

export const listAssetTasks = Effect.fn('publication.list-asset-tasks')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectIds?: readonly string[],
): Effect.fn.Return<PublicationPersistenceResult<readonly PublicationAssetTask[]>, unknown> {
  const publication = yield* lockSealedPublication(transaction, fence);
  if (!publication.ok) return publication;
  if (objectIds?.length === 0) return success(Object.freeze([]));
  const rows = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(and(
    eq(workshopReleasePublicationObjectLineage.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjectLineage.kind, 'asset'),
    inArray(workshopReleasePublicationObjectLineage.status, ['planned', 'written']),
    ...(objectIds === undefined
      ? []
      : [inArray(workshopReleasePublicationObjectLineage.objectId, objectIds)]),
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  let ledgers: readonly PublicationObjectLedger[];
  try {
    ledgers = rows.map(mapObject);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const tasks: PublicationAssetTask[] = [];
  for (const ledger of ledgers) {
    if (ledger.object.kind !== 'asset') return failure('data_integrity');
    const frozen = yield* readFrozenAssetSource(transaction, publication.value, ledger.object.assetId);
    if (!frozen) return failure('data_integrity');
    const sources = yield* resolveFrozenAssetSources(
      transaction,
      publication.value.packageRecordId,
      [{ assetId: ledger.object.assetId, source: frozen }],
    );
    const source = sources?.[0];
    if (!source || !sameMetadata(source.metadata, ledger.object)) {
      return failure('data_integrity');
    }
    tasks.push(Object.freeze({ ledger, source }) as PublicationAssetTask);
  }
  return success(Object.freeze(tasks));
});

/** Package-shared image pathnames: `packages/{packageRecordId}/assets/{sha256}.webp`. */
const sharedImagePathname = sql`split_part(${workshopReleasePublicationObjects.pathname}, '/', 3) = 'assets'`;

/**
 * Settles every planned package-shared image that another publication of the
 * same package and environment already stored and verified, by adopting that
 * object's stored identity. The object is immutable and content-addressed, and
 * only deleting the whole never-released package removes it, which also
 * removes this publication. So the earlier upload, readback and byte-level
 * verification stand, and no Blob is read or written here. An image without
 * such an object stays planned for the ordinary asset step.
 */
export const reuseVerifiedSharedAssets = Effect.fn('publication.reuse-verified-shared-assets')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<Readonly<{ reusedCount: number }>>, unknown> {
  const publication = yield* lockSealedPublication(transaction, fence);
  if (!publication.ok) return publication;
  const locked = yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(workshopReleasePublicationObjects).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.kind, 'asset'),
    eq(workshopReleasePublicationObjects.status, 'planned'),
    sharedImagePathname,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update'));
  if (locked.length === 0) return success(Object.freeze({ reusedCount: 0 }));
  const planned = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(inArray(
    workshopReleasePublicationObjectLineage.objectId,
    locked.map(({ objectId }) => objectId),
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  const first = planned[0];
  if (!first || planned.length !== locked.length) return failure('data_integrity');

  // Verified rows never change, and the package cannot be deleted while this
  // transaction holds one of its publications, so the candidates need no lock.
  const stored = yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
    publicOrigin: workshopReleasePublicationObjects.publicOrigin,
    pathname: workshopReleasePublicationObjects.pathname,
    sha256: workshopReleasePublicationObjects.sha256,
    byteLength: workshopReleasePublicationObjects.byteLength,
    mimeType: workshopReleasePublicationObjects.mimeType,
    url: workshopReleasePublicationObjects.url,
    downloadUrl: workshopReleasePublicationObjects.downloadUrl,
    etag: workshopReleasePublicationObjects.etag,
    contentType: workshopReleasePublicationObjects.contentType,
  }).from(workshopReleasePublicationObjects).where(and(
    eq(workshopReleasePublicationObjects.environment, first.environment),
    eq(workshopReleasePublicationObjects.storeIdentity, first.storeIdentity),
    inArray(workshopReleasePublicationObjects.pathname, planned.map(({ pathname }) => pathname)),
    sharedImagePathname,
    eq(workshopReleasePublicationObjects.packageRecordId, publication.value.packageRecordId),
    ne(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.kind, 'asset'),
    eq(workshopReleasePublicationObjects.status, 'verified'),
  )).orderBy(
    asc(workshopReleasePublicationObjects.verifiedAt),
    asc(workshopReleasePublicationObjects.objectId),
  ));

  const reuses: Readonly<{ objectId: string; storedObjectId: string }>[] = [];
  for (const row of planned) {
    if (
      row.objectInventoryHash !== publication.value.objectPlanHash
      || row.buildPlanHash !== publication.value.inputHash
      || row.environment !== first.environment
      || row.storeIdentity !== first.storeIdentity
    ) return failure('object_conflict');
    const match = stored.find((candidate) => {
      if (
        candidate.pathname !== row.pathname
        || candidate.publicOrigin !== row.publicOrigin
        || candidate.sha256 !== row.sha256
        || candidate.byteLength !== row.byteLength
        || candidate.mimeType !== row.mimeType
        || candidate.url === null
        || candidate.downloadUrl === null
        || candidate.etag === null
        || candidate.contentType !== row.mimeType
      ) return false;
      const destination = expectedDestinationMatches(row, {
        store: 'public',
        url: candidate.url,
        downloadUrl: candidate.downloadUrl,
        etag: candidate.etag,
        contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      });
      return destination.ok && destination.value;
    });
    if (match) reuses.push(Object.freeze({ objectId: row.objectId, storedObjectId: match.objectId }));
  }
  if (reuses.length === 0) return success(Object.freeze({ reusedCount: 0 }));

  // The shipped planned -> written -> verified transitions and their guards
  // still apply; each runs once for the whole set.
  const pairs = sql.join(reuses.map(({ objectId, storedObjectId }) => (
    sql`(${objectId}::uuid, ${storedObjectId}::uuid)`
  )), sql.raw(', '));
  yield* awaitPort(transaction.execute(sql`
    update "workshop_release_publication_objects" as "target"
    set "status" = 'written',
      "url" = "stored"."url",
      "download_url" = "stored"."download_url",
      "etag" = "stored"."etag",
      "content_type" = "stored"."content_type",
      "written_at" = statement_timestamp(),
      "updated_by_attempt_id" = ${fence.attemptId}::uuid,
      "updated_at" = statement_timestamp()
    from (values ${pairs}) as "reuse"("object_id", "stored_object_id")
    inner join "workshop_release_publication_objects" as "stored"
      on "stored"."object_id" = "reuse"."stored_object_id"
      and "stored"."status" = 'verified'
    where "target"."object_id" = "reuse"."object_id"
      and "target"."release_publication_id" = ${fence.releasePublicationId}::uuid
      and "target"."status" = 'planned'
      and "target"."object_inventory_hash" = ${publication.value.objectPlanHash}
  `));
  // Every pair must have advanced: only a row written above can verify here.
  const objectIds = reuses.map(({ objectId }) => objectId);
  const verified = yield* awaitPort(transaction.update(workshopReleasePublicationObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedByAttemptId: fence.attemptId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    inArray(workshopReleasePublicationObjects.objectId, objectIds),
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.status, 'written'),
  )).returning({ objectId: workshopReleasePublicationObjects.objectId }));
  if (verified.length !== reuses.length) return failure('fence_lost');
  const settled = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(inArray(workshopReleasePublicationObjectLineage.objectId, objectIds)));
  try {
    if (
      settled.length !== reuses.length
      || settled.some((row) => mapObject(row).status !== 'verified')
    ) return failure('data_integrity');
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  return success(Object.freeze({ reusedCount: reuses.length }));
});

export const listUnverifiedAssetObjectIds = Effect.fn('publication.list-unverified-asset-object-ids')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<string[]>, unknown> {
  const publication = yield* lockSealedPublication(transaction, fence);
  if (!publication.ok) return publication;
  const assetObjectCount = (publication.value.objectPlanCount ?? 0) - 1;
  if (
    !Number.isSafeInteger(assetObjectCount)
    || assetObjectCount < 0
    || assetObjectCount > PUBLICATION_MAX_ASSET_OBJECTS
  ) return failure('data_integrity');
  const rows = yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(workshopReleasePublicationObjects).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.kind, 'asset'),
    inArray(workshopReleasePublicationObjects.status, ['planned', 'written']),
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)));
  if (rows.length > assetObjectCount) return failure('data_integrity');
  return success(rows.map(({ objectId }) => objectId));
});

const lockObject = Effect.fn('publication.lock-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectId: string,
): Effect.fn.Return<ObjectRow | null, unknown> {
  const [locked] = yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(
    workshopReleasePublicationObjects,
  ).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.objectId, objectId),
  )).for('update'));
  if (!locked) return null;
  const [row] = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(workshopReleasePublicationObjectLineage.objectId, objectId)));
  return row ?? null;
});

const lockSealedPublication = Effect.fn('publication.lock-sealed-publication')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<PublicationStateRow>, unknown> {
  const publication = yield* lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, fence)
    || publication.objectPlanSealedAt === null
    || publication.objectPlanHash === null
  ) return failure('fence_lost');
  return success(publication);
});

function sameDestination(
  row: ObjectRow,
  destination: PublicationObjectPublicationRecord['destination'],
): boolean {
  return row.url === destination.url
    && row.downloadUrl === (
      destination.store === 'public' ? destination.downloadUrl : null
    )
    && row.etag === destination.etag
    && row.contentType === destination.contentType;
}

function expectedDestinationMatches(
  row: ObjectRow,
  destination: PublicationObjectPublicationRecord['destination'],
): PublicationPersistenceResult<boolean> {
  try {
    const ledger = mapObject({
      ...row,
      status: 'written',
      store: destination.store,
      url: destination.url,
      downloadUrl: destination.store === 'public' ? destination.downloadUrl : null,
      etag: destination.etag,
      contentType: destination.contentType,
      writtenAt: row.writtenAt ?? row.updatedAt,
      verifiedAt: null,
    });
    return success(ledger.destination !== null
      && ledger.destination.store === row.store
      && (
        row.store === 'private'
        || ledger.destination.url === publicationObjectUrl(row.publicOrigin, row.pathname)
      ));
  } catch (cause) {
    return failure('object_conflict', cause);
  }
}

export const recordPublishedObject = Effect.fn('publication.record-published-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectPublicationRecord,
): Effect.fn.Return<PublicationPersistenceResult<PublicationObjectLedger>, unknown> {
  const publication = yield* lockSealedPublication(transaction, record.fence);
  if (!publication.ok) return publication;
  let row = yield* lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
  ) return failure('object_conflict');
  const destination = expectedDestinationMatches(row, record.destination);
  if (!destination.ok) return destination;
  if (!destination.value) return failure('object_conflict');
  if (row.status !== 'planned' && !sameDestination(row, record.destination)) {
    return failure('object_conflict');
  }
  // Keep the shipped planned -> written -> verified transitions and triggers,
  // but share the fence and object locks after Blob readback has succeeded.
  if (row.status === 'planned') {
    const [written] = yield* awaitPort(transaction.update(workshopReleasePublicationObjects).set({
      status: 'written',
      url: record.destination.url,
      downloadUrl: record.destination.store === 'public'
        ? record.destination.downloadUrl
        : null,
      etag: record.destination.etag,
      contentType: record.destination.contentType,
      writtenAt: sql`statement_timestamp()`,
      updatedByAttemptId: record.fence.attemptId,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopReleasePublicationObjects.objectId, record.objectId),
      eq(workshopReleasePublicationObjects.status, 'planned'),
      eq(workshopReleasePublicationObjects.objectInventoryHash, publication.value.objectPlanHash!),
    )).returning());
    if (!written) return failure('fence_lost');
    row = { ...written, packageId: row.packageId };
  }
  if (row.status === 'verified') {
    try {
      return success(mapObject(row));
    } catch (cause) {
      return failure('data_integrity', cause);
    }
  }
  if (row.status !== 'written') return failure('state_conflict');
  const [updated] = yield* awaitPort(transaction.update(workshopReleasePublicationObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedByAttemptId: record.fence.attemptId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublicationObjects.objectId, record.objectId),
    eq(workshopReleasePublicationObjects.status, 'written'),
    eq(workshopReleasePublicationObjects.etag, record.destination.etag),
  )).returning());
  if (!updated) return failure('fence_lost');
  try {
    return success(mapObject({ ...updated, packageId: row.packageId }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});
