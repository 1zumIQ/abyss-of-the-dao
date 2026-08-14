import 'server-only';

import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import {
  type PublicationBuildDataV1,
  type PublicationObjectLedgerDataV2,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopPublicationBuilds,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
} from '@/platform/database/schema';

import { decodePersistedPublicationBuild } from '../canonical';
import type {
  FreezePublicationBuildRecord,
  FrozenPublicationBuildResult,
  PublicationArtifactBuildRead,
  PublicationFence,
  PublicationPersistenceResult,
  PublicationVerifiedAsset,
  VerifiedPublicationEnvelope,
} from '../persistence';
import {
  lockObject,
  readPlanning,
  requireSealedLivePublication,
  sameMetadata,
} from './object-planning';
import {
  canonicalEqual,
  failure,
  iso,
  mapObject,
  success,
} from './shared';

export function decodeBuildEnvelope(
  row: typeof workshopPublicationBuilds.$inferSelect,
): VerifiedPublicationEnvelope<PublicationBuildDataV1> {
  const build = decodePersistedPublicationBuild(row.buildEnvelope, row.buildHash).data;
  if (
    build.buildId !== row.buildId
    || build.releasePublicationId !== row.releasePublicationId
    || build.attemptId !== row.attemptId
    || build.generation !== row.generation
    || build.artifactObjectId !== row.artifactObjectId
    || build.buildPlanHash !== row.buildPlanHash
    || build.buildProfileHash !== row.buildProfileHash
    || build.objectInventoryHash !== row.objectInventoryHash
    || build.builtAt !== iso(row.builtAt)
  ) throw new TypeError('Publication build relational identity is invalid');
  return Object.freeze({
    data: build,
    envelope: row.buildEnvelope,
    hash: row.buildHash,
  });
}
export async function readArtifactBuild(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationArtifactBuildRead>> {
  const publication = await requireSealedLivePublication(transaction, fence);
  if (!publication.ok) return publication;
  const planning = await readPlanning(transaction, fence);
  if (!planning.ok) return planning;
  const rows = await transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
  const [buildRow] = await transaction.select().from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    fence.releasePublicationId,
  ));
  try {
    const ledgers = rows.map(mapObject);
    const artifact = ledgers.find(({ object }) => object.kind === 'artifact');
    const assetLedgers = ledgers.filter((ledger): ledger is typeof ledger & {
      object: Extract<PublicationObjectLedgerDataV2['object'], { kind: 'asset' }>;
      status: 'verified';
    } => ledger.object.kind === 'asset' && ledger.status === 'verified');
    if (
      !artifact
      || artifact.object.kind !== 'artifact'
      || assetLedgers.length !== planning.value.assets.length
      || publication.value.objectPlanHash !== artifact.objectInventoryHash
    ) return failure('state_conflict');
    const sourceByAssetId = new Map(planning.value.assets.map((source) => [
      source.assetId,
      source,
    ]));
    const assets: PublicationVerifiedAsset[] = assetLedgers.map((ledger) => {
      const source = sourceByAssetId.get(ledger.object.assetId);
      if (!source || !sameMetadata(source.metadata, ledger.object)) {
        throw new TypeError('Verified publication asset source is inconsistent');
      }
      return Object.freeze({ ledger, source });
    });
    const existingBuild = buildRow ? decodeBuildEnvelope(buildRow) : null;
    if (existingBuild && (
      existingBuild.data.releasePublicationId !== fence.releasePublicationId
      || existingBuild.data.buildPlanHash !== publication.value.inputHash
      || existingBuild.data.objectInventoryHash !== publication.value.objectPlanHash
      || existingBuild.data.artifactObjectId !== artifact.objectId
      || existingBuild.data.buildPlan.data.plannedReleaseId
        !== publication.value.plannedReleaseId
    )) return failure('data_integrity');
    return success(Object.freeze({
      ...planning.value,
      objectInventoryHash: publication.value.objectPlanHash!,
      assets: Object.freeze(assets),
      artifact: artifact as PublicationArtifactBuildRead['artifact'],
      existingBuild,
    }));
  } catch {
    return failure('data_integrity');
  }
}

export async function freezeBuild(
  transaction: WorkshopDatabaseTransaction,
  record: FreezePublicationBuildRecord,
): Promise<PublicationPersistenceResult<FrozenPublicationBuildResult>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const artifactRow = await lockObject(
    transaction,
    record.fence,
    record.build.data.artifactObjectId,
  );
  if (!artifactRow || artifactRow.kind !== 'artifact') return failure('not_found');
  const [existingRow] = await transaction.select().from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  try {
    const build = decodePersistedPublicationBuild(
      record.build.envelope,
      record.build.hash,
    ).data;
    if (!canonicalEqual(build, record.build.data)) return failure('data_integrity');
    if (existingRow) {
      const existingBuild = decodeBuildEnvelope(existingRow);
      const artifact = mapObject(artifactRow);
      const replayCandidate = {
        ...build,
        buildId: existingBuild.data.buildId,
        builtAt: existingBuild.data.builtAt,
      };
      if (
        !canonicalEqual(existingBuild.data, replayCandidate)
        || record.artifactObject.sha256 !== existingBuild.data.artifact.sha256
        || record.artifactObject.byteLength !== existingBuild.data.artifact.byteLength
        || artifact.object.kind !== 'artifact'
        || artifact.object.sha256 !== existingBuild.data.artifact.sha256
        || artifact.object.byteLength !== existingBuild.data.artifact.byteLength
      ) return failure('object_conflict');
      return success(Object.freeze({
        build: existingBuild,
        artifact: artifact as FrozenPublicationBuildResult['artifact'],
      }));
    }
    if (
      build.releasePublicationId !== record.fence.releasePublicationId
      || build.attemptId !== record.fence.attemptId
      || build.generation !== record.fence.generation
      || build.buildPlanHash !== publication.value.inputHash
      || build.objectInventoryHash !== publication.value.objectPlanHash
      || build.buildPlan.data.plannedReleaseId !== publication.value.plannedReleaseId
      || build.artifact.sha256 !== record.artifactObject.sha256
      || build.artifact.byteLength !== record.artifactObject.byteLength
      || artifactRow.status !== 'planned'
      || (artifactRow.sha256 !== null && artifactRow.sha256 !== record.artifactObject.sha256)
      || (artifactRow.byteLength !== null
        && artifactRow.byteLength !== record.artifactObject.byteLength)
    ) return failure('object_conflict');
    const [frozenArtifactRow] = await transaction.update(
      workshopReleasePublicationObjects,
    ).set({
      sha256: record.artifactObject.sha256,
      byteLength: record.artifactObject.byteLength,
      updatedByAttemptId: record.fence.attemptId,
      updatedByGeneration: record.fence.generation,
      updatedByWorkflowRunId: record.fence.workflowRunId,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopReleasePublicationObjects.objectId, artifactRow.objectId),
      eq(workshopReleasePublicationObjects.status, 'planned'),
      isNull(workshopReleasePublicationObjects.sha256),
      isNull(workshopReleasePublicationObjects.byteLength),
    )).returning();
    if (!frozenArtifactRow) {
      throw new Error('Workshop publication artifact identity freeze lost its locked row');
    }
    await transaction.insert(workshopPublicationBuilds).values({
      buildId: build.buildId,
      releasePublicationId: build.releasePublicationId,
      plannedReleaseId: build.buildPlan.data.plannedReleaseId,
      attemptId: build.attemptId,
      generation: build.generation,
      workflowRunId: record.fence.workflowRunId,
      artifactObjectId: build.artifactObjectId,
      buildPlanHash: build.buildPlanHash,
      buildProfileHash: build.buildProfileHash,
      objectInventoryHash: build.objectInventoryHash,
      buildEnvelope: record.build.envelope,
      buildHash: record.build.hash,
      builtAt: new Date(build.builtAt),
      createdAt: new Date(build.builtAt),
    });
    return success(Object.freeze({
      build: record.build,
      artifact: mapObject({
        ...frozenArtifactRow,
        packageId: artifactRow.packageId,
      }) as FrozenPublicationBuildResult['artifact'],
    }));
  } catch (error) {
    if (error instanceof TypeError) return failure('data_integrity');
    throw error;
  }
}
