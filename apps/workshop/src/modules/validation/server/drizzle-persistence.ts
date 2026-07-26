import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { workshopImageNormalizerVersionSchema } from '@/modules/assets/domain';
import { decodeAuthoringDraftFromStorage } from '@/modules/content/server';
import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  submittedVersionSchemaV1,
  validationRulesetDescriptorCodec,
  validationSnapshotDataSchemaV1,
  type SubmittedVersionV1,
  type ValidationAssetSourceV1,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotDataV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopValidationRules,
  workshopValidationRulesetRules,
  workshopValidationRulesets,
  workshopValidationRuns,
  workshopValidationSnapshotPrivateImageSources,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from 'drizzle-orm';

import {
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from './canonical';
import { loadInheritedReleaseValidationProjection } from './drizzle-inherited-release-source';
import type {
  BeginValidationSubmissionResult,
  ClaimedValidationRun,
  EncodedSubmissionContent,
  LockedSubmissionTarget,
  PersistedValidationRunRead,
  ValidationPersistenceResult,
  ValidationSubmissionCandidate,
  WorkshopValidationPersistence,
} from './persistence';
import {
  assertValidationRulesetRegistryIntegrity,
  type ValidationRulesetRegistry,
} from './registry';

export type DrizzleWorkshopValidationPersistenceOptions = Readonly<{
  blobEnvironment: 'preview' | 'production';
}>;

const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
): ValidationPersistenceResult<Value> => ({ ok: false, code });

function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

function canSubmitPackage(
  actor: WorkshopActor,
  packageType: 'dlc' | 'mod',
  ownerProfileId: string | null,
): boolean {
  return packageType === 'mod'
    ? ownerProfileId === actor.profileId
      && hasWorkshopCapability(actor, 'submit_owned_mod')
    : hasWorkshopCapability(actor, 'manage_dlc');
}

function exactCanonicalValue(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function matchesRulesetEnvelope(
  persisted: unknown,
  registry: ValidationRulesetRegistry,
): boolean {
  const decoded = validationRulesetDescriptorCodec.safeDecode(persisted);
  if (!decoded.success) {
    return false;
  }
  return exactCanonicalValue(decoded.data.data, registry.descriptor);
}

async function installSealedRuleset(
  transaction: WorkshopDatabaseTransaction,
  registry: ValidationRulesetRegistry,
): Promise<boolean> {
  let descriptor: ReturnType<typeof assertValidationRulesetRegistryIntegrity>;
  try {
    descriptor = assertValidationRulesetRegistryIntegrity(registry);
  } catch {
    return false;
  }

  for (const member of registry.rules) {
    const { definitionHash, ruleId, ruleVersion } = member.descriptor;
    await transaction.insert(workshopValidationRules).values({
      ruleId,
      ruleVersion,
      definitionHash,
    }).onConflictDoNothing();
    const [persistedRule] = await transaction.select({
      definitionHash: workshopValidationRules.definitionHash,
    }).from(workshopValidationRules).where(and(
      eq(workshopValidationRules.ruleId, ruleId),
      eq(workshopValidationRules.ruleVersion, ruleVersion),
    ));
    if (persistedRule?.definitionHash !== definitionHash) return false;
  }

  const descriptorEnvelope = validationRulesetDescriptorCodec.encode(descriptor);
  await transaction.insert(workshopValidationRulesets).values({
    rulesetVersion: descriptor.rulesetVersion,
    manifestHash: descriptor.manifestHash,
    descriptorEnvelope,
  }).onConflictDoNothing();

  const [persistedRuleset] = await transaction.select({
    manifestHash: workshopValidationRulesets.manifestHash,
    descriptorEnvelope: workshopValidationRulesets.descriptorEnvelope,
    sealedAt: workshopValidationRulesets.sealedAt,
  }).from(workshopValidationRulesets).where(eq(
    workshopValidationRulesets.rulesetVersion,
    descriptor.rulesetVersion,
  )).for('update');
  if (
    !persistedRuleset
    || persistedRuleset.manifestHash !== descriptor.manifestHash
    || !matchesRulesetEnvelope(persistedRuleset.descriptorEnvelope, registry)
  ) {
    return false;
  }
  if (persistedRuleset.sealedAt !== null) return true;

  for (const member of registry.rules) {
    const rule = member.descriptor;
    await transaction.insert(workshopValidationRulesetRules).values({
      rulesetVersion: descriptor.rulesetVersion,
      ordinal: rule.ordinal,
      ruleId: rule.ruleId,
      ruleVersion: rule.ruleVersion,
      severity: rule.severity,
      target: rule.target,
    }).onConflictDoNothing();
  }
  const [sealed] = await transaction.update(workshopValidationRulesets).set({
    sealedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRulesets.rulesetVersion, descriptor.rulesetVersion),
    isNull(workshopValidationRulesets.sealedAt),
  )).returning({ sealedAt: workshopValidationRulesets.sealedAt });
  return sealed?.sealedAt !== null;
}

type RunRow = typeof workshopValidationRuns.$inferSelect;

async function decodePersistedRun(
  transaction: WorkshopDatabaseTransaction,
  run: RunRow,
): Promise<PersistedValidationRunRead | null> {
  const [lineage] = await transaction.select({
    snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
    snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
    currentRevision: workshopAuthoringDrafts.revision,
    currentWorkflowStatus: workshopPackageVersionWorkflows.status,
    draftFrozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopValidationSnapshots).innerJoin(
    workshopAuthoringDrafts,
    eq(workshopAuthoringDrafts.draftId, workshopValidationSnapshots.draftId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopValidationSnapshots.workItemId,
    ),
  ).where(eq(workshopValidationSnapshots.snapshotId, run.snapshotId));
  if (!lineage) return null;

  try {
    const snapshot = decodeValidationSnapshot(
      lineage.snapshotEnvelope,
      {
        snapshotHash: run.snapshotHash,
        payloadBytes: lineage.snapshotPayloadBytes,
      },
    ).envelope.data;
    let report: ValidationExecutionReportDataV1 | null = null;
    if (run.reportEnvelope !== null) {
      if (run.reportHash === null) return null;
      report = decodeValidationExecutionReport(
        run.reportEnvelope,
        run.reportHash,
      ).envelope.data;
    }
    return Object.freeze({
      validationRunId: run.validationRunId,
      snapshotId: run.snapshotId,
      draftId: run.draftId,
      revision: run.revision,
      snapshotHash: run.snapshotHash,
      catalogHash: snapshot.catalogHash,
      rulesetVersion: run.rulesetVersion,
      rulesetManifestHash: run.rulesetManifestHash,
      status: run.status,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      report,
      currentRevision: lineage.currentRevision,
      currentWorkflowStatus: lineage.currentWorkflowStatus,
      draftFrozen: lineage.draftFrozenAt !== null,
    });
  } catch {
    return null;
  }
}

async function readRunRow(
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
  lock = false,
): Promise<RunRow | undefined> {
  const query = transaction.select().from(workshopValidationRuns).where(eq(
    workshopValidationRuns.validationRunId,
    validationRunId,
  ));
  const rows = lock ? await query.for('update') : await query;
  return rows[0];
}

function verifyEncodedSubmissionContent(
  encoded: EncodedSubmissionContent,
): Readonly<{
  content: ReturnType<typeof submissionContentCodec.decode>['data'];
  encoded: EncodedSubmissionContent;
}> | null {
  try {
    const persistedIdentity = sha256CanonicalJson(encoded.envelope);
    if (
      persistedIdentity.sha256 !== encoded.contentHash
      || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
        !== encoded.payloadBytes
    ) {
      return null;
    }
    const content = submissionContentCodec.decode(encoded.envelope).data;
    const assetIds = Object.keys(content.assets).sort(compareBinaryText);
    if (
      assetIds.length !== encoded.assetIds.length
      || assetIds.some((assetId, index) => assetId !== encoded.assetIds[index])
    ) {
      return null;
    }
    return Object.freeze({ content, encoded });
  } catch {
    return null;
  }
}

async function lockUsageLedgers(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[],
): Promise<readonly string[] | null> {
  const objectOwners = await transaction.selectDistinct({
    profileId: workshopPrivateImageObjects.ownerProfileId,
  }).from(workshopPrivateImageObjects).where(eq(
    workshopPrivateImageObjects.packageRecordId,
    packageRecordId,
  ));
  const profileIds = [...new Set([
    ...requiredProfileIds,
    ...objectOwners.map(({ profileId }) => profileId),
  ])].sort(compareBinaryText);
  if (profileIds.length === 0) return Object.freeze([]);
  const usages = await transaction.select({
    profileId: workshopProfileUsage.profileId,
  }).from(workshopProfileUsage).where(inArray(
    workshopProfileUsage.profileId,
    profileIds,
  )).orderBy(asc(workshopProfileUsage.profileId)).for('update');
  if (
    usages.length !== profileIds.length
    || usages.some((usage, index) => usage.profileId !== profileIds[index])
  ) {
    return null;
  }
  return Object.freeze(profileIds);
}

type SubmissionRow = typeof workshopSubmissions.$inferSelect;

async function projectSubmittedVersion(
  transaction: WorkshopDatabaseTransaction,
  row: SubmissionRow,
  changed: boolean,
): Promise<SubmittedVersionV1 | null> {
  const [snapshot] = await transaction.select({
    contentEnvelope: workshopValidationSnapshots.contentEnvelope,
    payloadBytes: workshopValidationSnapshots.payloadBytes,
  }).from(workshopValidationSnapshots).where(eq(
    workshopValidationSnapshots.snapshotId,
    row.snapshotId,
  ));
  if (!snapshot) return null;
  try {
    const snapshotData = decodeValidationSnapshot(
      snapshot.contentEnvelope,
      {
        snapshotHash: row.snapshotHash,
        payloadBytes: snapshot.payloadBytes,
      },
    ).envelope.data;
    return submittedVersionSchemaV1.parse({
      submissionId: row.submissionId,
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      workItemId: row.workItemId,
      draftId: row.draftId,
      revision: row.revision,
      validationRunId: row.validationRunId,
      snapshotHash: row.snapshotHash,
      catalogHash: snapshotData.catalogHash,
      rulesetVersion: row.rulesetVersion,
      rulesetManifestHash: row.rulesetManifestHash,
      reportHash: row.reportHash,
      contentHash: row.contentHash,
      version: row.version,
      workItemStatus: 'awaiting_review',
      submittedAt: row.submittedAt.toISOString(),
      changed,
    });
  } catch {
    return null;
  }
}

function sameTarget(
  target: LockedSubmissionTarget,
  current: Readonly<{
    packageRecordId: string;
    packageId: string;
    workItemId: string;
    draftId: string;
    revision: number;
    contentHash: string;
    payloadBytes: number;
  }>,
): boolean {
  return target.packageRecordId === current.packageRecordId
    && target.packageId === current.packageId
    && target.workItemId === current.workItemId
    && target.draftId === current.draftId
    && target.revision === current.revision
    && target.sourceDraftHash === current.contentHash
    && target.sourceDraftPayloadBytes === current.payloadBytes;
}

export function createDrizzleWorkshopValidationPersistence(
  options: DrizzleWorkshopValidationPersistenceOptions,
): WorkshopValidationPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopValidationPersistence<WorkshopDatabaseTransaction> = {
    async prepareRun(transaction, record) {
      if (!await installSealedRuleset(transaction, record.registry)) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      if (
        sha256CanonicalJson(record.catalog.envelope).sha256
        !== record.catalog.catalogHash
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const [lookup] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        workItemId: workshopPackageVersionWorkflows.workItemId,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(eq(workshopAuthoringDrafts.draftId, record.draftId));
      if (!lookup) return failure('DRAFT_NOT_FOUND');

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, lookup.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || !canSubmitPackage(record.actor, packageRow.packageType, packageRow.ownerProfileId)
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      if (!workflow) return failure('DRAFT_NOT_FOUND');

      const [draft] = await transaction.select({
        revision: workshopAuthoringDrafts.revision,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      )).for('update');
      if (!draft) return failure('DRAFT_NOT_FOUND');
      if (workflow.status !== 'draft' || draft.frozenAt !== null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      if (draft.revision !== record.expectedRevision) {
        return failure('DRAFT_REVISION_CONFLICT');
      }
      let decodedDraft: ReturnType<typeof decodeAuthoringDraftFromStorage>;
      try {
        decodedDraft = decodeAuthoringDraftFromStorage(draft.contentEnvelope, {
          contentHash: draft.contentHash,
          payloadBytes: draft.payloadBytes,
        });
      } catch {
        return failure('SOURCE_BINDING_INVALID');
      }

      let baseRelease: ValidationSnapshotDataV1['baseRelease'] = null;
      let inheritedAssetSources: Readonly<Record<string, ValidationAssetSourceV1>> = {};
      if (workflow.baseReleaseId !== null) {
        const inherited = await loadInheritedReleaseValidationProjection(
          transaction,
          {
            baseReleaseId: workflow.baseReleaseId,
            packageRecordId: packageRow.packageRecordId,
            packageId: packageRow.packageId,
            packageType: packageRow.packageType,
            blobEnvironment: options.blobEnvironment,
            draftAssets: decodedDraft.data.assets,
          },
        );
        if (!inherited) return failure('SOURCE_BINDING_INVALID');
        baseRelease = inherited.baseRelease;
        inheritedAssetSources = inherited.assetSources;
      }

      const privateReferences = await transaction.select({
        assetId: workshopDraftPrivateImageReferences.assetId,
        packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
        privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
        objectPackageRecordId: workshopPrivateImageObjects.packageRecordId,
        objectOwnerProfileId: workshopPrivateImageObjects.ownerProfileId,
        environment: workshopPrivateImageObjects.environment,
        state: workshopPrivateImageObjects.state,
        blobId: workshopPrivateImageObjects.blobId,
        sha256: workshopPrivateImageObjects.sha256,
        mimeType: workshopPrivateImageObjects.mimeType,
        normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
        width: workshopPrivateImageObjects.width,
        height: workshopPrivateImageObjects.height,
        byteLength: workshopPrivateImageObjects.byteLength,
        quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      }).from(workshopDraftPrivateImageReferences).innerJoin(
        workshopPrivateImageObjects,
        eq(
          workshopPrivateImageObjects.privateObjectId,
          workshopDraftPrivateImageReferences.privateObjectId,
        ),
      ).where(eq(
        workshopDraftPrivateImageReferences.draftId,
        record.draftId,
      )).orderBy(asc(workshopDraftPrivateImageReferences.assetId));

      const draftAssets = decodedDraft.data.assets;
      const assetSources: Record<string, ValidationAssetSourceV1> = {
        ...inheritedAssetSources,
      };
      for (const reference of privateReferences) {
        const assetId = `asset_${reference.assetId}`;
        const draftAsset = draftAssets[assetId];
        const normalizerVersion = workshopImageNormalizerVersionSchema.safeParse(
          reference.normalizerVersion,
        );
        if (
          !draftAsset
          || draftAsset.source.kind !== 'draft_private'
          || draftAsset.source.privateObjectId !== reference.privateObjectId
          || draftAsset.blobId !== reference.blobId
          || reference.packageRecordId !== packageRow.packageRecordId
          || reference.objectPackageRecordId !== packageRow.packageRecordId
          || (
            packageRow.packageType === 'mod'
            && reference.objectOwnerProfileId !== record.actor.profileId
          )
          || reference.environment !== options.blobEnvironment
          || reference.state !== 'active'
          || reference.mimeType !== 'image/webp'
          || !normalizerVersion.success
          || reference.quotaReleasedAt !== null
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        assetSources[assetId] = {
          kind: 'draft_private',
          environment: reference.environment,
          privateObjectId: reference.privateObjectId,
          blobId: reference.blobId,
          sha256: reference.sha256,
          mimeType: reference.mimeType,
          normalizerVersion: normalizerVersion.data,
          width: reference.width,
          height: reference.height,
          byteLength: reference.byteLength,
        };
      }
      if (
        Object.keys(draftAssets).length !== Object.keys(assetSources).length
      ) {
        return failure('SOURCE_BINDING_INVALID');
      }

      const snapshotParse = validationSnapshotDataSchemaV1.safeParse({
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        packageType: packageRow.packageType,
        workItemId: workflow.workItemId,
        draftId: record.draftId,
        revision: draft.revision,
        sourceDraftHash: draft.contentHash,
        baseRelease,
        draft: decodedDraft.envelope,
        assetSources,
        catalogHash: record.catalog.catalogHash,
        trustedCatalog: record.catalog.envelope,
      });
      if (!snapshotParse.success) return failure('SOURCE_BINDING_INVALID');
      const encodedSnapshot = encodeValidationSnapshot(snapshotParse.data);
      const snapshotPayloadBytes = encodedSnapshot.payloadBytes;

      const [existingSnapshot] = await transaction.select({
        snapshotId: workshopValidationSnapshots.snapshotId,
      }).from(workshopValidationSnapshots).where(and(
        eq(workshopValidationSnapshots.draftId, record.draftId),
        eq(workshopValidationSnapshots.revision, draft.revision),
        eq(workshopValidationSnapshots.snapshotHash, encodedSnapshot.snapshotHash),
      ));
      const snapshotId = existingSnapshot?.snapshotId ?? record.snapshotId;
      if (!existingSnapshot) {
        await transaction.insert(workshopValidationSnapshots).values({
          snapshotId,
          packageRecordId: packageRow.packageRecordId,
          workItemId: workflow.workItemId,
          draftId: record.draftId,
          revision: draft.revision,
          sourceDraftHash: draft.contentHash,
          snapshotHash: encodedSnapshot.snapshotHash,
          contentEnvelope: encodedSnapshot.envelope,
          payloadBytes: snapshotPayloadBytes,
          createdByProfileId: record.actor.profileId,
        });
        if (privateReferences.length > 0) {
          await transaction.insert(workshopValidationSnapshotPrivateImageSources).values(
            privateReferences.map((reference) => ({
              snapshotId,
              packageRecordId: packageRow.packageRecordId,
              assetId: reference.assetId,
              privateObjectId: reference.privateObjectId,
              blobId: reference.blobId,
            })),
          );
        }
      }

      const [reusable] = await transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.draftId, record.draftId),
        eq(workshopValidationRuns.revision, draft.revision),
        eq(workshopValidationRuns.snapshotHash, encodedSnapshot.snapshotHash),
        eq(
          workshopValidationRuns.rulesetVersion,
          record.registry.descriptor.rulesetVersion,
        ),
        inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
      )).orderBy(desc(workshopValidationRuns.createdAt)).limit(1);
      if (reusable) return success({ validationRunId: reusable.validationRunId });

      await transaction.insert(workshopValidationRuns).values({
        validationRunId: record.validationRunId,
        snapshotId,
        packageRecordId: packageRow.packageRecordId,
        workItemId: workflow.workItemId,
        draftId: record.draftId,
        revision: draft.revision,
        snapshotHash: encodedSnapshot.snapshotHash,
        rulesetVersion: record.registry.descriptor.rulesetVersion,
        rulesetManifestHash: record.registry.descriptor.manifestHash,
        createdByProfileId: record.actor.profileId,
      });
      return success({ validationRunId: record.validationRunId });
    },

    async claimRun(transaction, validationRunId, claimToken) {
      const run = await readRunRow(transaction, validationRunId, true);
      if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
      if (run.status === 'completed' || run.status === 'failed') {
        const settled = await decodePersistedRun(transaction, run);
        return settled
          ? success({ kind: 'settled' as const, run: settled })
          : failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const [snapshotRow] = await transaction.select({
        contentEnvelope: workshopValidationSnapshots.contentEnvelope,
        payloadBytes: workshopValidationSnapshots.payloadBytes,
      }).from(workshopValidationSnapshots).where(eq(
        workshopValidationSnapshots.snapshotId,
        run.snapshotId,
      ));
      if (!snapshotRow) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      let snapshot: ValidationSnapshotDataV1;
      try {
        snapshot = decodeValidationSnapshot(
          snapshotRow.contentEnvelope,
          {
            snapshotHash: run.snapshotHash,
            payloadBytes: snapshotRow.payloadBytes,
          },
        ).envelope.data;
      } catch {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const nextGeneration = run.status === 'queued' ? 1 : run.claimGeneration + 1;
      const conditions = run.status === 'queued'
        ? and(
            eq(workshopValidationRuns.validationRunId, validationRunId),
            eq(workshopValidationRuns.status, 'queued'),
          )
        : and(
            eq(workshopValidationRuns.validationRunId, validationRunId),
            eq(workshopValidationRuns.status, 'running'),
            eq(workshopValidationRuns.claimGeneration, run.claimGeneration),
            lte(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
          );
      const [claimed] = await transaction.update(workshopValidationRuns).set({
        status: 'running',
        claimToken,
        claimGeneration: nextGeneration,
        attemptCount: nextGeneration,
        claimAcquiredAt: sql`statement_timestamp()`,
        claimExpiresAt: sql`statement_timestamp() + interval '45 seconds'`,
        ...(run.status === 'queued' ? { startedAt: sql`statement_timestamp()` } : {}),
        updatedAt: sql`statement_timestamp()`,
      }).where(conditions).returning({
        claimGeneration: workshopValidationRuns.claimGeneration,
      });
      if (!claimed) {
        if (run.status === 'running') {
          const active = await decodePersistedRun(transaction, run);
          return active
            ? success({ kind: 'settled' as const, run: active })
            : failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const value: ClaimedValidationRun = Object.freeze({
        claim: Object.freeze({
          validationRunId,
          claimToken,
          claimGeneration: claimed.claimGeneration,
        }),
        snapshotId: run.snapshotId,
        snapshotHash: run.snapshotHash,
        rulesetVersion: run.rulesetVersion,
        rulesetManifestHash: run.rulesetManifestHash,
        snapshot,
      });
      return success({ kind: 'claimed' as const, value });
    },

    async renewRunClaim(transaction, claim) {
      const [renewed] = await transaction.update(workshopValidationRuns).set({
        claimAcquiredAt: sql`statement_timestamp()`,
        claimExpiresAt: sql`statement_timestamp() + interval '45 seconds'`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopValidationRuns.validationRunId, claim.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(workshopValidationRuns.claimGeneration, claim.claimGeneration),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
        sql`${workshopValidationRuns.claimExpiresAt}
          < statement_timestamp() + interval '45 seconds'`,
      )).returning({
        validationRunId: workshopValidationRuns.validationRunId,
      });
      if (renewed) return success(claim);

      // An immediate or concurrent renewal can already hold this fence at the
      // full lease horizon. That is an idempotent success, not a lost claim.
      const [active] = await transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.validationRunId, claim.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(workshopValidationRuns.claimGeneration, claim.claimGeneration),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).limit(1);
      return active ? success(claim) : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async finalizeRun(transaction, record) {
      const encodedReport = encodeValidationExecutionReport(record.report);
      const completed = record.report.status === 'completed';
      const counts = completed ? record.report.summary : null;
      const passing = completed && record.report.summary.gate === 'passed';
      const candidate = record.submissionCandidate === null
        ? null
        : verifyEncodedSubmissionContent(record.submissionCandidate);
      if (
        (passing && candidate === null)
        || (!passing && record.submissionCandidate !== null)
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const [updated] = await transaction.update(workshopValidationRuns).set({
        status: record.report.status,
        reportEnvelope: encodedReport.envelope,
        reportHash: encodedReport.reportHash,
        errorCount: counts?.errorCount ?? null,
        warningCount: counts?.warningCount ?? null,
        infoCount: counts?.infoCount ?? null,
        submissionCandidateEnvelope: candidate?.encoded.envelope ?? null,
        submissionContentHash: candidate?.encoded.contentHash ?? null,
        submissionPayloadBytes: candidate?.encoded.payloadBytes ?? null,
        claimExpiresAt: null,
        completedAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopValidationRuns.validationRunId,
          record.claim.validationRunId,
        ),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.claimToken, record.claim.claimToken),
        eq(
          workshopValidationRuns.claimGeneration,
          record.claim.claimGeneration,
        ),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).returning();
      if (!updated) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      const persisted = await decodePersistedRun(transaction, updated);
      return persisted
        ? success(persisted)
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async readRun(transaction, record) {
      const [visibility] = await transaction.select({
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopValidationRuns).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopValidationRuns.packageRecordId,
        ),
      ).where(and(
        eq(workshopValidationRuns.validationRunId, record.validationRunId),
        isNull(workshopPackages.deletedAt),
      ));
      if (
        !visibility
        || !canSubmitPackage(
          record.actor,
          visibility.packageType,
          visibility.ownerProfileId,
        )
      ) {
        return failure('VALIDATION_RUN_NOT_FOUND');
      }
      const run = await readRunRow(transaction, record.validationRunId);
      if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
      const persisted = await decodePersistedRun(transaction, run);
      return persisted
        ? success(persisted)
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async beginSubmission(transaction, record) {
      const [lookup] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        workItemId: workshopPackageVersionWorkflows.workItemId,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(eq(workshopAuthoringDrafts.draftId, record.draftId));
      if (!lookup) return failure('DRAFT_NOT_FOUND');

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, lookup.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || !canSubmitPackage(record.actor, packageRow.packageType, packageRow.ownerProfileId)
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const usageProfileIds = await lockUsageLedgers(
        transaction,
        packageRow.packageRecordId,
        packageRow.packageType === 'mod' ? [record.actor.profileId] : [],
      );
      if (usageProfileIds === null) return failure('SUBMISSION_CONFLICT');

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      if (!workflow) return failure('DRAFT_NOT_FOUND');
      const [draft] = await transaction.select({
        revision: workshopAuthoringDrafts.revision,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      )).for('update');
      if (!draft) return failure('DRAFT_NOT_FOUND');
      if (draft.revision !== record.expectedRevision) {
        return failure('DRAFT_REVISION_CONFLICT');
      }

      const [existingSubmission] = await transaction.select().from(
        workshopSubmissions,
      ).where(eq(workshopSubmissions.workItemId, workflow.workItemId));
      if (existingSubmission) {
        const replay = await projectSubmittedVersion(
          transaction,
          existingSubmission,
          false,
        );
        return workflow.status === 'awaiting_review'
          && draft.frozenAt !== null
          && replay !== null
          ? success({ kind: 'replay' as const, submission: replay })
          : failure('SUBMISSION_CONFLICT');
      }
      if (workflow.status !== 'draft' || draft.frozenAt !== null) {
        return failure('DRAFT_NOT_EDITABLE');
      }

      const target: LockedSubmissionTarget = Object.freeze({
        actor: record.actor,
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        packageType: packageRow.packageType,
        ownerProfileId: packageRow.ownerProfileId,
        workItemId: workflow.workItemId,
        draftId: record.draftId,
        revision: draft.revision,
        sourceDraftHash: draft.contentHash,
        sourceDraftPayloadBytes: draft.payloadBytes,
        prelockedUsageProfileIds: usageProfileIds,
      });
      const value: BeginValidationSubmissionResult = {
        kind: 'locked',
        target,
      };
      return success(value);
    },

    async loadSubmissionCandidate(transaction, record) {
      let registryDescriptor: ReturnType<typeof assertValidationRulesetRegistryIntegrity>;
      try {
        registryDescriptor = assertValidationRulesetRegistryIntegrity(record.registry);
      } catch {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      const [persistedRuleset] = await transaction.select({
        manifestHash: workshopValidationRulesets.manifestHash,
        descriptorEnvelope: workshopValidationRulesets.descriptorEnvelope,
        sealedAt: workshopValidationRulesets.sealedAt,
      }).from(workshopValidationRulesets).where(eq(
        workshopValidationRulesets.rulesetVersion,
        registryDescriptor.rulesetVersion,
      ));
      if (
        !persistedRuleset?.sealedAt
        || persistedRuleset.manifestHash !== registryDescriptor.manifestHash
        || !matchesRulesetEnvelope(persistedRuleset.descriptorEnvelope, record.registry)
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const candidates = await transaction.select({
        run: workshopValidationRuns,
        snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
        snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
      }).from(workshopValidationRuns).innerJoin(
        workshopValidationSnapshots,
        eq(
          workshopValidationSnapshots.snapshotId,
          workshopValidationRuns.snapshotId,
        ),
      ).where(and(
        eq(workshopValidationRuns.draftId, record.target.draftId),
        eq(workshopValidationRuns.revision, record.target.revision),
        eq(
          workshopValidationRuns.rulesetVersion,
          registryDescriptor.rulesetVersion,
        ),
      )).orderBy(desc(workshopValidationRuns.createdAt));

      for (const candidateRow of candidates) {
        const run = candidateRow.run;
        let snapshot: ValidationSnapshotDataV1;
        try {
          snapshot = decodeValidationSnapshot(
            candidateRow.snapshotEnvelope,
            {
              snapshotHash: run.snapshotHash,
              payloadBytes: candidateRow.snapshotPayloadBytes,
            },
          ).envelope.data;
        } catch {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (
          snapshot.sourceDraftHash !== record.target.sourceDraftHash
          || snapshot.catalogHash !== record.catalogHash
          || run.rulesetManifestHash !== registryDescriptor.manifestHash
        ) {
          continue;
        }
        if (run.status !== 'completed' || run.reportEnvelope === null) {
          return failure('VALIDATION_RUN_STALE');
        }
        let report: ValidationExecutionReportDataV1;
        try {
          if (run.reportHash === null) {
            return failure('VALIDATION_INFRASTRUCTURE_FAILED');
          }
          report = decodeValidationExecutionReport(
            run.reportEnvelope,
            run.reportHash,
          ).envelope.data;
        } catch {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (report.status !== 'completed') {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (report.summary.gate !== 'passed') return failure('VALIDATION_BLOCKED');
        if (
          run.submissionCandidateEnvelope === null
          || run.submissionContentHash === null
          || run.submissionPayloadBytes === null
        ) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const contentEnvelope = run.submissionCandidateEnvelope;
        let decodedContent: ReturnType<typeof submissionContentCodec.decode>['data'];
        try {
          const persistedIdentity = sha256CanonicalJson(contentEnvelope);
          if (
            persistedIdentity.sha256 !== run.submissionContentHash
            || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
              !== run.submissionPayloadBytes
          ) {
            return failure('VALIDATION_INFRASTRUCTURE_FAILED');
          }
          decodedContent = submissionContentCodec.decode(contentEnvelope).data;
        } catch {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const content: EncodedSubmissionContent = Object.freeze({
          envelope: contentEnvelope,
          contentHash: run.submissionContentHash,
          payloadBytes: run.submissionPayloadBytes,
          assetIds: Object.freeze(
            Object.keys(decodedContent.assets).sort(compareBinaryText),
          ),
        });
        if (!verifyEncodedSubmissionContent(content)) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const value: ValidationSubmissionCandidate = Object.freeze({
          target: record.target,
          validationRunId: run.validationRunId,
          snapshotId: run.snapshotId,
          snapshotHash: run.snapshotHash,
          snapshot,
          rulesetVersion: run.rulesetVersion,
          rulesetManifestHash: run.rulesetManifestHash,
          reportHash: run.reportHash,
          report,
          content,
        });
        return success(value);
      }
      return failure('VALIDATION_RUN_STALE');
    },

    async promoteSubmission(transaction, record) {
      if (
        record.actor.profileId !== record.target.actor.profileId
        || record.candidate.target !== record.target
        || !sameTarget(record.target, {
          packageRecordId: record.candidate.snapshot.packageRecordId,
          packageId: record.candidate.snapshot.packageId,
          workItemId: record.candidate.snapshot.workItemId,
          draftId: record.candidate.snapshot.draftId,
          revision: record.candidate.snapshot.revision,
          contentHash: record.candidate.snapshot.sourceDraftHash,
          payloadBytes: record.target.sourceDraftPayloadBytes,
        })
      ) {
        return failure('SUBMISSION_CONFLICT');
      }
      const verifiedContent = verifyEncodedSubmissionContent(record.content);
      if (
        !verifiedContent
        || !exactCanonicalValue(record.content, record.candidate.content)
      ) {
        return failure('SUBMISSION_CONFLICT');
      }

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, record.target.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || packageRow.packageId !== record.target.packageId
        || packageRow.packageType !== record.target.packageType
        || packageRow.ownerProfileId !== record.target.ownerProfileId
        || !canSubmitPackage(record.actor, packageRow.packageType, packageRow.ownerProfileId)
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const usageProfileIds = await lockUsageLedgers(
        transaction,
        packageRow.packageRecordId,
        packageRow.packageType === 'mod' ? [record.actor.profileId] : [],
      );
      if (
        usageProfileIds === null
        || usageProfileIds.length !== record.target.prelockedUsageProfileIds.length
        || usageProfileIds.some(
          (profileId, index) => profileId !== record.target.prelockedUsageProfileIds[index],
        )
      ) {
        return failure('SUBMISSION_CONFLICT');
      }

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(
          workshopPackageVersionWorkflows.workItemId,
          record.target.workItemId,
        ),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      const [draft] = await transaction.select({
        revision: workshopAuthoringDrafts.revision,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.target.draftId),
        eq(workshopAuthoringDrafts.workItemId, record.target.workItemId),
      )).for('update');
      if (!workflow || !draft) return failure('DRAFT_NOT_FOUND');

      const [existingSubmission] = await transaction.select().from(
        workshopSubmissions,
      ).where(eq(workshopSubmissions.workItemId, record.target.workItemId));
      if (existingSubmission) {
        const replay = await projectSubmittedVersion(
          transaction,
          existingSubmission,
          false,
        );
        return workflow.status === 'awaiting_review'
          && draft.frozenAt !== null
          && replay !== null
          ? success(replay)
          : failure('SUBMISSION_CONFLICT');
      }
      if (
        workflow.status !== 'draft'
        || workflow.baseReleaseId
          !== (record.candidate.snapshot.baseRelease?.releaseId ?? null)
        || draft.frozenAt !== null
        || !sameTarget(record.target, {
          packageRecordId: packageRow.packageRecordId,
          packageId: packageRow.packageId,
          workItemId: workflow.workItemId,
          draftId: record.target.draftId,
          revision: draft.revision,
          contentHash: draft.contentHash,
          payloadBytes: draft.payloadBytes,
        })
      ) {
        return failure('DRAFT_REVISION_CONFLICT');
      }

      const assetIds = record.content.assetIds;
      const privateAssetIds: string[] = [];
      const inheritedAssetSources: Record<string, ValidationAssetSourceV1> = {};
      for (const assetId of assetIds) {
        const frozenSource = record.candidate.snapshot.assetSources[assetId];
        const contentAsset = verifiedContent.content.assets[assetId];
        if (
          !frozenSource
          || !contentAsset
          || !exactCanonicalValue(contentAsset.source, frozenSource)
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        if (frozenSource.kind === 'draft_private') {
          privateAssetIds.push(assetId);
        } else {
          inheritedAssetSources[assetId] = frozenSource;
        }
      }

      if (record.candidate.snapshot.baseRelease === null) {
        if (Object.keys(inheritedAssetSources).length > 0) {
          return failure('SOURCE_BINDING_INVALID');
        }
      } else {
        const inherited = await loadInheritedReleaseValidationProjection(
          transaction,
          {
            baseReleaseId: record.candidate.snapshot.baseRelease.releaseId,
            packageRecordId: packageRow.packageRecordId,
            packageId: packageRow.packageId,
            packageType: packageRow.packageType,
            blobEnvironment: options.blobEnvironment,
            draftAssets: record.candidate.snapshot.draft.data.assets,
          },
        );
        if (
          !inherited
          || !exactCanonicalValue(
            inherited.baseRelease,
            record.candidate.snapshot.baseRelease,
          )
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        const usedInheritedSources = Object.fromEntries(
          Object.keys(inheritedAssetSources).map((assetId) => [
            assetId,
            inherited.assetSources[assetId],
          ]),
        );
        if (!exactCanonicalValue(usedInheritedSources, inheritedAssetSources)) {
          return failure('SOURCE_BINDING_INVALID');
        }
      }

      const sourceRows = privateAssetIds.length === 0 ? [] : await transaction.select({
        snapshotId: workshopValidationSnapshotPrivateImageSources.snapshotId,
        packageRecordId: workshopValidationSnapshotPrivateImageSources.packageRecordId,
        assetId: workshopValidationSnapshotPrivateImageSources.assetId,
        privateObjectId: workshopValidationSnapshotPrivateImageSources.privateObjectId,
        blobId: workshopValidationSnapshotPrivateImageSources.blobId,
        environment: workshopPrivateImageObjects.environment,
        state: workshopPrivateImageObjects.state,
        ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        sha256: workshopPrivateImageObjects.sha256,
        mimeType: workshopPrivateImageObjects.mimeType,
        normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
        width: workshopPrivateImageObjects.width,
        height: workshopPrivateImageObjects.height,
        byteLength: workshopPrivateImageObjects.byteLength,
        quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      }).from(workshopValidationSnapshotPrivateImageSources).innerJoin(
        workshopPrivateImageObjects,
        eq(
          workshopPrivateImageObjects.privateObjectId,
          workshopValidationSnapshotPrivateImageSources.privateObjectId,
        ),
      ).where(and(
        eq(
          workshopValidationSnapshotPrivateImageSources.snapshotId,
          record.candidate.snapshotId,
        ),
        inArray(
          workshopValidationSnapshotPrivateImageSources.assetId,
          privateAssetIds.map((assetId) => assetId.slice('asset_'.length)),
        ),
      )).orderBy(asc(workshopValidationSnapshotPrivateImageSources.assetId))
        .for('update', { of: workshopPrivateImageObjects });
      if (sourceRows.length !== privateAssetIds.length) {
        return failure('SOURCE_BINDING_INVALID');
      }
      const privateAssetIdSet = new Set(privateAssetIds);
      for (const sourceRow of sourceRows) {
        const assetId = `asset_${sourceRow.assetId}`;
        const asset = verifiedContent.content.assets[assetId];
        const frozenSource = record.candidate.snapshot.assetSources[assetId];
        if (
          !asset
          || asset.source.kind !== 'draft_private'
          || frozenSource?.kind !== 'draft_private'
          || !privateAssetIdSet.has(assetId)
          || asset.source.environment !== options.blobEnvironment
          || asset.source.privateObjectId !== sourceRow.privateObjectId
          || asset.blobId !== sourceRow.blobId
          || !exactCanonicalValue(asset.source, frozenSource)
          || sourceRow.environment !== options.blobEnvironment
          || sourceRow.state !== 'active'
          || sourceRow.sha256 !== frozenSource.sha256
          || sourceRow.mimeType !== frozenSource.mimeType
          || sourceRow.normalizerVersion !== frozenSource.normalizerVersion
          || sourceRow.width !== frozenSource.width
          || sourceRow.height !== frozenSource.height
          || sourceRow.byteLength !== frozenSource.byteLength
          || sourceRow.quotaReleasedAt !== null
          || sourceRow.packageRecordId !== packageRow.packageRecordId
          || (
            packageRow.packageType === 'mod'
            && sourceRow.ownerProfileId !== record.actor.profileId
          )
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
      }

      const [inserted] = await transaction.insert(workshopSubmissions).values({
        submissionId: record.submissionId,
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        workItemId: record.target.workItemId,
        draftId: record.target.draftId,
        revision: record.target.revision,
        snapshotId: record.candidate.snapshotId,
        snapshotHash: record.candidate.snapshotHash,
        validationRunId: record.candidate.validationRunId,
        rulesetVersion: record.candidate.rulesetVersion,
        rulesetManifestHash: record.candidate.rulesetManifestHash,
        reportHash: record.candidate.reportHash,
        contentEnvelope: record.content.envelope,
        contentHash: record.content.contentHash,
        payloadBytes: record.content.payloadBytes,
        version: verifiedContent.content.package.version,
        submittedByProfileId: record.actor.profileId,
      }).returning();
      if (!inserted) return failure('SUBMISSION_CONFLICT');

      if (sourceRows.length > 0) {
        await transaction.insert(workshopSubmissionPrivateImageReferences).values(
          sourceRows.map((sourceRow) => ({
            submissionId: inserted.submissionId,
            snapshotId: record.candidate.snapshotId,
            packageRecordId: packageRow.packageRecordId,
            assetId: sourceRow.assetId,
            privateObjectId: sourceRow.privateObjectId,
            blobId: sourceRow.blobId,
          })),
        );
      }
      await transaction.delete(workshopDraftPrivateImageReferences).where(eq(
        workshopDraftPrivateImageReferences.draftId,
        record.target.draftId,
      ));

      if (packageRow.packageType === 'mod') {
        const [updatedUsage] = await transaction.update(workshopProfileUsage).set({
          mutableDraftBytes: sql`${workshopProfileUsage.mutableDraftBytes}
            - ${record.target.sourceDraftPayloadBytes}`,
          updatedAt: sql`statement_timestamp()`,
        }).where(and(
          eq(workshopProfileUsage.profileId, record.actor.profileId),
          gte(
            workshopProfileUsage.mutableDraftBytes,
            record.target.sourceDraftPayloadBytes,
          ),
        )).returning({ profileId: workshopProfileUsage.profileId });
        if (!updatedUsage) return failure('SUBMISSION_CONFLICT');
      }

      const [frozen] = await transaction.update(workshopAuthoringDrafts).set({
        frozenAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopAuthoringDrafts.draftId, record.target.draftId),
        eq(workshopAuthoringDrafts.revision, record.target.revision),
        eq(workshopAuthoringDrafts.contentHash, record.target.sourceDraftHash),
        isNull(workshopAuthoringDrafts.frozenAt),
      )).returning({ draftId: workshopAuthoringDrafts.draftId });
      if (!frozen) return failure('DRAFT_REVISION_CONFLICT');

      const [submitted] = await transaction.update(
        workshopPackageVersionWorkflows,
      ).set({
        status: 'submitted',
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopPackageVersionWorkflows.workItemId,
          record.target.workItemId,
        ),
        eq(workshopPackageVersionWorkflows.status, 'draft'),
      )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
      if (!submitted) return failure('SUBMISSION_CONFLICT');
      const [awaitingReview] = await transaction.update(
        workshopPackageVersionWorkflows,
      ).set({
        status: 'awaiting_review',
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopPackageVersionWorkflows.workItemId,
          record.target.workItemId,
        ),
        eq(workshopPackageVersionWorkflows.status, 'submitted'),
      )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
      if (!awaitingReview) return failure('SUBMISSION_CONFLICT');

      const projected = await projectSubmittedVersion(transaction, inserted, true);
      return projected
        ? success(projected)
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },
  };
  return Object.freeze(persistence);
}
