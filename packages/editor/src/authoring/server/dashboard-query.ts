import 'server-only';

import {
  WORKSHOP_DASHBOARD_REJECTION_EXCERPT_LENGTH,
  workshopDraftAssetContentVersion,
  type WorkshopAuthoringDashboardActionV1,
  type WorkshopAuthoringDashboardPackageV1,
  type WorkshopAuthoringDashboardRejectionV1,
  type WorkshopAuthoringDashboardStageV1,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@daoyuan/domain/assets';
import type { BlobId } from '@daoyuan/domain/mod-content/primitives';
import { truncateCodePoints } from '@daoyuan/schema/text';
import {
  hasWorkshopCapability,
  hasWorkshopPackageMutationCapability,
  requireWorkshopCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  submissionContentDataSchemaV1,
  submissionContentSchemaVersionSchema,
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
import { workshopContainsPattern, type WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  latestPublicationAttemptSubquery,
  publicationEvidenceSelection,
  releasePublicationEvidenceSubquery,
  type PublicationEvidenceRow,
} from '@daoyuan/publication/server/publication-evidence';
import { reviewDecisionEvidenceSubquery } from '@daoyuan/review/decision-evidence';
import { and, asc, desc, eq, inArray, isNotNull, ne, sql, type SQL } from 'drizzle-orm';
import {
  AUTHORING_DASHBOARD_STAT_SELECTIONS,
  workshopAuthoringDashboardPageSchemaV1,
  type AuthoringDashboardStat,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { releaseThumbnailAsset } from '@daoyuan/domain/dymod/release-root-policy';

import {
  assertAuthoringDraftFreezeByWorkflow,
  asUnreadableDraftContent,
  authoringReadIntegrityFailure,
  authoringReleaseDescriptor,
} from './draft-read-context';
import { WorkshopAuthoringReadModelError } from './read-model';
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
    reasonExcerpt: truncateCodePoints(rejection.reason, WORKSHOP_DASHBOARD_REJECTION_EXCERPT_LENGTH),
    decidedAt: rejection.decidedAt.toISOString(),
  };
}

/** Receives why a card lost its thumbnail; the page itself still answers, so nothing else reports it. */
type UnreadableCardReporter = (error: unknown) => void;

function unreadableCard(message: string, cause?: unknown): WorkshopAuthoringReadModelError {
  return new WorkshopAuthoringReadModelError(
    'AUTHORING_READ_MODEL_INTEGRITY_FAILED', message, cause === undefined ? undefined : { cause },
  );
}

type DashboardThumbnailAssets = Readonly<Record<string, Readonly<{
  path: string;
  blobId: BlobId;
}>>>;

// Only the immutable identity and asset fields consumed by the card are read.
// Every shipped version keeps the v1 package and asset schemas.
const dashboardSubmissionProjectionSchema = z.object({
  schemaVersion: submissionContentSchemaVersionSchema,
  data: submissionContentDataSchemaV1.pick({ package: true, assets: true }),
});

function decodeDashboardSubmissionAssets(
  row: DashboardRow,
  reportUnreadable: UnreadableCardReporter | undefined,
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
  const content = dashboardSubmissionProjectionSchema.safeParse(row.submissionContentProjection);
  if (!content.success) {
    reportUnreadable?.(unreadableCard('The sealed Submission content of a dashboard card cannot be decoded', content.error));
    return null;
  }
  const { package: submitted, assets } = content.data.data;
  if (
    submitted.id !== row.packageId
    || submitted.type !== row.packageType
    || submitted.version !== row.submissionVersion
    || row.submissionDraftId !== row.draftId
    || row.submissionRevision !== row.revision
  ) {
    reportUnreadable?.(unreadableCard('The sealed Submission content of a dashboard card belongs to another version'));
    return null;
  }
  return assets;
}

// Frozen cards render the sealed Submission's assets; only editable cards read
// the Draft assets section.
function dashboardUsesDraftAssets(row: DashboardRow): boolean {
  return row.frozenAt === null;
}

function dashboardThumbnailPreview(
  row: DashboardRow,
  draftAssets: DashboardThumbnailAssets | undefined,
  reportUnreadable: UnreadableCardReporter | undefined,
) {
  if (!row.draftId) return null;
  const assets = dashboardUsesDraftAssets(row)
    ? draftAssets
    : decodeDashboardSubmissionAssets(row, reportUnreadable);
  if (!assets) return null;
  const selected = releaseThumbnailAsset(assets);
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
 * thumbnail rather than the page; the editor's Assets section decodes the same
 * section and fails closed there.
 */
const readDashboardCardContent = Effect.fn('editor.dashboard.read-card-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  rows: readonly DashboardRow[],
): Effect.fn.Return<ReadonlyMap<string, AuthoringDraftReadProjection>, unknown> {
  const draftIds = (editable: boolean) => rows.flatMap((row) => (
    row.draftId && dashboardUsesDraftAssets(row) === editable ? [row.draftId] : []
  ));
  // Frozen cards render their Submission's assets and never read the Draft's.
  const [editable, frozen] = yield* Effect.all([
    readAuthoringDraftProjections(transaction, draftIds(true), { fixed: ['basic'], optionalFixed: ['assets'] }),
    readAuthoringDraftProjections(transaction, draftIds(false), { fixed: ['basic'] }),
  ], { concurrency: 'unbounded' });
  return new Map([...editable, ...frozen]);
});

function projectDashboardPackage(
  row: DashboardRow,
  actor: WorkshopActor,
  draft: AuthoringDraftReadProjection | undefined,
  reportUnreadable: UnreadableCardReporter | undefined,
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
  const canMutate = hasWorkshopPackageMutationCapability(
    actor, row.packageType, row.ownerProfileId, 'edit_owned_mod',
  );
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
    thumbnailPreview: dashboardThumbnailPreview(row, draft.assets, reportUnreadable),
    latestRejection: dashboardRejection(row, stage),
    actions: [...dashboardActions(row, stage, canMutate)],
    lastChangedAt: row.dashboardChangedAt.toISOString(),
  };
}

/** The page's cards and its counts, over the packages the actor may read. */
function dashboardQueries(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  query: WorkshopAuthoringDashboardQueryV1,
) {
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
    workItemId: selectedWorkflow.workItemId,
    workflowStatus: selectedWorkflow.status,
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
  )`.mapWith(workshopPackages.updatedAt);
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
    const search = workshopContainsPattern(query.query);
    filters.push(sql`(${candidates.dashboardName} ilike ${search}
      or ${candidates.packageId} ilike ${search})`);
  }
  const inStat = (stat: AuthoringDashboardStat): SQL => {
    const { type, stages } = AUTHORING_DASHBOARD_STAT_SELECTIONS[stat];
    return and(
      stat === 'published' ? isNotNull(candidates.firstPublishedAt) : undefined,
      type === undefined ? undefined : eq(candidates.packageType, type),
      stages === undefined ? undefined : inArray(candidates.dashboardStage, [...stages]),
    ) ?? sql`true`;
  };
  if (query.stat !== 'all') filters.push(inStat(query.stat));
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
  const countWhere = (condition: SQL | undefined) => sql<number>`(count(*) filter (where ${condition}))::integer`;
  const summaryQuery = transaction.select({
    totalCount: countWhere(filter),
    modCount: countWhere(inStat('owned')),
    ownedModCount: countWhere(and(inStat('owned'), eq(candidates.createdByProfileId, actor.profileId))),
    manageableDlcCount: countWhere(inStat('dlc')),
    mutableDraftCount: countWhere(inStat('drafts')),
    pendingReviewCount: countWhere(inStat('review')),
    publishedPackageCount: countWhere(inStat('published')),
  }).from(candidates);
  return { rowsQuery, summaryQuery };
}

type SelectedDashboardRow = Awaited<ReturnType<typeof dashboardQueries>['rowsQuery']>[number];
/** A left join also empties computed publication columns, which their SQL types do not say. */
type DashboardRow = Omit<SelectedDashboardRow, keyof PublicationEvidenceRow> & PublicationEvidenceRow;

export function readAuthoringDashboardPage(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  query: WorkshopAuthoringDashboardQueryV1,
  options: Readonly<{ reportUnreadableCard?: UnreadableCardReporter }> = {},
) {
  return runPromise(Effect.gen(function* () {
    if (query.ownership === 'others') requireWorkshopCapability(actor, 'edit_any_mod');
    const { rowsQuery, summaryQuery } = dashboardQueries(transaction, actor, query);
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
    const projected = yield* readDashboardCardContent(transaction, rows).pipe(
      Effect.mapError(asUnreadableDraftContent('Workshop package card content projection is invalid')),
    );
    for (const { unreadable = [] } of projected.values()) {
      for (const cause of unreadable) {
        options.reportUnreadableCard?.(unreadableCard('The Draft assets of a dashboard card cannot be decoded', cause));
      }
    }
    const packages = rows.map((row) => projectDashboardPackage(
      row,
      actor,
      row.draftId ? projected.get(row.draftId) : undefined,
      options.reportUnreadableCard,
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
