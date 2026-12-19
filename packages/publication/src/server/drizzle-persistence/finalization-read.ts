import 'server-only';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import {
  and,
  asc,
  eq,
  inArray,
  or,
} from 'drizzle-orm';
import { workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import semver from 'semver';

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
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  publicationCanonicalIdentity,
} from '../canonical';
import type {
  PublicationBuildFacts,
  PublicationCurrentEligibilityLock,
  PublicationFence,
  PublicationFinalizationFacts,
  PublicationFinalizationIdentityFacts,
  PublicationFinalizationLock,
  PublicationFinalizationRead,
  PublicationPersistenceResult,
  VerifiedPublicationEnvelope,
} from '../persistence';
import { decodeBuildEnvelope } from './artifact-build';
import {
  exactFence,
  failure,
  lockAttempt,
  lockPublicationState,
  mapObject,
  publicationPlanMatchesLineage,
  readStatementTimestamp,
  success,
  type ObjectRow,
  type PublicationStateRow,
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

/**
 * Whether a signed relation names a package. The other relation targets are
 * the core and, in historical releases, card components: neither has a
 * package row.
 */
function isPackageRelationTarget(targetId: string): boolean {
  return workshopPackageTypeOf(targetId) !== undefined;
}

function publicationRelationTargetIds(
  build: PublicationBuildFacts,
): readonly string[] {
  const manifest = build.data.signedManifest.manifest.payload;
  return [...new Set([
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.conflicts),
  ].filter(isPackageRelationTarget))]
    .sort(compareBinaryText);
}

/**
 * Locks the mutable authority rows in their global order. The unlocked source
 * hint is used only to discover the MOD owner profile; every identity fact is
 * checked again after the package rows themselves are locked.
 */
const lockPublicationPackageFacts = Effect.fn('publication.lock-publication-package-facts')(function* (
  transaction: WorkshopDatabaseTransaction,
  build: PublicationBuildFacts,
  enforceCurrentEligibility: boolean,
): Effect.fn.Return<PublicationPersistenceResult<LockedPublicationPackageFacts>, unknown> {
  const lineage = build.data.buildPlan.data.sourceLineage;
  const manifestPackage = build.data.signedManifest.manifest.payload.package;
  const [sourceHint] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    lineage.packageRecordId,
  )));
  if (!sourceHint) return failure('data_integrity');

  const ownerProfile = sourceHint.type === 'mod' && sourceHint.ownerProfileId !== null
    ? (yield* awaitPort(transaction.select({
        profileId: workshopPublisherProfiles.profileId,
        publisherId: workshopPublisherProfiles.publisherId,
        status: workshopPublisherProfiles.status,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        sourceHint.ownerProfileId,
      )).for(WORKSHOP_PROFILE_ROW_LOCK)))[0]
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
  const lockedPackages = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(packageCondition).orderBy(
    asc(workshopPackages.packageRecordId),
  ).for('update'));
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
    ).filter(isPackageRelationTarget);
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
});

/** The existing release's lineage, without its build or plan payloads. */
const existingReleaseLineageColumns = {
  releaseId: workshopPackageReleaseLineage.releaseId,
  releasePublicationId: workshopPackageReleaseLineage.releasePublicationId,
  approvalDecisionId: workshopPackageReleaseLineage.approvalDecisionId,
  submissionId: workshopPackageReleaseLineage.submissionId,
  packageRecordId: workshopPackageReleaseLineage.packageRecordId,
  workItemId: workshopPackageReleaseLineage.workItemId,
  snapshotId: workshopPackageReleaseLineage.snapshotId,
  snapshotHash: workshopPackageReleaseLineage.snapshotHash,
  validationRunId: workshopPackageReleaseLineage.validationRunId,
  rulesetVersion: workshopPackageReleaseLineage.rulesetVersion,
  reportHash: workshopPackageReleaseLineage.reportHash,
  contentHash: workshopPackageReleaseLineage.contentHash,
  packageId: workshopPackageReleaseLineage.packageId,
  version: workshopPackageReleaseLineage.version,
};

function exactExistingReleaseLineage(
  row: Pick<
    typeof workshopPackageReleaseLineage.$inferSelect,
    keyof typeof existingReleaseLineageColumns
  >,
  build: PublicationBuildFacts,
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

export const lockCurrentEligibility = Effect.fn('publication.lock-current-eligibility')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationFacts,
): Effect.fn.Return<PublicationPersistenceResult<PublicationCurrentEligibilityLock>, unknown> {
  const packageFacts = yield* lockPublicationPackageFacts(
    transaction,
    read.build,
    true,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!safeCanonicalJsonEquals(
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
    if (!isPackageRelationTarget(targetId)) return [];
    const packageRecordId = read.relationPackageRecords[targetId];
    return packageRecordId === undefined
      ? []
      : [{ targetId, packageRecordId, versionRange }];
  });
  if (packageDependencies.length !== Object.keys(
    read.build.data.signedManifest.manifest.payload.dependencies,
  ).filter(isPackageRelationTarget).length) {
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
  const lockedReleaseIds = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(collisionCondition).orderBy(
    asc(workshopPackageReleases.packageRecordId),
    asc(workshopPackageReleases.releaseId),
  ).for('update'));
  const lockedReleases = lockedReleaseIds.length === 0
    ? []
    : (yield* awaitPort(transaction.select({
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
      ))));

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
    const [sourceLineage] = yield* awaitPort(transaction.select(existingReleaseLineageColumns).from(
      workshopPackageReleaseLineage,
    ).where(eq(
      workshopPackageReleaseLineage.releaseId,
      sourceCollisions[0]!.releaseId,
    )));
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
});

type LockedFinalizationState = Readonly<{
  publication: PublicationStateRow;
  relationPackageRecords: Readonly<Record<string, string>>;
}>;

/**
 * Takes the finalization locks in the global profile -> packages ->
 * publication -> attempt order and enforces the execution fence. A replay of
 * the attempt that already succeeded is admitted.
 */
const lockFinalizationState = Effect.fn('publication.lock-finalization-state')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  build: PublicationBuildFacts,
): Effect.fn.Return<PublicationPersistenceResult<LockedFinalizationState>, unknown> {
  const lockedPackageFacts = yield* lockPublicationPackageFacts(transaction, build, false);
  if (!lockedPackageFacts.ok) return lockedPackageFacts;

  const publication = yield* lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = yield* lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
  const replay = publication.status === 'succeeded'
    && attempt?.status === 'succeeded';
  if (!replay && !exactFence(publication, fence)) return failure('fence_lost');
  return success(Object.freeze({
    publication,
    relationPackageRecords: lockedPackageFacts.value.relationPackageRecords,
  }));
});

function selectLockedBuildIdentity(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
) {
  return transaction.select({
    buildId: workshopPublicationBuilds.buildId,
    buildHash: workshopPublicationBuilds.buildHash,
  }).from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    releasePublicationId,
  )).for('update');
}

function selectObjectRows(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
) {
  return transaction.select().from(workshopReleasePublicationObjectLineage).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal));
}

type LockedBuildIdentity = Readonly<{ buildId: string; buildHash: string }>;

/**
 * Builds are insert-only (workshop_guard_publication_build), so the build this
 * invocation verified in full stands for the locked row with the same
 * identity. Its embedded plan, hash-verified with it, must still name the
 * publication's relational approval lineage.
 */
function lockedBuildMatches(
  build: PublicationBuildFacts,
  publication: PublicationStateRow,
  lockedBuild: LockedBuildIdentity,
): boolean {
  return lockedBuild.buildHash === build.hash
    && lockedBuild.buildId === build.data.buildId
    && publicationPlanMatchesLineage(publication, build.data.buildPlan.data);
}

/** Verifies the sealed object inventory against the build and publication. */
function verifyFinalizationLedgers(
  build: PublicationBuildFacts,
  publication: PublicationStateRow,
  objectRows: readonly ObjectRow[],
): PublicationPersistenceResult<Pick<PublicationFinalizationRead, 'artifact' | 'assets'>> {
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
  ) return failure('state_conflict');
  return success(Object.freeze({
    artifact: artifact as PublicationFinalizationRead['artifact'],
    assets: Object.freeze(assets),
  }));
}

export const readFinalization = Effect.fn('publication.read-finalization')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<PublicationFinalizationRead>, unknown> {
  // The only build payload read: the locked recheck below compares identities.
  const [unlockedBuildRow] = yield* awaitPort(transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    fence.releasePublicationId,
  )));
  if (!unlockedBuildRow) return failure('data_integrity');
  let build: VerifiedPublicationEnvelope<PublicationBuildData>;
  try {
    build = decodeBuildEnvelope(unlockedBuildRow);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const locked = yield* lockFinalizationState(transaction, fence, build);
  if (!locked.ok) return locked;
  const { publication, relationPackageRecords } = locked.value;

  // Transport/query failures belong to the existing infrastructure retry path.
  // Only failures decoding the returned facts are data-integrity failures.
  const [[lockedBuild], [submission], objectRows] = yield* Effect.all([awaitPort(selectLockedBuildIdentity(transaction, fence.releasePublicationId)), awaitPort(transaction.select({
      contentEnvelope: workshopSubmissionLineage.contentEnvelope,
      contentHash: workshopSubmissionLineage.contentHash,
      payloadBytes: workshopSubmissionLineage.payloadBytes,
    }).from(workshopSubmissionLineage).where(eq(
      workshopSubmissionLineage.submissionId,
      publication.submissionId,
    ))), awaitPort(selectObjectRows(transaction, fence.releasePublicationId))], { concurrency: 'unbounded' });
  try {
    if (!lockedBuild || !lockedBuildMatches(build, publication, lockedBuild)) {
      return failure('data_integrity');
    }
    if (
      !submission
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
    const submissionContent = Object.freeze({
      data: submissionContentCodec.decode(submission.contentEnvelope).data,
      envelope: submission.contentEnvelope,
      hash: submission.contentHash,
      payloadBytes: submission.payloadBytes,
    });
    const ledgers = verifyFinalizationLedgers(build, publication, objectRows);
    if (!ledgers.ok) return ledgers;

    return success(Object.freeze({
      build,
      submissionContent,
      artifact: ledgers.value.artifact,
      assets: ledgers.value.assets,
      relationPackageRecords,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});

/**
 * Re-takes readFinalization's locks and rechecks every immutable identity with
 * narrow locked reads; it transfers no frozen payload. Every returned value
 * comes from the locked rows, so a caller compares its identity with the one
 * its own full read produced.
 *
 * The frozen Submission envelope is not checked again: the full read of the
 * same invocation verified it, and frozen validation-run envelopes are
 * append-only history.
 */
export const relockFinalization = Effect.fn('publication.relock-finalization')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  build: PublicationBuildFacts,
): Effect.fn.Return<PublicationPersistenceResult<PublicationFinalizationIdentityFacts>, unknown> {
  const locked = yield* lockFinalizationState(transaction, fence, build);
  if (!locked.ok) return locked;
  const { publication, relationPackageRecords } = locked.value;

  // Transport/query failures belong to the existing infrastructure retry path.
  const [[lockedBuild], [submission], objectRows] = yield* Effect.all([awaitPort(selectLockedBuildIdentity(transaction, fence.releasePublicationId)), awaitPort(transaction.select({
      contentHash: workshopSubmissionLineage.contentHash,
      payloadBytes: workshopSubmissionLineage.payloadBytes,
    }).from(workshopSubmissionLineage).where(eq(
      workshopSubmissionLineage.submissionId,
      publication.submissionId,
    ))), awaitPort(selectObjectRows(transaction, fence.releasePublicationId))], { concurrency: 'unbounded' });
  try {
    if (!lockedBuild || !lockedBuildMatches(build, publication, lockedBuild)) {
      return failure('data_integrity');
    }
    if (
      !submission
      || submission.payloadBytes === null
      || submission.contentHash !== publication.contentHash
    ) return failure('data_integrity');
    const ledgers = verifyFinalizationLedgers(build, publication, objectRows);
    if (!ledgers.ok) return ledgers;

    return success(Object.freeze({
      build: Object.freeze({ hash: lockedBuild.buildHash }),
      submissionContent: Object.freeze({
        hash: submission.contentHash,
        payloadBytes: submission.payloadBytes,
      }),
      artifact: ledgers.value.artifact,
      assets: ledgers.value.assets,
      relationPackageRecords,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});

export const lockFinalization = Effect.fn('publication.lock-finalization')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationFacts,
): Effect.fn.Return<PublicationPersistenceResult<PublicationFinalizationLock>, unknown> {
  const packageFacts = yield* lockPublicationPackageFacts(
    transaction,
    read.build,
    false,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!safeCanonicalJsonEquals(
    packageFacts.value.relationPackageRecords,
    read.relationPackageRecords,
  )) return failure('data_integrity');

  const publication = yield* lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const current = exactFence(publication, fence);
  if (!current) {
    if (publication.status !== 'succeeded') return failure('fence_lost');
    const attempt = yield* lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
    if (attempt?.status !== 'succeeded') return failure('fence_lost');
  }

  const [existingRelease] = yield* awaitPort(transaction.select({
    publishedAt: workshopPackageReleases.publishedAt,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.releasePublicationId,
    fence.releasePublicationId,
  )).for('update'));
  if (existingRelease) {
    return success(Object.freeze({ publishedAt: existingRelease.publishedAt.toISOString() }));
  }
  if (packageFacts.value.sourcePackage.deletedAt !== null) {
    return failure('state_conflict');
  }
  if (!current) return failure('data_integrity');
  return success(Object.freeze({
    publishedAt: (yield* readStatementTimestamp(transaction)),
  }));
});
