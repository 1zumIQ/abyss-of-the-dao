import 'server-only';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  privateStoreIdentityForEnvironment,
  publicationObjectPathnameSchema,
} from '@daoyuan/publication/domain/shared';
import {
  type PublicationBuildData,
  type PublicationObjectLedger,
} from '@daoyuan/publication/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPublicationBuilds,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { decodePersistedPublicationBuild } from '../canonical';
import type {
  PublicationPersistenceResult,
  PublicationBuildState,
  SealPublicationBuildRecord,
  SealedPublicationBuildResult,
  VerifiedPublicationEnvelope,
} from '../persistence';
import {
  decodePlan,
  exactFence,
  failure,
  lockPublication,
  lockPublicationState,
  mapObject,
  success,
} from './shared';

/** Reads the current immutable build without regenerating its signed bytes. */
export const readSealedBuild = Effect.fn('publication.read-sealed-build')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: SealPublicationBuildRecord['fence'],
): Effect.fn.Return<PublicationPersistenceResult<PublicationBuildState>, unknown> {
  const publication = yield* lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (!exactFence(publication, fence)) {
    return failure('fence_lost');
  }
  if (publication.objectPlanSealedAt === null) return success(null);

  const [buildRow] = yield* awaitPort(transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    publication.releasePublicationId,
  )).for('update'));
  const rows = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  try {
    if (!buildRow || rows.length !== publication.objectPlanCount) {
      return failure('data_integrity');
    }
    const result = sealedResult(publication,
      decodeBuildEnvelope(buildRow),
      Object.freeze(rows.map(mapObject)),
    );
    return result ? success(result) : failure('data_integrity');
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});

export function decodeBuildEnvelope(
  row: typeof workshopPublicationBuilds.$inferSelect,
): VerifiedPublicationEnvelope<PublicationBuildData> {
  const build = decodePersistedPublicationBuild(row.buildEnvelope, row.buildHash).data;
  if (
    build.buildId !== row.buildId
    || build.releasePublicationId !== row.releasePublicationId
    || build.artifactObjectId !== row.artifactObjectId
    || build.buildPlanHash !== row.buildPlanHash
    || build.buildProfileHash !== row.buildProfileHash
    || build.objectInventoryHash !== row.objectInventoryHash
    || build.builtAt !== row.builtAt.toISOString()
  ) throw new TypeError('Publication build relational identity is invalid');
  return Object.freeze({
    data: build,
    envelope: row.buildEnvelope,
    hash: row.buildHash,
  });
}

function samePlanEntry(
  existing: PublicationObjectLedger,
  candidate: SealPublicationBuildRecord['objects'][number],
): boolean {
  return existing.ordinal === candidate.ordinal
    && existing.pathname === candidate.pathname
    && safeCanonicalJsonEquals(existing.object, candidate.object);
}

type PublicationSealIdentity = Readonly<{
  releasePublicationId: string;
  inputHash: string;
  objectPlanCount: number | null;
  objectPlanHash: string | null;
}>;

function sealedResult(
  publication: PublicationSealIdentity,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  objects: readonly PublicationObjectLedger[],
): SealedPublicationBuildResult | null {
  const artifact = objects.find((object) => object.object.kind === 'artifact');
  const assets = objects.filter((object): object is typeof object & {
    object: Extract<PublicationObjectLedger['object'], { kind: 'asset' }>;
  } => object.object.kind === 'asset');
  const assetObjectIds = assets.map(({ objectId }) => objectId).sort();
  if (
    !artifact
    || artifact.object.kind !== 'artifact'
    || publication.objectPlanCount !== objects.length
    || publication.objectPlanHash !== build.data.objectInventoryHash
    || publication.inputHash !== build.data.buildPlanHash
    || build.data.releasePublicationId !== publication.releasePublicationId
    || build.data.artifactObjectId !== artifact.objectId
    || build.data.artifact.sha256 !== artifact.object.sha256
    || build.data.artifact.byteLength !== artifact.object.byteLength
    || !safeCanonicalJsonEquals(build.data.assetObjectIds, assetObjectIds)
    || objects.some((object) => (
      object.releasePublicationId !== publication.releasePublicationId
      || object.buildPlanHash !== publication.inputHash
      || object.objectInventoryHash !== publication.objectPlanHash
    ))
  ) return null;
  return Object.freeze({
    build,
    artifact: artifact as SealedPublicationBuildResult['artifact'],
    assets: Object.freeze(assets),
  });
}

/** Atomically inserts or exactly replays one complete object inventory and build. */
export const sealBuild = Effect.fn('publication.seal-build')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: SealPublicationBuildRecord,
): Effect.fn.Return<PublicationPersistenceResult<SealedPublicationBuildResult>, unknown> {
  const publication = yield* lockPublication(
    transaction,
    record.fence.releasePublicationId,
  );
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, record.fence)
  ) return failure('fence_lost');

  let plan;
  let candidateBuild: PublicationBuildData;
  try {
    plan = decodePlan(publication);
    candidateBuild = decodePersistedPublicationBuild(
      record.build.envelope,
      record.build.hash,
    ).data;
    if (!safeCanonicalJsonEquals(candidateBuild, record.build.data)) {
      return failure('data_integrity');
    }
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(workshopReleasePublicationObjects).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update'));
  const existingRows = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  const [existingBuildRow] = yield* awaitPort(transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    publication.releasePublicationId,
  )).for('update'));

  if (publication.objectPlanSealedAt !== null) {
    try {
      if (!existingBuildRow) return failure('data_integrity');
      const objects = Object.freeze(existingRows.map(mapObject));
      const existingBuild = decodeBuildEnvelope(existingBuildRow);
      const artifact = objects.find(({ object }) => object.kind === 'artifact');
      const assetObjectIds = objects
        .filter(({ object }) => object.kind === 'asset')
        .map(({ objectId }) => objectId)
        .sort();
      if (
        !artifact
        || publication.objectPlanHash !== record.objectInventoryHash
        || publication.objectPlanCount !== record.objects.length
        || objects.length !== record.objects.length
        || objects.some((object, index) => !samePlanEntry(object, record.objects[index]!))
        || !safeCanonicalJsonEquals(existingBuild.data, {
          ...candidateBuild,
          buildId: existingBuild.data.buildId,
          artifactObjectId: artifact.objectId,
          assetObjectIds,
          builtAt: existingBuild.data.builtAt,
        })
      ) return failure('object_conflict');
      const result = sealedResult(publication, existingBuild, objects);
      return result ? success(result) : failure('data_integrity');
    } catch (cause) {
      return failure('data_integrity', cause);
    }
  }

  const artifact = record.objects.find(({ object }) => object.kind === 'artifact');
  const assets = record.objects.filter(({ object }) => object.kind === 'asset');
  if (
    existingRows.length !== 0
    || existingBuildRow
    || record.objects.some((object, index) => object.ordinal !== index)
    || !artifact
    || record.objects.filter(({ object }) => object.kind === 'artifact').length !== 1
    || candidateBuild.releasePublicationId !== record.fence.releasePublicationId
    || candidateBuild.buildPlanHash !== publication.inputHash
    || candidateBuild.objectInventoryHash !== record.objectInventoryHash
    || candidateBuild.buildPlan.data.plannedReleaseId !== publication.plannedReleaseId
    || candidateBuild.artifactObjectId !== artifact.objectId
    || !safeCanonicalJsonEquals(candidateBuild.assetObjectIds, assets.map(({ objectId }) => objectId).sort())
    || candidateBuild.artifact.sha256 !== artifact.object.sha256
    || candidateBuild.artifact.byteLength !== artifact.object.byteLength
  ) return failure('object_conflict');

  // One multi-row statement keeps the row guard per object while the
  // statement-level trusted-catalog trigger advances once for the inventory.
  yield* awaitPort(transaction.insert(workshopReleasePublicationObjects).values(
    record.objects.map((object) => {
      const descriptor = object.object;
      return {
        objectId: object.objectId,
        releasePublicationId: publication.releasePublicationId,
        ordinal: object.ordinal,
        buildPlanHash: publication.inputHash,
        objectInventoryHash: record.objectInventoryHash,
        packageRecordId: publication.packageRecordId,
        version: publication.version,
        kind: descriptor.kind,
        assetId: descriptor.kind === 'asset'
          ? descriptor.assetId.slice('asset_'.length)
          : null,
        environment: plan.environment,
        store: descriptor.kind === 'artifact' ? 'private' as const : 'public' as const,
        storeIdentity: descriptor.kind === 'artifact'
          ? privateStoreIdentityForEnvironment(plan.environment)
          : plan.publicStoreIdentity,
        publicOrigin: plan.publicOrigin,
        pathname: publicationObjectPathnameSchema.parse(object.pathname),
        blobId: descriptor.kind === 'asset' ? descriptor.blobId : null,
        sha256: descriptor.sha256,
        byteLength: descriptor.byteLength,
        normalizerVersion: descriptor.kind === 'asset'
          ? descriptor.normalizerVersion
          : null,
        mimeType: descriptor.kind === 'asset'
          ? descriptor.mimeType
          : DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
        width: descriptor.kind === 'asset' ? descriptor.width : null,
        height: descriptor.kind === 'asset' ? descriptor.height : null,
        blurDataUrl: descriptor.kind === 'asset' ? descriptor.blurDataURL : null,
        status: 'planned' as const,
        updatedByAttemptId: record.fence.attemptId,
        createdAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      };
    }),
  ));
  yield* awaitPort(transaction.insert(workshopPublicationBuilds).values({
    buildId: candidateBuild.buildId,
    releasePublicationId: candidateBuild.releasePublicationId,
    plannedReleaseId: candidateBuild.buildPlan.data.plannedReleaseId,
    attemptId: record.fence.attemptId,
    artifactObjectId: candidateBuild.artifactObjectId,
    buildPlanHash: candidateBuild.buildPlanHash,
    buildProfileHash: candidateBuild.buildProfileHash,
    objectInventoryHash: candidateBuild.objectInventoryHash,
    buildEnvelope: record.build.envelope,
    buildHash: record.build.hash,
    builtAt: new Date(candidateBuild.builtAt),
    createdAt: new Date(candidateBuild.builtAt),
  }));
  const [sealed] = yield* awaitPort(transaction.update(workshopReleasePublications).set({
    objectPlanCount: record.objects.length,
    objectPlanHash: record.objectInventoryHash,
    objectPlanSealedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, publication.releasePublicationId),
    isNull(workshopReleasePublications.objectPlanSealedAt),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId }));
  if (!sealed) return failure('fence_lost');

  const rows = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  try {
    const result = sealedResult({
      ...publication,
      objectPlanCount: record.objects.length,
      objectPlanHash: record.objectInventoryHash,
    }, record.build, Object.freeze(rows.map(mapObject)));
    return result ? success(result) : failure('data_integrity');
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});
