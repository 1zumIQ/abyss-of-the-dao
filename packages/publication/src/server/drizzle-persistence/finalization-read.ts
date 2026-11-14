import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  or,
} from 'drizzle-orm';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import semver from 'semver';

import { cardComponentIdSchema } from '@daoyuan/domain/card-manifest';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import type { PublicationBuildData } from '@daoyuan/publication/domain';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPackageReleaseLineage,
  workshopPackageReleases,
  workshopPackages,
  workshopPublicationBuilds,
  workshopPublisherProfiles,
  workshopReleasePublicationObjectLineage,
  workshopSubmissionLineage,
} from '@daoyuan/database/workshop/schema';

import {
  publicationCanonicalIdentity,
} from '../canonical';
import type {
  PublicationCurrentEligibilityLock,
  PublicationFence,
  PublicationFinalizationLock,
  PublicationFinalizationRead,
  PublicationPersistenceResult,
  VerifiedPublicationEnvelope,
} from '../persistence';
import { decodeBuildEnvelope } from './artifact-build';
import {
  canonicalEqual,
  decodePlan,
  exactFence,
  failure,
  iso,
  lockAttempt,
  lockPublication,
  lockPublicationState,
  mapObject,
  readStatementTimestamp,
  success,
} from './shared';

type LockedPublicationPackageFacts = Readonly<{
  sourcePackage: Readonly<{
    packageRecordId: string;
    packageId: string;
    type: WorkshopPackageType;
    ownerProfileId: string | null;
    publisherId: string | null;
    deletedAt: Date | null;
  }>;
  relationPackageRecords: Readonly<Record<string, string>>;
}>;

function publicationRelationTargetIds(
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
): readonly string[] {
  const manifest = build.data.signedManifest.manifest.payload;
  return [...new Set([
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.conflicts),
  ].filter((targetId) => !cardComponentIdSchema.safeParse(targetId).success))]
    .sort(compareBinaryText);
}

/**
 * Locks the mutable authority rows in their global order. The unlocked source
 * hint is used only to discover the MOD owner profile; every identity fact is
 * checked again after the package rows themselves are locked.
 */
async function lockPublicationPackageFacts(
  transaction: WorkshopDatabaseTransaction,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  enforceCurrentEligibility: boolean,
): Promise<PublicationPersistenceResult<LockedPublicationPackageFacts>> {
  const lineage = build.data.buildPlan.data.sourceLineage;
  const manifestPackage = build.data.signedManifest.manifest.payload.package;
  const [sourceHint] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    lineage.packageRecordId,
  ));
  if (!sourceHint) return failure('data_integrity');

  const ownerProfile = sourceHint.type === 'mod' && sourceHint.ownerProfileId !== null
    ? (await transaction.select({
        profileId: workshopPublisherProfiles.profileId,
        publisherId: workshopPublisherProfiles.publisherId,
        status: workshopPublisherProfiles.status,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        sourceHint.ownerProfileId,
      )).for(WORKSHOP_PROFILE_ROW_LOCK))[0]
    : null;
  if (sourceHint.type === 'mod' && ownerProfile === undefined) {
    return failure('data_integrity');
  }

  const relationTargetIds = publicationRelationTargetIds(build);
  const packageCondition = relationTargetIds.length === 0
    ? eq(workshopPackages.packageRecordId, lineage.packageRecordId)
    : or(
        eq(workshopPackages.packageRecordId, lineage.packageRecordId),
        inArray(workshopPackages.packageId, relationTargetIds),
      )!;
  const lockedPackages = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(packageCondition).orderBy(
    asc(workshopPackages.packageRecordId),
  ).for('update');
  const sourcePackage = lockedPackages.find(({ packageRecordId }) => (
    packageRecordId === lineage.packageRecordId
  ));
  if (
    sourcePackage?.packageId !== lineage.packageId
    || sourcePackage.type !== manifestPackage.type
    || sourcePackage.type !== sourceHint.type
    || sourcePackage.ownerProfileId !== sourceHint.ownerProfileId
  ) return failure('data_integrity');
  if (sourcePackage.type === 'mod') {
    if (
      manifestPackage.type !== 'mod'
      || ownerProfile === null
      || ownerProfile === undefined
      || sourcePackage.ownerProfileId !== ownerProfile.profileId
      || sourcePackage.publisherId !== ownerProfile.publisherId
      || manifestPackage.publisherId !== ownerProfile.publisherId
    ) return failure('data_integrity');
    if (enforceCurrentEligibility && ownerProfile.status !== 'active') {
      return failure('state_conflict');
    }
  } else if (
    sourcePackage.ownerProfileId !== null
    || sourcePackage.publisherId !== null
  ) {
    return failure('data_integrity');
  }

  const relationPackageRecords = Object.freeze(Object.fromEntries(
    lockedPackages.flatMap((row) => (
      row.packageRecordId === lineage.packageRecordId || row.packageId === null
        ? []
        : [[row.packageId, row.packageRecordId] as const]
    )),
  ));
  if (
    Object.keys(relationPackageRecords).length !== relationTargetIds.length
    || relationTargetIds.some((packageId) => relationPackageRecords[packageId] === undefined)
  ) return failure('data_integrity');
  if (enforceCurrentEligibility) {
    if (sourcePackage.deletedAt !== null) return failure('state_conflict');
    const dependencyTargetIds = Object.keys(
      build.data.signedManifest.manifest.payload.dependencies,
    ).filter((targetId) => !cardComponentIdSchema.safeParse(targetId).success);
    const packageById = new Map(lockedPackages.flatMap((row) => (
      row.packageId === null ? [] : [[row.packageId, row] as const]
    )));
    if (dependencyTargetIds.some((targetId) => (
      packageById.get(targetId)?.deletedAt !== null
    ))) return failure('state_conflict');
  }
  return success(Object.freeze({
    sourcePackage: Object.freeze({
      ...sourcePackage,
      packageId: lineage.packageId,
    }),
    relationPackageRecords,
  }));
}

function exactExistingReleaseLineage(
  row: Pick<
    typeof workshopPackageReleaseLineage.$inferSelect,
    | 'releaseId'
    | 'releasePublicationId'
    | 'approvalDecisionId'
    | 'submissionId'
    | 'packageRecordId'
    | 'workItemId'
    | 'snapshotId'
    | 'snapshotHash'
    | 'validationRunId'
    | 'rulesetVersion'
    | 'reportHash'
    | 'contentHash'
    | 'packageId'
    | 'version'
  >,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
): boolean {
  const lineage = build.data.buildPlan.data.sourceLineage;
  return row.releaseId === build.data.buildPlan.data.plannedReleaseId
    && row.releasePublicationId === lineage.releasePublicationId
    && row.approvalDecisionId === lineage.approvalDecisionId
    && row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.validationRunId === lineage.validationRunId
    && row.rulesetVersion === lineage.rulesetVersion
    && row.reportHash === lineage.reportHash
    && row.contentHash === lineage.contentHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version;
}

export async function lockCurrentEligibility(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationRead,
): Promise<PublicationPersistenceResult<PublicationCurrentEligibilityLock>> {
  const packageFacts = await lockPublicationPackageFacts(
    transaction,
    read.build,
    true,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!canonicalEqual(
    packageFacts.value.relationPackageRecords,
    read.relationPackageRecords,
  )) return failure('data_integrity');

  const plan = read.build.data.buildPlan.data;
  const lineage = plan.sourceLineage;
  if (lineage.releasePublicationId !== fence.releasePublicationId) {
    return failure('data_integrity');
  }
  const packageDependencies = Object.entries(
    read.build.data.signedManifest.manifest.payload.dependencies,
  ).flatMap(([targetId, versionRange]) => {
    if (cardComponentIdSchema.safeParse(targetId).success) return [];
    const packageRecordId = read.relationPackageRecords[targetId];
    return packageRecordId === undefined
      ? []
      : [{ targetId, packageRecordId, versionRange }];
  });
  if (packageDependencies.length !== Object.keys(
    read.build.data.signedManifest.manifest.payload.dependencies,
  ).filter((targetId) => !cardComponentIdSchema.safeParse(targetId).success).length) {
    return failure('data_integrity');
  }

  const dependencyPackageRecordIds = packageDependencies.map(({ packageRecordId }) => (
    packageRecordId
  ));
  const collisionCondition = or(
    eq(workshopPackageReleases.releasePublicationId, fence.releasePublicationId),
    eq(workshopPackageReleases.releaseId, plan.plannedReleaseId),
    and(
      eq(workshopPackageReleases.packageRecordId, lineage.packageRecordId),
      eq(workshopPackageReleases.version, lineage.version),
    ),
    dependencyPackageRecordIds.length === 0
      ? undefined
      : inArray(workshopPackageReleases.packageRecordId, dependencyPackageRecordIds),
  )!;
  const lockedReleaseIds = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(collisionCondition).orderBy(
    asc(workshopPackageReleases.packageRecordId),
    asc(workshopPackageReleases.releaseId),
  ).for('update');
  const lockedReleases = lockedReleaseIds.length === 0
    ? []
    : await transaction.select({
        releaseId: workshopPackageReleases.releaseId,
        releasePublicationId: workshopPackageReleases.releasePublicationId,
        packageRecordId: workshopPackageReleases.packageRecordId,
        packageId: workshopPackages.packageId,
        version: workshopPackageReleases.version,
        yankedAt: workshopPackageReleases.yankedAt,
      }).from(workshopPackageReleases).innerJoin(
        workshopPackages,
        eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
      ).where(inArray(
        workshopPackageReleases.releaseId,
        lockedReleaseIds.map(({ releaseId }) => releaseId),
      ));

  const sourceCollisions = lockedReleases.filter((row) => (
    row.releasePublicationId === fence.releasePublicationId
    || row.releaseId === plan.plannedReleaseId
    || (
      row.packageRecordId === lineage.packageRecordId
      && row.version === lineage.version
    )
  ));
  if (sourceCollisions.length > 1) return failure('state_conflict');
  if (sourceCollisions.length === 1) {
    const [sourceLineage] = await transaction.select().from(
      workshopPackageReleaseLineage,
    ).where(eq(
      workshopPackageReleaseLineage.releaseId,
      sourceCollisions[0]!.releaseId,
    ));
    if (!sourceLineage || !exactExistingReleaseLineage(sourceLineage, read.build)) {
      return failure('state_conflict');
    }
  }

  for (const dependency of packageDependencies) {
    const satisfiable = lockedReleases.some((release) => (
      release.packageRecordId === dependency.packageRecordId
      && release.packageId === dependency.targetId
      && release.yankedAt === null
      && semver.satisfies(release.version, dependency.versionRange)
    ));
    if (!satisfiable) return failure('state_conflict');
  }
  return success(Object.freeze({ state: 'eligible' }));
}

export async function readFinalization(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationFinalizationRead>> {
  const [unlockedBuildRow] = await transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    fence.releasePublicationId,
  ));
  if (!unlockedBuildRow) return failure('data_integrity');
  let unlockedBuild: VerifiedPublicationEnvelope<PublicationBuildData>;
  try {
    unlockedBuild = decodeBuildEnvelope(unlockedBuildRow);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const lockedPackageFacts = await lockPublicationPackageFacts(
    transaction,
    unlockedBuild,
    false,
  );
  if (!lockedPackageFacts.ok) return lockedPackageFacts;

  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
  const replay = publication.status === 'succeeded'
    && attempt?.status === 'succeeded'
    && attempt.workflowRunId === fence.workflowRunId;
  if (!replay && !exactFence(publication, fence)) return failure('fence_lost');

  let plan: ReturnType<typeof decodePlan>;
  try {
    plan = decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  // Transport/query failures belong to the existing infrastructure retry path.
  // Only failures decoding the returned facts are data-integrity failures.
  const [[buildRow], [submission], objectRows] = await Promise.all([
    transaction.select().from(workshopPublicationBuilds).where(eq(
      workshopPublicationBuilds.releasePublicationId,
      fence.releasePublicationId,
    )).for('update'),
    transaction.select().from(workshopSubmissionLineage).where(eq(
      workshopSubmissionLineage.submissionId,
      publication.submissionId,
    )),
    transaction.select().from(workshopReleasePublicationObjectLineage).where(eq(
      workshopReleasePublicationObjectLineage.releasePublicationId,
      fence.releasePublicationId,
    )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)),
  ]);
  try {
    if (
      !buildRow
      || !submission
      || submission.contentEnvelope === null
      || submission.payloadBytes === null
      || submission.contentHash !== publication.contentHash
    ) {
      return failure('data_integrity');
    }
    if (!frozenRecordIdentityMatches(
      submission.contentEnvelope,
      publicationCanonicalIdentity(submission.contentEnvelope),
      { sha256: submission.contentHash, payloadBytes: submission.payloadBytes },
    )) return failure('data_integrity');
    const build = decodeBuildEnvelope(buildRow);
    if (build.hash !== unlockedBuild.hash) return failure('data_integrity');
    const submissionContent = Object.freeze({
      data: submissionContentCodec.decode(submission.contentEnvelope).data,
      envelope: submission.contentEnvelope,
      hash: submission.contentHash,
      payloadBytes: submission.payloadBytes,
    });
    const ledgers = objectRows.map(mapObject);
    const artifact = ledgers.find((ledger) => ledger.object.kind === 'artifact');
    const assets = ledgers.filter((ledger): ledger is PublicationFinalizationRead['assets'][number] => (
      ledger.object.kind === 'asset' && ledger.status === 'verified'
    ));
    if (
      !artifact
      || artifact.status !== 'verified'
      || artifact.object.kind !== 'artifact'
      || artifact.object.sha256 !== build.data.artifact.sha256
      || artifact.object.byteLength !== build.data.artifact.byteLength
      || artifact.objectId !== build.data.artifactObjectId
      || assets.length !== build.data.assetObjectIds.length
      || assets.some(({ objectId }) => !build.data.assetObjectIds.includes(objectId))
      || ledgers.some(({ status }) => status !== 'verified')
      || build.data.buildPlanHash !== publication.inputHash
      || build.data.objectInventoryHash !== publication.objectPlanHash
      || build.data.buildPlan.data.plannedReleaseId !== plan.plannedReleaseId
    ) return failure('state_conflict');

    return success(Object.freeze({
      build,
      submissionContent,
      artifact: artifact as PublicationFinalizationRead['artifact'],
      assets: Object.freeze(assets),
      relationPackageRecords: lockedPackageFacts.value.relationPackageRecords,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

export async function lockFinalization(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationRead,
): Promise<PublicationPersistenceResult<PublicationFinalizationLock>> {
  const packageFacts = await lockPublicationPackageFacts(
    transaction,
    read.build,
    false,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!canonicalEqual(
    packageFacts.value.relationPackageRecords,
    read.relationPackageRecords,
  )) return failure('data_integrity');

  const publication = await lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const current = exactFence(publication, fence);
  if (!current) {
    if (publication.status !== 'succeeded') return failure('fence_lost');
    const attempt = await lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
    if (attempt?.status !== 'succeeded' || attempt.workflowRunId !== fence.workflowRunId) {
      return failure('fence_lost');
    }
  }

  const [existingRelease] = await transaction.select({
    publishedAt: workshopPackageReleases.publishedAt,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.releasePublicationId,
    fence.releasePublicationId,
  )).for('update');
  if (existingRelease) {
    return success(Object.freeze({ publishedAt: iso(existingRelease.publishedAt) }));
  }
  if (packageFacts.value.sourcePackage.deletedAt !== null) {
    return failure('state_conflict');
  }
  if (!current) return failure('data_integrity');
  return success(Object.freeze({
    publishedAt: await readStatementTimestamp(transaction),
  }));
}
