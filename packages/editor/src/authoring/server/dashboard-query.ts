import 'server-only';

import {
  workshopDraftAssetContentVersion,
  type WorkshopAuthoringDashboardActionV1,
  type WorkshopAuthoringDashboardPackageV1,
  type WorkshopAuthoringDashboardRejectionV1,
  type WorkshopAuthoringDashboardStageV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { BlobId } from '@daoyuan/domain/mod-content/primitives';
import {
  hasWorkshopCapability,
  requireWorkshopCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  submissionContentDataSchemaV1,
  submissionContentDataSchemaV2,
  submissionContentDataSchema,
} from '@daoyuan/domain/submission/content';
import {
  currentAuthoringDraftFixedValueSql,
  readAuthoringDraftProjections,
  type AuthoringDraftReadProjection,
} from '@daoyuan/editor/drafts/draft-read-projection';
import { workshopAuthoringDrafts, workshopPackageVersionWorkflows } from '@daoyuan/database/workshop/schema';
import { workshopPackages } from '@daoyuan/database/workshop/schema';
import { workshopProfileUsage } from '@daoyuan/database/workshop/schema';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';
import { workshopSubmissionLineage, workshopValidationRunLineage } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  latestPublicationAttemptSubquery,
  publicationEvidenceSelection,
  releasePublicationEvidenceSubquery,
  type PublicationEvidenceRow,
} from '@daoyuan/publication/server/publication-evidence';
import { reviewDecisionEvidenceSubquery } from '@daoyuan/review/decision-evidence';
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { workshopAuthoringDashboardPageSchemaV1, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  assertAuthoringDraftFreezeByWorkflow,
  authoringReadIntegrityFailure,
  authoringReleaseDescriptor,
  canMutateAuthoringPackage,
  type AuthoringWorkItemStatus,
} from './draft-read-context';
import {
  latestAuthoringValidationSubquery,
  projectAuthoringPublication,
} from './publication-read-evidence';
import { projectAuthorPublicationStage } from './publication-projection';
import { decodeAuthoringRejection } from './rejection-read-evidence';
import {
  authoringPackageAccessCondition,
  authoringWorkItemReleaseSubquery,
  latestAuthoringReleaseSubquery,
  latestAuthoringWorkflowSubquery,
} from './read-sql';

type DashboardRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: WorkshopPackageType;
  createdByProfileId: string;
  slug: string;
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  packageCreatedAt: Date;
  packageUpdatedAt: Date;
  workItemId: string | null;
  workflowStatus: AuthoringWorkItemStatus | null;
  workflowUpdatedAt: Date | null;
  workflowCompletedAt: Date | null;
  draftId: string | null;
  revision: number | null;
  contentHash: string | null;
  payloadBytes: number | null;
  baseContentHash: string | null;
  basePayloadBytes: number | null;
  frozenAt: Date | null;
  draftUpdatedAt: Date | null;
  validationRunId: string | null;
  validationRevision: number | null;
  validationStatus: 'queued' | 'running' | 'completed' | 'failed' | null;
  validationCreatedAt: Date | null;
  validationStartedAt: Date | null;
  validationCompletedAt: Date | null;
  validationUpdatedAt: Date | null;
  submissionId: string | null;
  submissionDraftId: string | null;
  submissionRevision: number | null;
  submissionContentProjection: unknown;
  submissionContentHash: string | null;
  submissionPayloadBytes: number | null;
  submissionVersion: string | null;
  submittedAt: Date | null;
  decisionId: string | null;
  decisionOutcome: 'approved' | 'rejected' | null;
  decisionDetailsEnvelope: unknown;
  decisionDetailsHash: string | null;
  decidedAt: Date | null;
  workItemReleaseId: string | null;
  latestReleaseId: string | null;
  latestReleaseVersion: string | null;
  latestReleasePublishedAt: Date | null;
}> & PublicationEvidenceRow;

function maximumTimestamp(...values: readonly (Date | null | undefined)[]): string {
  const dates = values.filter((value): value is Date => value instanceof Date);
  if (dates.length === 0) {
    return authoringReadIntegrityFailure('Workshop read model has no change timestamp');
  }
  return new Date(Math.max(...dates.map((value) => value.getTime()))).toISOString();
}

function dashboardStage(row: DashboardRow): WorkshopAuthoringDashboardStageV1 {
  if (row.deletedAt) return 'removed';
  if (!row.workflowStatus) {
    return authoringReadIntegrityFailure('Workshop package has no version workflow');
  }
  if (
    row.workflowStatus === 'draft'
    && row.validationRunId
    && row.validationRevision === row.revision
    && (row.validationStatus === 'queued' || row.validationStatus === 'running')
  ) {
    return 'validating';
  }
  if (row.workflowStatus === 'approved' || row.workflowStatus === 'published') {
    const publication = projectAuthoringPublication(row);
    if (!publication) {
      return authoringReadIntegrityFailure('Approved Workshop package has no publication');
    }
    try {
      return projectAuthorPublicationStage(row.workflowStatus, publication.status);
    } catch (cause) {
      return authoringReadIntegrityFailure(
        'Workshop package publication state is inconsistent',
        { cause, releasePublicationId: publication.releasePublicationId },
      );
    }
  }
  if (row.releasePublicationId !== null) {
    return authoringReadIntegrityFailure(
      'Pre-approval Workshop package carries publication evidence',
      { releasePublicationId: row.releasePublicationId },
    );
  }
  return row.workflowStatus;
}

function dashboardActions(
  row: DashboardRow,
  stage: WorkshopAuthoringDashboardStageV1,
  canMutate: boolean,
): readonly WorkshopAuthoringDashboardActionV1[] {
  if (stage === 'removed') return [];
  if (stage === 'draft') {
    if (!row.draftId) {
      return authoringReadIntegrityFailure('Editable Workshop package has no Draft');
    }
    if (canMutate) return [{ kind: 'edit', draftId: row.draftId }];
    return row.latestReleaseId
      ? [{ kind: 'release', releaseId: row.latestReleaseId }]
      : [];
  }
  if (stage === 'validating') {
    if (!row.validationRunId || !row.draftId) {
      return authoringReadIntegrityFailure(
        'Validating Workshop package has no action target',
      );
    }
    return canMutate
      ? [
          {
            kind: 'validation',
            draftId: row.draftId,
            validationRunId: row.validationRunId,
          },
          { kind: 'edit', draftId: row.draftId },
        ]
      : [{
          kind: 'validation',
          draftId: row.draftId,
          validationRunId: row.validationRunId,
        }];
  }
  if (stage === 'awaiting_review') {
    if (!row.submissionId || !row.draftId) {
      return authoringReadIntegrityFailure(
        'Submitted Workshop package has no action target',
      );
    }
    return [{ kind: 'review', draftId: row.draftId, submissionId: row.submissionId }];
  }
  if (stage === 'rejected') {
    if (!row.submissionId || row.decisionOutcome !== 'rejected') {
      return authoringReadIntegrityFailure('Rejected Workshop package has no rejection');
    }
    if (canMutate) return [{ kind: 'revise', submissionId: row.submissionId }];
    if (!row.draftId) {
      return authoringReadIntegrityFailure('Rejected Workshop package has no Draft');
    }
    return [{
      kind: 'review',
      draftId: row.draftId,
      submissionId: row.submissionId,
    }];
  }
  if (stage === 'approved' || stage === 'publishing' || stage === 'publish_failed') {
    if (!row.releasePublicationId || !row.draftId) {
      return authoringReadIntegrityFailure(
        'Approved Workshop package has no publication',
      );
    }
    return [{
      kind: 'publication',
      draftId: row.draftId,
      releasePublicationId: row.releasePublicationId,
    }];
  }
  if (!row.latestReleaseId) {
    return authoringReadIntegrityFailure('Published Workshop package has no release');
  }
  return canMutate
    ? [
        { kind: 'release', releaseId: row.latestReleaseId },
        { kind: 'next_version', packageRecordId: row.packageRecordId },
      ]
    : [{ kind: 'release', releaseId: row.latestReleaseId }];
}

const DASHBOARD_REJECTION_EXCERPT_MAX_CHARS = 280;

function dashboardRejection(
  row: DashboardRow,
  stage: WorkshopAuthoringDashboardStageV1,
): WorkshopAuthoringDashboardRejectionV1 | null {
  if (stage !== 'rejected') return null;
  const rejection = decodeAuthoringRejection({
    submissionId: row.submissionId,
    decisionId: row.decisionId,
    outcome: row.decisionOutcome,
    detailsEnvelope: row.decisionDetailsEnvelope,
    detailsHash: row.decisionDetailsHash,
    decidedAt: row.decidedAt,
  });
  return {
    reasonExcerpt: Array.from(rejection.reason)
      .slice(0, DASHBOARD_REJECTION_EXCERPT_MAX_CHARS)
      .join(''),
    decidedAt: rejection.decidedAt.toISOString(),
  };
}

type DashboardThumbnailAssets = Readonly<Record<string, Readonly<{
  path: string;
  blobId: BlobId;
}>>>;

// Only the immutable identity and asset fields consumed by the card are read.
// The version branches retain the existing shipped package/asset schemas.
const dashboardSubmissionProjectionSchema = z.discriminatedUnion('schemaVersion', [
  z.object({
    schemaVersion: z.literal(1),
    data: z.object({
      package: submissionContentDataSchemaV1.shape.package,
      assets: submissionContentDataSchemaV1.shape.assets,
    }),
  }),
  z.object({
    schemaVersion: z.literal(2),
    data: z.object({
      package: submissionContentDataSchemaV2.shape.package,
      assets: submissionContentDataSchemaV2.shape.assets,
    }),
  }),
  z.object({
    schemaVersion: z.union([z.literal(3), z.literal(4)]),
    data: z.object({
      package: submissionContentDataSchema.shape.package,
      assets: submissionContentDataSchema.shape.assets,
    }),
  }),
]);

function selectDashboardThumbnailAsset(
  assets: DashboardThumbnailAssets,
): readonly [string, DashboardThumbnailAssets[string]] | null {
  const candidates = Object.entries(assets);
  const selected = candidates.find(([, asset]) => (
    asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH
  )) ?? candidates.sort(([left], [right]) => compareBinaryText(left, right))[0];
  return selected ?? null;
}

function decodeDashboardSubmissionAssets(
  row: DashboardRow,
): DashboardThumbnailAssets | null {
  // Hash/bytes identify the sealed row; this card projection does not rehash
  // unselected submission content. The image read still owns its asset binding.
  if (
    !row.submissionId
    || !row.submissionDraftId
    || row.submissionRevision === null
    || row.submissionContentProjection === null
    || !row.submissionContentHash
    || row.submissionPayloadBytes === null
    || !row.submissionVersion
  ) {
    return null;
  }
  try {
    const content = dashboardSubmissionProjectionSchema.parse(row.submissionContentProjection).data;
    if (
      content.package.id !== row.packageId
      || content.package.type !== row.packageType
      || content.package.version !== row.submissionVersion
      || row.submissionDraftId !== row.draftId
      || row.submissionRevision !== row.revision
    ) {
      return null;
    }
    return content.assets;
  } catch {
    return null;
  }
}

// Frozen cards render the sealed Submission's assets; only editable cards read
// the Draft assets section.
function dashboardUsesDraftAssets(row: DashboardRow): boolean {
  return row.frozenAt === null;
}

function dashboardThumbnailPreview(
  row: DashboardRow,
  draftAssets: DashboardThumbnailAssets | undefined,
) {
  if (!row.draftId) return null;
  const assets = dashboardUsesDraftAssets(row)
    ? draftAssets
    : decodeDashboardSubmissionAssets(row);
  if (!assets) return null;
  const selected = selectDashboardThumbnailAsset(assets);
  if (!selected) return null;
  const [assetId, asset] = selected;
  return {
    kind: 'draft_asset' as const,
    draftId: row.draftId,
    assetId,
    contentVersion: workshopDraftAssetContentVersion(asset.blobId),
  };
}

/**
 * Reads card names, and the Draft assets that feed only an editable card's
 * thumbnail. A Draft whose assets section cannot be decoded loses its
 * thumbnail rather than the page: only then are editable cards read again,
 * names together and assets one Draft at a time.
 */
const readDashboardCardContent = Effect.fn('editor.dashboard.read-card-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  rows: readonly DashboardRow[],
): Effect.fn.Return<ReadonlyMap<string, AuthoringDraftReadProjection>, unknown> {
  const draftIds = (editable: boolean) => rows.flatMap((row) => (
    row.draftId && dashboardUsesDraftAssets(row) === editable ? [row.draftId] : []
  ));
  const editableIds = draftIds(true);
  const readEditable = readAuthoringDraftProjections(
    transaction,
    editableIds,
    { fixed: ['basic', 'assets'] },
  ).pipe(Effect.catchDefect(() => Effect.gen(function* () {
    const basics = yield* readAuthoringDraftProjections(transaction, editableIds, { fixed: ['basic'] });
    const assets = new Map(yield* Effect.forEach(editableIds, (draftId) => readAuthoringDraftProjections(
      transaction,
      [draftId],
      { fixed: ['assets'] },
    ).pipe(
      Effect.map((projections) => [draftId, projections.get(draftId)?.assets] as const),
      // Only this card's thumbnail is unavailable; the editor's Assets section
      // decodes the same section and fails closed there.
      Effect.catchDefect(() => Effect.succeed([draftId, undefined] as const)),
    )));
    return new Map([...basics].map(([draftId, draft]) => [
      draftId,
      { ...draft, assets: assets.get(draftId) },
    ] as const));
  })));
  // Frozen cards render their Submission's assets and never read the Draft's.
  const [editable, frozen] = yield* Effect.all([
    readEditable,
    readAuthoringDraftProjections(transaction, draftIds(false), { fixed: ['basic'] }),
  ], { concurrency: 'unbounded' });
  return new Map([...editable, ...frozen]);
});

function projectDashboardPackage(
  row: DashboardRow,
  actor: WorkshopActor,
  draft: AuthoringDraftReadProjection | undefined,
): WorkshopAuthoringDashboardPackageV1 {
  if (
    !row.packageId
    || !row.workItemId
    || !row.workflowStatus
    || !row.draftId
    || row.revision === null
    || !row.contentHash
    || row.payloadBytes === null
    || !row.baseContentHash
    || row.basePayloadBytes === null
    || !row.draftUpdatedAt
    || !draft?.basic
    || draft.revision !== row.revision
  ) {
    return authoringReadIntegrityFailure('Workshop package card lineage is incomplete');
  }
  assertAuthoringDraftFreezeByWorkflow(row.workflowStatus, row.frozenAt);
  const stage = dashboardStage(row);
  const latestRelease = authoringReleaseDescriptor(
    row.latestReleaseId,
    row.latestReleaseVersion,
    row.latestReleasePublishedAt,
  );
  if ((row.firstPublishedAt === null) !== (latestRelease === null)) {
    return authoringReadIntegrityFailure(
      'Workshop package publication marker does not match its releases',
    );
  }
  if (row.deletedAt !== null && latestRelease === null) {
    return authoringReadIntegrityFailure(
      'Removed Workshop package has no published release',
    );
  }
  if ((row.workflowStatus === 'published') !== (row.workItemReleaseId !== null)) {
    return authoringReadIntegrityFailure(
      'Workshop package workflow release lineage is inconsistent',
    );
  }
  if (
    row.workflowStatus === 'published'
    && row.workItemReleaseId !== row.latestReleaseId
  ) {
    return authoringReadIntegrityFailure(
      'Published Workshop package card release lineage is incomplete',
    );
  }
  const canMutate = canMutateAuthoringPackage(actor, row.packageType);
  return {
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    packageType: row.packageType,
    createdByProfileId: row.packageType === 'dlc' ? row.createdByProfileId : null,
    slug: row.slug,
    displayName: draft.basic.displayName,
    stage,
    version: draft.basic.version || row.submissionVersion || latestRelease?.version || null,
    isReadOnly: !canMutate || (stage !== 'draft' && stage !== 'validating'),
    removedAt: row.deletedAt?.toISOString() ?? null,
    latestRelease,
    thumbnailPreview: dashboardThumbnailPreview(row, draft.assets),
    latestRejection: dashboardRejection(row, stage),
    actions: [...dashboardActions(row, stage, canMutate)],
    lastChangedAt: maximumTimestamp(
      row.packageCreatedAt,
      row.packageUpdatedAt,
      row.workflowUpdatedAt,
      row.workflowCompletedAt,
      row.draftUpdatedAt,
      row.validationCreatedAt,
      row.validationStartedAt,
      row.validationCompletedAt,
      row.validationUpdatedAt,
      row.submittedAt,
      row.decidedAt,
      row.publicationActivityUpdatedAt,
      row.latestReleasePublishedAt,
      row.deletedAt,
    ),
  };
}

export function readAuthoringDashboardPage(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  query: WorkshopAuthoringDashboardQueryV1,
) {
  return runPromise(Effect.gen(function* () {
    if (query.ownership === 'others') requireWorkshopCapability(actor, 'edit_any_mod');
    // MOD creation identity equals its immutable owner; DLC authorship is its creator.
    const accessCondition = and(
      authoringPackageAccessCondition(actor),
      query.ownership === 'mine'
        ? eq(workshopPackages.createdByProfileId, actor.profileId)
        : ne(workshopPackages.createdByProfileId, actor.profileId),
    );
    // Scope each complete package partition before ranking historical rows.
    const accessiblePackages = transaction.select({
      packageRecordId: workshopPackages.packageRecordId,
    }).from(workshopPackages).where(accessCondition);
    const selectedWorkflow = latestAuthoringWorkflowSubquery(transaction, inArray(
      workshopPackageVersionWorkflows.packageRecordId,
      accessiblePackages,
    ));
    const latestValidation = latestAuthoringValidationSubquery(transaction, inArray(
      workshopValidationRunLineage.packageRecordId,
      accessiblePackages,
    ));
    const latestRelease = latestAuthoringReleaseSubquery(transaction, inArray(
      workshopPackageReleases.packageRecordId,
      accessiblePackages,
    ));
    const workItemRelease = authoringWorkItemReleaseSubquery(transaction);
    const publications = releasePublicationEvidenceSubquery(transaction);
    const latestAttempt = latestPublicationAttemptSubquery(transaction, accessiblePackages);
    const decisions = reviewDecisionEvidenceSubquery(transaction, 'authoring_review_decisions');

    const publication = publicationEvidenceSelection(publications, latestAttempt);
    const fields = {
      packageRecordId: workshopPackages.packageRecordId,
      packageId: workshopPackages.packageId,
      packageType: workshopPackages.type,
      createdByProfileId: workshopPackages.createdByProfileId,
      slug: workshopPackages.slug,
      ownerProfileId: workshopPackages.ownerProfileId,
      firstPublishedAt: workshopPackages.firstPublishedAt,
      deletedAt: workshopPackages.deletedAt,
      packageCreatedAt: workshopPackages.createdAt,
      packageUpdatedAt: workshopPackages.updatedAt,
      workItemId: selectedWorkflow.workItemId,
      workflowStatus: selectedWorkflow.status,
      workflowUpdatedAt: selectedWorkflow.updatedAt,
      workflowCompletedAt: selectedWorkflow.completedAt,
      draftId: workshopAuthoringDrafts.draftId,
      revision: workshopAuthoringDrafts.revision,
      contentHash: workshopAuthoringDrafts.contentHash,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
      baseContentHash: workshopAuthoringDrafts.baseContentHash,
      basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      frozenAt: workshopAuthoringDrafts.frozenAt,
      draftUpdatedAt: workshopAuthoringDrafts.updatedAt,
      validationRunId: latestValidation.validationRunId,
      validationRevision: latestValidation.revision,
      validationStatus: latestValidation.status,
      validationCreatedAt: latestValidation.createdAt,
      validationStartedAt: latestValidation.startedAt,
      validationCompletedAt: latestValidation.completedAt,
      validationUpdatedAt: latestValidation.updatedAt,
      submissionId: workshopSubmissionLineage.submissionId,
      submissionDraftId: workshopSubmissionLineage.draftId,
      submissionRevision: workshopSubmissionLineage.revision,
      submissionContentProjection: sql<unknown>`case when ${workshopAuthoringDrafts.frozenAt} is not null
        then jsonb_build_object(
          'schemaVersion', ${workshopSubmissionLineage.contentEnvelope} #> '{schemaVersion}',
          'data', jsonb_build_object(
            'package', ${workshopSubmissionLineage.contentEnvelope} #> '{data,package}',
            'assets', ${workshopSubmissionLineage.contentEnvelope} #> '{data,assets}'
          )
        ) else null end`,
      submissionContentHash: workshopSubmissionLineage.contentHash,
      submissionPayloadBytes: workshopSubmissionLineage.payloadBytes,
      submissionVersion: workshopSubmissionLineage.version,
      submittedAt: workshopSubmissionLineage.submittedAt,
      decisionId: decisions.decisionId,
      decisionOutcome: decisions.outcome,
      decisionDetailsEnvelope: decisions.detailsEnvelope,
      decisionDetailsHash: decisions.detailsHash,
      decidedAt: decisions.decidedAt,
      ...publication,
      workItemReleaseId: workItemRelease.releaseId,
      latestReleaseId: latestRelease.releaseId,
      latestReleaseVersion: latestRelease.version,
      latestReleasePublishedAt: latestRelease.publishedAt,
    };
    // This is a selection category; selected cards still validate their complete evidence.
    const stage = sql<WorkshopAuthoringDashboardStageV1>`case
      when ${workshopPackages.deletedAt} is not null then 'removed'
      when ${selectedWorkflow.status} = 'draft'
        and ${latestValidation.revision} = ${workshopAuthoringDrafts.revision}
        and ${latestValidation.status} in ('queued', 'running') then 'validating'
      when ${selectedWorkflow.status} in ('approved', 'published') then case
        when ${publications.status} = 'running' then 'publishing'
        when ${publications.status} = 'succeeded' then 'published'
        when ${latestAttempt.status} = 'failed' then 'publish_failed'
        else 'approved' end
      else ${selectedWorkflow.status}::text end`;
    const changedAt = sql<Date>`greatest(
      ${workshopPackages.createdAt}, ${workshopPackages.updatedAt},
      ${selectedWorkflow.updatedAt}, ${selectedWorkflow.completedAt}, ${workshopAuthoringDrafts.updatedAt},
      ${latestValidation.createdAt}, ${latestValidation.startedAt}, ${latestValidation.completedAt}, ${latestValidation.updatedAt},
      ${workshopSubmissionLineage.submittedAt}, ${decisions.decidedAt},
      ${publication.publicationActivityUpdatedAt}, ${latestRelease.publishedAt}, ${workshopPackages.deletedAt}
    )`;
    const select = (includeName = false) => transaction.select({
      ...fields,
      dashboardStage: stage.as('dashboard_stage'),
      dashboardName: (includeName
        ? sql<string>`${currentAuthoringDraftFixedValueSql('basic')} ->> 'displayName'`
        : sql<string>`''`).as('dashboard_name'),
      dashboardChangedAt: changedAt.as('dashboard_changed_at'),
    })
      .from(workshopPackages).$dynamic().leftJoin(
        selectedWorkflow,
        and(
          eq(selectedWorkflow.packageRecordId, workshopPackages.packageRecordId),
          eq(selectedWorkflow.selectionRank, 1),
        ),
      ).leftJoin(
        workshopAuthoringDrafts,
        eq(workshopAuthoringDrafts.workItemId, selectedWorkflow.workItemId),
      ).leftJoin(
        latestValidation,
        and(
          eq(latestValidation.draftId, workshopAuthoringDrafts.draftId),
          eq(latestValidation.selectionRank, 1),
        ),
      ).leftJoin(
        workshopSubmissionLineage,
        eq(workshopSubmissionLineage.workItemId, selectedWorkflow.workItemId),
      ).leftJoin(
        decisions,
        eq(decisions.submissionId, workshopSubmissionLineage.submissionId),
      ).leftJoin(
        publications,
        eq(publications.submissionId, workshopSubmissionLineage.submissionId),
      ).leftJoin(
        latestAttempt,
        and(
          eq(
            latestAttempt.releasePublicationId,
            publications.releasePublicationId,
          ),
          eq(latestAttempt.selectionRank, 1),
        ),
      ).leftJoin(
        workItemRelease,
        and(
          eq(workItemRelease.packageRecordId, workshopPackages.packageRecordId),
          eq(workItemRelease.workItemId, selectedWorkflow.workItemId),
        ),
      ).leftJoin(
        latestRelease,
        and(
          eq(latestRelease.packageRecordId, workshopPackages.packageRecordId),
          eq(latestRelease.semverRank, 1),
        ),
      ).where(accessCondition).$dynamic();
    const candidates = select(true).as('dashboard_candidates');
    const filters: SQL[] = [];
    filters.push(query.stage === 'removed' ? eq(candidates.dashboardStage, 'removed') : ne(candidates.dashboardStage, 'removed'));
    if (query.stage !== 'all') filters.push(eq(candidates.dashboardStage, query.stage));
    if (query.type !== 'all') filters.push(eq(candidates.packageType, query.type));
    if (query.query) {
      const search = `%${query.query.replace(/[\\%_]/g, '\\$&')}%`;
      filters.push(sql`(${candidates.dashboardName} ilike ${search}
        or ${candidates.packageId} ilike ${search})`);
    }
    switch (query.stat) {
      case 'owned': filters.push(eq(candidates.packageType, 'mod')); break;
      case 'dlc': filters.push(eq(candidates.packageType, 'dlc')); break;
      case 'drafts': filters.push(inArray(candidates.dashboardStage, ['draft', 'validating'])); break;
      case 'review': filters.push(eq(candidates.dashboardStage, 'awaiting_review')); break;
      case 'published': filters.push(sql`${candidates.firstPublishedAt} is not null`); break;
    }
    const filter = and(...filters) ?? sql`true`;
    const page = transaction.select({
      packageRecordId: candidates.packageRecordId,
      displayName: candidates.dashboardName,
      changedAt: candidates.dashboardChangedAt,
    }).from(candidates).where(filter).orderBy(
      query.sort === 'name' ? asc(sql`lower(${candidates.dashboardName})`) : desc(candidates.dashboardChangedAt),
      asc(candidates.packageId),
    ).limit(query.limit).offset(query.offset).as('dashboard_selected_page');
    const rowsQuery = select().innerJoin(page, eq(page.packageRecordId, workshopPackages.packageRecordId)).orderBy(
      query.sort === 'name' ? asc(sql`lower(${page.displayName})`) : desc(page.changedAt),
      asc(workshopPackages.packageId),
    );
    const summaryQuery = transaction.select({
      totalCount: sql<number>`(count(*) filter (where ${filter}))::integer`,
      modCount: sql<number>`(count(*) filter (where ${candidates.packageType} = 'mod'))::integer`,
      ownedModCount: sql<number>`(count(*) filter (where ${candidates.packageType} = 'mod' and ${candidates.createdByProfileId} = ${actor.profileId}))::integer`,
      manageableDlcCount: sql<number>`(count(*) filter (where ${candidates.packageType} = 'dlc'))::integer`,
      mutableDraftCount: sql<number>`(count(*) filter (where ${candidates.dashboardStage} in ('draft', 'validating')))::integer`,
      pendingReviewCount: sql<number>`(count(*) filter (where ${candidates.dashboardStage} = 'awaiting_review'))::integer`,
      publishedPackageCount: sql<number>`(count(*) filter (where ${candidates.firstPublishedAt} is not null))::integer`,
    }).from(candidates);
    const [[usage], rows, summaries] = yield* Effect.all([awaitPort(transaction.select({
        unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
        unpublishedPrivateBlobBytes: workshopProfileUsage.unpublishedPrivateBlobBytes,
        privateBlobReservedBytes: workshopProfileUsage.privateBlobReservedBytes,
      }).from(workshopProfileUsage).where(eq(
        workshopProfileUsage.profileId,
        actor.profileId,
      )).limit(1)), awaitPort(rowsQuery), awaitPort(summaryQuery)], { concurrency: 'unbounded' });

    if (!usage) {
      return authoringReadIntegrityFailure('Workshop profile usage ledger is missing');
    }
    const typedRows = rows as readonly DashboardRow[];
    const projected = yield* readDashboardCardContent(transaction, typedRows).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((cause) => Effect.sync(() => authoringReadIntegrityFailure(
        'Workshop package card content projection is invalid',
        { cause },
      ))),
    );
    const packages = typedRows.map((row) => projectDashboardPackage(
      row,
      actor,
      row.draftId ? projected.get(row.draftId) : undefined,
    ));
    const privateBlobUsedBytes = usage.unpublishedPrivateBlobBytes
      + usage.privateBlobReservedBytes;
    const summary = summaries[0];
    // The one parse of this read model; each transport bounds the bytes it emits.
    return workshopAuthoringDashboardPageSchemaV1.parse({
      permissions: {
        canCreateMod: hasWorkshopCapability(actor, 'create_mod'),
        canCreateDlc: hasWorkshopCapability(actor, 'manage_dlc'),
      },
      usage: {
        unpublishedContentBytes: usage.unpublishedContentBytes,
        unpublishedContentQuotaBytes: WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
        unpublishedPrivateBlobBytes: usage.unpublishedPrivateBlobBytes,
        privateBlobReservedBytes: usage.privateBlobReservedBytes,
        privateBlobUsedBytes,
        privateBlobQuotaBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES,
      },
      counts: {
        modCount: summary!.modCount,
        ownedModCount: summary!.ownedModCount,
        manageableDlcCount: summary!.manageableDlcCount,
        mutableDraftCount: summary!.mutableDraftCount,
        pendingReviewCount: summary!.pendingReviewCount,
        publishedPackageCount: summary!.publishedPackageCount,
      },
      packages,
      query,
      pagination: {
        totalCount: summary!.totalCount,
      },
    });
  }));
}
