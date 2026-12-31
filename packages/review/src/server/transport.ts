import 'server-only';

import { reviewEntryContent, reviewReplacementContent } from '@daoyuan/domain/content-diff/computation';
import {
  workshopPublisherIdOf,
  type WorkshopPackageType,
} from '@daoyuan/content/workshop-identity';

import { createHash } from 'node:crypto';

import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopEntryDefaultEnabled,
  workshopEntryLabel,
  workshopReviewEntryIds,
  worldbookRecursionDisabled,
} from '@daoyuan/domain/entry-content/facts';
import {
  projectReviewDiffDataTransport,
  type ReviewDiffDataV1,
} from '@daoyuan/domain/content-diff';
import type { PrePublicationCandidateResolutionV1 } from '@daoyuan/domain/resolution';
import { ResolverVersion } from '@daoyuan/domain/resolution/contracts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { createReadmePreview } from '@daoyuan/domain/readme-preview';
import {
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  reviewDecisionTransportSchemaV2,
  reviewSubmissionDetailTransportSchemaV4,
  reviewSubmissionMutationTokenSchemaV1,
  WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SECTION_PAGE_SIZE,
  WorkshopReviewError,
  authorRejectedRevisionTransportSchemaV1,
  authorSubmissionRejectionTransportSchemaV1,
  authorRejectionRevisionCasTokenSchemaV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionTransportV2,
  type ReviewDiffMetadataTransportV1,
  type ReviewQueueItemTransportV1,
  type ReviewQueueItemV1,
  type ReviewQueueReadModelV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewResolutionSummaryTransportV1,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionSectionTransport,
  type ReviewEntrySummaryTransport,
  type ReviewSubmissionOwnerTransportV1,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
  type RejectedRevisionReadModelV1,
  type SubmissionRejectionReadModelV1,
  type ReviewDecisionsReadModelV1,
  type ReviewDecisionsTransportV1,
  type ReviewDiffReplacementTransportV1,
  type ReviewSubmissionDiffTransport,
  WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS,
} from '@daoyuan/review/domain';

import { DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { utf8Prefix } from '@daoyuan/schema/text';

import { reviewDiffConversions } from './diff-conversions';
import type { ReviewSubmissionRead } from './persistence';

const AUTHOR_REJECTION_CAS_DOMAIN = 'daoyuan.workshop.author-rejection-cas.v1\0';
const REVIEW_MUTATION_CAS_DOMAIN = 'daoyuan.workshop.review-mutation-cas.v1\0';

/** A submission's verified sources with the facts a detail read computes beside them. */
type ReviewSubmissionDetail = Readonly<{
  submission: ReviewSubmissionRead['queueItem'];
  publisher: ReviewSubmissionRead['owner'];
  content: ReviewSubmissionRead['contentEnvelope'];
  validationReport: ReviewSubmissionRead['validationReportEnvelope'];
  decision: ReviewSubmissionRead['decision'];
  diff: Pick<ReviewDiffDataV1, 'isInitialRelease' | 'baselinePackage' | 'currentPackage' | 'summary'>;
  resolution: ReviewResolutionSummaryTransportV1;
  validationEvidence: ReviewSubmissionDetailTransport['validation']['evidence'];
  initialSections?: ReviewSubmissionSectionTransport[];
}>;

type SubmissionIdentity = Pick<ReviewQueueItemV1, 'submissionId' | 'snapshotHash'>;

/**
 * A compare-and-swap token names the submission state a page showed. It holds
 * no secret: authorization is checked apart from it.
 */
function submissionDigest(domain: string, { submissionId, snapshotHash }: SubmissionIdentity): string {
  return createHash('sha256')
    .update(domain, 'utf8')
    .update(submissionId, 'utf8')
    .update('\0', 'utf8')
    .update(snapshotHash, 'utf8')
    .digest('base64url');
}

export function projectReviewMutationToken(submission: SubmissionIdentity): string {
  const digest = submissionDigest(REVIEW_MUTATION_CAS_DOMAIN, submission);
  return reviewSubmissionMutationTokenSchemaV1.parse(`review_cas_v1_${digest}`);
}

export function reviewMutationTokenMatches(submission: SubmissionIdentity, candidate: string): boolean {
  const parsed = reviewSubmissionMutationTokenSchemaV1.safeParse(candidate);
  return parsed.success && projectReviewMutationToken(submission) === parsed.data;
}

function rejectionCasToken(rejection: SubmissionIdentity): string {
  const digest = submissionDigest(AUTHOR_REJECTION_CAS_DOMAIN, rejection);
  return authorRejectionRevisionCasTokenSchemaV1.parse(`rejection_cas_v1_${digest}`);
}

export function projectAuthorSubmissionRejectionTransport(
  rejection: SubmissionRejectionReadModelV1,
): AuthorSubmissionRejectionTransportV1 {
  return authorSubmissionRejectionTransportSchemaV1.parse({
    revisionCasToken: rejectionCasToken(rejection),
  });
}

export function authorRejectionCasTokenMatches(
  rejection: SubmissionRejectionReadModelV1,
  candidate: string,
): boolean {
  const parsed = authorRejectionRevisionCasTokenSchemaV1.safeParse(candidate);
  return parsed.success && rejectionCasToken(rejection) === parsed.data;
}

export function projectAuthorRejectedRevisionTransport(
  revision: RejectedRevisionReadModelV1,
): AuthorRejectedRevisionTransportV1 {
  return authorRejectedRevisionTransportSchemaV1.parse({
    draftId: revision.draftId,
  });
}

function projectOwner(item: ReviewQueueItemV1): ReviewSubmissionOwnerTransportV1 {
  return item.packageType === 'dlc'
    ? { kind: 'official' }
    : { kind: 'community', publisherId: workshopPublisherIdOf(item.packageId) };
}

function projectReviewQueueItemTransport(
  item: ReviewQueueItemV1,
): ReviewQueueItemTransportV1 {
  return {
    submissionId: item.submissionId,
    packageId: item.packageId,
    version: item.version,
    packageType: item.packageType,
    displayName: item.displayName,
    owner: projectOwner(item),
    submittedAt: item.submittedAt,
  };
}

/**
 * Projects the queue page persistence decoded into the desk's response, marking the viewer
 * among each row's reviewers. The HTTP response parses it once with the transport schema, which
 * holds the constraints only the response has.
 */
export function projectReviewQueueTransport(
  queue: ReviewQueueReadModelV1,
  viewer: WorkshopActor,
  allowedPackageTypes: readonly WorkshopPackageType[],
): ReviewQueueTransportV1 {
  return {
    allowedPackageTypes: [...allowedPackageTypes],
    lanes: queue.lanes,
    items: queue.items.map((row) => ({
      submission: projectReviewQueueItemTransport(row.submission),
      publisher: row.publisher,
      baseVersion: row.baseVersion,
      checks: row.checks,
      contents: row.contents,
      reviewers: row.reviewers.map((reviewer) => ({
        ...reviewer,
        viewer: reviewer.publisherId === viewer.publisherId,
      })),
    })),
    unavailable: queue.unavailable,
    nextCursor: queue.nextCursor,
  };
}

/**
 * Adds the viewer's package types to the Decided page persistence decoded. The rows entered typed
 * at the persistence boundary, and the response sends this value without parsing it again.
 */
export function projectReviewDecisionsTransport(
  decisions: ReviewDecisionsReadModelV1,
  allowedPackageTypes: readonly WorkshopPackageType[],
): ReviewDecisionsTransportV1 {
  return {
    allowedPackageTypes: [...allowedPackageTypes],
    ...decisions,
  };
}

function decisionTransport(decision: ReviewDecisionReadModelV1): ReviewDecisionTransportV2 {
  const identity = {
    reviewer: {
      role: decision.reviewerEffectiveRole,
    },
    decidedAt: decision.decidedAt,
  } as const;
  return decision.outcome === 'approved'
    ? {
        ...identity,
        outcome: decision.outcome,
        note: decision.note,
        releasePublication: decision.releasePublication,
      }
    : {
        ...identity,
        outcome: decision.outcome,
        reason: decision.reason,
        feedbackCount: decision.feedback.length,
      };
}

/** Checks the response inside the decision's transaction, so one that cannot be sent rolls back. */
export function projectReviewDecisionTransport(
  decision: ReviewDecisionReadModelV1,
): ReviewDecisionTransportV2 {
  return reviewDecisionTransportSchemaV2.parse(decisionTransport(decision));
}

function projectReviewDiffMetadataTransport(
  diff: ReviewSubmissionDetail['diff'],
): ReviewDiffMetadataTransportV1 {
  return {
    isInitialRelease: diff.isInitialRelease,
    baselinePackage: diff.baselinePackage,
    currentPackage: diff.currentPackage,
    summary: diff.summary,
  };
}

type ReviewDiffSides = Readonly<{
  baseline: Pick<StoredSubmissionContentData, 'entries'> | null;
  current: Pick<StoredSubmissionContentData, 'entries'>;
}>;

function replacementSide(
  content: Pick<StoredSubmissionContentData, 'entries'> | null,
  entryId: string,
): ReviewDiffReplacementTransportV1['after'] {
  const entry = content !== null && Object.hasOwn(content.entries, entryId) ? content.entries[entryId] : undefined;
  return entry !== undefined && isWorkshopReplacementEntry(entry) ? { target: { ...entry.target } } : null;
}

/** The name of a changed entry: its submitted one, or for a removed entry the one it had. A replacement is named by its target. */
function changedEntryLabel({ baseline, current }: ReviewDiffSides, entryId: string): string {
  const content = Object.hasOwn(current.entries, entryId) ? current : baseline;
  const entry = content!.entries[entryId]!;
  return isWorkshopReplacementEntry(entry) ? entry.target.entryId : workshopEntryLabel(entry);
}

/**
 * The bounded diff with what Review adds to its visible entry changes, read
 * from the two contents it compares: their names, the ones that are in-place
 * replacements on either side, and the ones converted alike.
 */
export function projectReviewDiffTransport(
  diff: ReviewDiffDataV1,
  sides: ReviewDiffSides,
): ReviewSubmissionDiffTransport {
  const projected = projectReviewDiffDataTransport(diff);
  const visible = projected.entryChanges.map(({ entryId }) => entryId);
  const replacements = visible.flatMap((entryId) => {
    const before = replacementSide(sides.baseline, entryId);
    const after = replacementSide(sides.current, entryId);
    return before === null && after === null ? [] : [{ entryId, before, after }];
  });
  const convertible = new Set(visible);
  for (const { entryId } of replacements) convertible.delete(entryId);
  return {
    ...projected,
    replacements,
    entryLabels: Object.fromEntries(visible.map((entryId) => [entryId, changedEntryLabel(sides, entryId)])),
    conversions: reviewDiffConversions(diff.entryChanges.filter(({ entryId }) => convertible.has(entryId))),
  };
}

function projectAsset(asset: ReviewSubmissionDetail['content']['data']['assets'][string]) {
  return {
    label: asset.label,
    path: asset.path,
    preview: {
      origin: asset.source.kind,
      mimeType: asset.source.mimeType,
      width: asset.source.width,
      height: asset.source.height,
      byteLength: asset.source.byteLength,
    },
  } as const;
}

/**
 * The historical releases the resolver could not select because they conflict
 * with a card component, once each, in the order the attempts first name them.
 */
function ineligibleReleases(evidence: PrePublicationCandidateResolutionV1) {
  const releases = new Map<string, ReviewResolutionSummaryTransportV1['ineligibleReleases'][number]>();
  for (const attempt of evidence.attempts) {
    if (attempt.status !== 'failed') continue;
    for (const issue of attempt.issues) {
      if (issue.code !== 'RELEASE_INELIGIBLE') continue;
      const key = `${issue.packageId}\u0000${issue.version}`;
      const known = releases.get(key);
      releases.set(key, {
        packageId: issue.packageId,
        version: issue.version,
        componentIds: [...new Set([...(known?.componentIds ?? []), ...issue.componentIds])].sort(EN_COLLATOR.compare),
      });
    }
  }
  return [...releases.values()];
}

export function projectReviewResolutionSummaryTransport(
  evidence: PrePublicationCandidateResolutionV1,
): ReviewResolutionSummaryTransportV1 {
  const ineligible = ineligibleReleases(evidence);
  return {
    resolverVersion: ResolverVersion,
    resolvable: evidence.resolvable,
    compatibleCoreVersions: evidence.compatibleCoreVersions,
    attemptCount: evidence.attempts.length,
    failedAttemptCount: evidence.attempts.filter(({ status }) => status === 'failed').length,
    ineligibleReleases: ineligible.slice(0, WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS),
    ineligibleReleaseCount: ineligible.length,
  };
}

const EN_COLLATOR = new Intl.Collator('en');

function locatorOptions(detail: Pick<ReviewSubmissionDetail, 'content'>) {
  const content = detail.content.data;
  const limit = WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS;
  const orderedEntryIds = workshopReviewEntryIds(content);
  const assets = Object.entries(content.assets)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  const dependencies = Object.entries(content.dependencies)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  const conflicts = Object.entries(content.conflicts)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  return {
    entries: orderedEntryIds.slice(0, limit).flatMap((entryId) => {
      const entry = content.entries[entryId];
      return entry ? [{ id: entryId, label: `${entryKindLabel(entry.type, DEFAULT_LOCALE)} · ${entryId}` }] : [];
    }),
    assets: assets.slice(0, limit).map(([assetId, asset]) => ({
      id: assetId,
      label: asset.label,
    })),
    styles: content.ordering.styleOrder.slice(0, limit),
    relations: {
      dependency: dependencies.slice(0, limit).map(([targetId, range]) => ({
        id: targetId,
        label: `${targetId} · ${range}`,
      })),
      conflict: conflicts.slice(0, limit).map(([targetId, range]) => ({
        id: targetId,
        label: `${targetId} · ${range}`,
      })),
    },
    truncated: [
      orderedEntryIds.length,
      assets.length,
      content.ordering.styleOrder.length,
      dependencies.length,
      conflicts.length,
    ].some((count) => count > limit),
  };
}

export function projectReviewSubmissionDetailTransport(
  detail: ReviewSubmissionDetail,
): ReviewSubmissionDetailTransport {
  const content = detail.content.data;
  return reviewSubmissionDetailTransportSchemaV4.parse({
    submission: projectReviewQueueItemTransport(detail.submission),
    publisher: detail.publisher,
    ...(detail.initialSections ? { initialSections: detail.initialSections } : {}),
    mutationToken: projectReviewMutationToken(detail.submission),
    contentSummary: {
      dependencyCount: Object.keys(content.dependencies).length,
      conflictCount: Object.keys(content.conflicts).length,
      entryCount: Object.keys(content.entries).length,
      openingPresetCount: Object.keys(content.openingPresets).length,
      styleCount: Object.keys(content.styles).length,
      assetCount: Object.keys(content.assets).length,
      hasReadme: content.readme !== null,
    },
    summary: content.summary,
    tags: content.tags,
    relations: {
      dependencies: Object.entries(content.dependencies).map(([targetId, range]) => ({
        relation: 'dependency' as const,
        targetId,
        range,
      })),
      conflicts: Object.entries(content.conflicts).map(([targetId, range]) => ({
        relation: 'conflict' as const,
        targetId,
        range,
      })),
    },
    locatorOptions: locatorOptions(detail),
    validation: {
      rulesetVersion: detail.validationReport.data.rulesetVersion,
      summary: detail.validationReport.data.summary,
      findingCount: detail.validationReport.data.findings.length,
      evidence: detail.validationEvidence,
    },
    decision: detail.decision === null
      ? null
      : decisionTransport(detail.decision),
    diff: projectReviewDiffMetadataTransport(detail.diff),
    resolution: detail.resolution,
  });
}

function paginate<Value>(items: readonly Value[], offset: number) {
  const page = items.slice(offset, offset + WORKSHOP_REVIEW_SECTION_PAGE_SIZE);
  return {
    items: page,
    total: items.length,
    nextOffset: offset + page.length < items.length ? offset + page.length : null,
  } as const;
}

/** The README preview a reviewer sees is the one the public release page will show. */
export function projectReviewMarkdownPreview(source: string | null) {
  const { preview, previewTruncated } = createReadmePreview(source);
  return {
    preview,
    sourceByteLength: source === null ? 0 : Buffer.byteLength(source, 'utf8'),
    truncated: previewTruncated,
  } as const;
}

export function projectReviewSourcePreview(source: string) {
  const sourceByteLength = Buffer.byteLength(source, 'utf8');
  return {
    preview: utf8Prefix(source, WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES),
    sourceByteLength,
    truncated: sourceByteLength > WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  } as const;
}

/**
 * A section query served from the frozen submission content alone. The
 * paginated query shape spans content and non-content kinds, so the kind is
 * narrowed rather than the union.
 */
export type ReviewContentSectionQuery = ReviewSubmissionSectionQueryV2 & Readonly<{
  kind: Exclude<ReviewSubmissionSectionQueryV2['kind'], 'validation' | 'feedback'>;
}>;

export function isReviewContentSectionQuery(
  query: ReviewSubmissionSectionQueryV2,
): query is ReviewContentSectionQuery {
  return query.kind !== 'validation' && query.kind !== 'feedback';
}

/** Projects a content section from the verified frozen content. */
export function projectReviewContentSectionTransport(
  contentEnvelope: ReviewSubmissionDetail['content'],
  query: ReviewContentSectionQuery,
): ReviewSubmissionSectionTransport {
  const content = contentEnvelope.data;

  switch (query.kind) {
    case 'opening-presets':
      return { kind: query.kind, ...paginate(content.ordering.openingPresetOrder.map((entryId, position) => ({
        entryId, displayName: content.openingPresets[entryId]!.displayName,
        scope: content.openingPresets[entryId]!.scope, position,
      })), query.offset) };
    case 'opening-preset': {
      const preset = content.openingPresets[query.entryId];
      if (!preset) throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review opening preset not found');
      return { kind: query.kind, entryId: query.entryId, preset };
    }
    case 'package':
      return {
        kind: query.kind,
        package: content.package,
        summary: content.summary,
        tags: content.tags,
      };
    case 'relations': {
      const items = [
        ...Object.entries(content.dependencies).map(([targetId, range]) => ({
          relation: 'dependency' as const, targetId, range,
        })),
        ...Object.entries(content.conflicts).map(([targetId, range]) => ({
          relation: 'conflict' as const, targetId, range,
        })),
      ].sort((left, right) => (
        EN_COLLATOR.compare(left.relation, right.relation)
        || EN_COLLATOR.compare(left.targetId, right.targetId)
      ));
      return { kind: query.kind, ...paginate(items, query.offset) };
    }
    case 'entries': {
      const ids = workshopReviewEntryIds(content);
      const items = ids.flatMap((entryId, position): ReviewEntrySummaryTransport[] => {
        const entry = content.entries[entryId];
        if (!entry) return [];
        // A replacement has no label or switch of its own: it names its target.
        if (isWorkshopReplacementEntry(entry)) {
          return [{ entryId, type: entry.type, operation: 'replace', target: { ...entry.target }, position }];
        }
        const summary = {
          entryId,
          type: entry.type,
          operation: 'add' as const,
          label: workshopEntryLabel(entry),
          position,
          enabled: workshopEntryDefaultEnabled(entry),
        };
        // Recursion flags exist only on Worldbook entity bodies.
        if (!isWorkshopEntityEntry(entry)) {
          return [{ ...summary, excludeRecursion: null, preventRecursion: null, recursionWarning: false }];
        }
        const { extensions } = entry.content.worldbook;
        return [{
          ...summary,
          excludeRecursion: extensions.exclude_recursion === true,
          preventRecursion: extensions.prevent_recursion === true,
          recursionWarning: !worldbookRecursionDisabled(extensions),
        }];
      });
      return {
        kind: query.kind,
        contentVersion: content.contentVersion,
        ...paginate(items, query.offset),
      };
    }
    case 'entry': {
      const entry = content.entries[query.entryId];
      if (!entry) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
      }
      return {
        kind: query.kind,
        contentVersion: content.contentVersion,
        entryId: query.entryId,
        type: entry.type,
        ...(isWorkshopReplacementEntry(entry)
          ? {
              operation: 'replace',
              ...projectReviewSourcePreview(JSON.stringify(reviewReplacementContent(entry))),
            }
          : {
              operation: 'add',
              ...projectReviewSourcePreview(JSON.stringify(reviewEntryContent(entry))),
            }),
      };
    }
    case 'readme':
      return { kind: query.kind, ...projectReviewMarkdownPreview(content.readme) };
    case 'styles': {
      const items = content.ordering.styleOrder.map((path, position) => ({ path, position }));
      return { kind: query.kind, ...paginate(items, query.offset) };
    }
    case 'style': {
      const source = content.styles[query.path];
      if (source === undefined) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review style not found');
      }
      return {
        kind: query.kind,
        path: query.path,
        ...projectReviewSourcePreview(source),
      };
    }
    case 'assets': {
      const items = Object.entries(content.assets)
        .sort(([left], [right]) => EN_COLLATOR.compare(left, right))
        .map(([assetId, asset]) => ({ assetId, asset: projectAsset(asset) }));
      return { kind: query.kind, ...paginate(items, query.offset) };
    }
  }

}

/** Projects one page of the verified validation report's findings. */
export function projectReviewValidationSectionTransport(
  validationReport: ReviewSubmissionDetail['validationReport'],
  offset: number,
): ReviewSubmissionSectionTransport {
  return {
    kind: 'validation',
    ...paginate(validationReport.data.findings, offset),
  };
}

/** Projects one page of a rejection's feedback; any other decision has none. */
export function projectReviewFeedbackSectionTransport(
  decision: ReviewSubmissionDetail['decision'],
  offset: number,
): ReviewSubmissionSectionTransport {
  const items = decision?.outcome === 'rejected' ? decision.feedback : [];
  return {
    kind: 'feedback',
    ...paginate(items, offset),
  };
}

/** Projects any section from the sources a full detail read verified. */
export function projectReviewSubmissionSectionTransport(
  detail: Pick<ReviewSubmissionDetail, 'content' | 'validationReport' | 'decision'>,
  query: ReviewSubmissionSectionQueryV2,
): ReviewSubmissionSectionTransport {
  if (isReviewContentSectionQuery(query)) {
    return projectReviewContentSectionTransport(detail.content, query);
  }
  return query.kind === 'validation'
    ? projectReviewValidationSectionTransport(detail.validationReport, query.offset)
    : projectReviewFeedbackSectionTransport(detail.decision, query.offset);
}
