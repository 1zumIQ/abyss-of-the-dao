import 'server-only';

import { reviewEntryContent } from '@daoyuan/domain/content-diff/computation';
import {
  WORKSHOP_PACKAGE_TYPES,
  workshopPublisherIdOf,
  type WorkshopPackageType,
} from '@daoyuan/content/workshop-identity';

import { createHash, timingSafeEqual } from 'node:crypto';

import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopEntryDefaultEnabled,
  workshopEntryLabel,
  workshopReleaseInventoryEntryIds,
  workshopReplacementEntries,
} from '@daoyuan/domain/entry-content/facts';
import {
  projectReviewDiffDataTransport,
  type ReviewDiffDataV1,
} from '@daoyuan/domain/content-diff';
import { ResolverVersion } from '@daoyuan/domain/resolution/contracts';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { createReadmePreview } from '@daoyuan/domain/readme-preview';
import {
  hasWorkshopReviewCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  reviewDecisionReadModelSchemaV1,
  reviewDecisionTransportSchemaV2,
  reviewDiffMetadataTransportSchemaV1,
  reviewSubmissionDetailTransportSchemaV4,
  reviewResolutionSummaryTransportSchemaV1,
  reviewSubmissionMutationTokenSchemaV1,
  reviewSubmissionSectionQuerySchemaV2,
  reviewSubmissionSectionTransportSchemaV3,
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
  type ReviewSubmissionDetailReadModelV2,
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
  reviewAllowedPackageTypesSchemaV1,
  type ReviewDecisionsReadModelV1,
  type ReviewDecisionsTransportV1,
  type ReviewDiffReplacementTransportV1,
  type ReviewSubmissionDiffTransport,
  WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS,
} from '@daoyuan/review/domain';

import { reviewEntryKindLabel } from '../ui/kinds/labels';

const AUTHOR_REJECTION_CAS_DOMAIN = 'daoyuan.workshop.author-rejection-cas.v1\0';
const REVIEW_MUTATION_CAS_DOMAIN = 'daoyuan.workshop.review-mutation-cas.v1\0';

export function projectReviewMutationToken(
  submission: Pick<ReviewQueueItemV1, 'submissionId' | 'snapshotHash'>,
): string {
  const digest = createHash('sha256')
    .update(REVIEW_MUTATION_CAS_DOMAIN, 'utf8')
    .update(submission.submissionId, 'utf8')
    .update('\0', 'utf8')
    .update(submission.snapshotHash, 'utf8')
    .digest('base64url');
  return reviewSubmissionMutationTokenSchemaV1.parse(`review_cas_v1_${digest}`);
}

export function reviewMutationTokenMatches(
  submission: Pick<ReviewQueueItemV1, 'submissionId' | 'snapshotHash'>,
  candidate: string,
): boolean {
  const parsed = reviewSubmissionMutationTokenSchemaV1.safeParse(candidate);
  if (!parsed.success) return false;
  const expected = Buffer.from(projectReviewMutationToken(submission), 'utf8');
  const actual = Buffer.from(parsed.data, 'utf8');
  return expected.byteLength === actual.byteLength && timingSafeEqual(expected, actual);
}

function rejectionCasToken(
  rejection: Pick<SubmissionRejectionReadModelV1, 'submissionId' | 'snapshotHash'>,
): string {
  const digest = createHash('sha256')
    .update(AUTHOR_REJECTION_CAS_DOMAIN, 'utf8')
    .update(rejection.submissionId, 'utf8')
    .update('\0', 'utf8')
    .update(rejection.snapshotHash, 'utf8')
    .digest('base64url');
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
  if (!parsed.success) return false;
  const expected = Buffer.from(rejectionCasToken(rejection), 'utf8');
  const actual = Buffer.from(parsed.data, 'utf8');
  return expected.byteLength === actual.byteLength && timingSafeEqual(expected, actual);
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

/** The package types the viewer reviews, in canonical order. */
function reviewablePackageTypes(viewer: WorkshopActor) {
  return WORKSHOP_PACKAGE_TYPES.filter((packageType) => (
    hasWorkshopReviewCapability(viewer, packageType)
  ));
}

/**
 * Projects the queue page persistence decoded into the desk's response, marking the viewer
 * among each row's reviewers. The HTTP response parses it once with the transport schema, which
 * holds the constraints only the response has.
 */
export function projectReviewQueueTransport(
  queue: ReviewQueueReadModelV1,
  viewer: WorkshopActor,
): ReviewQueueTransportV1 {
  return {
    allowedPackageTypes: reviewablePackageTypes(viewer),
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
 * Adds the viewer's package types to the Decided page persistence decoded. Only the added field
 * is checked here: the rows entered typed at the persistence boundary, and the response sends
 * this value without parsing it again.
 */
export function projectReviewDecisionsTransport(
  decisions: ReviewDecisionsReadModelV1,
  allowedPackageTypes: readonly WorkshopPackageType[],
): ReviewDecisionsTransportV1 {
  return {
    allowedPackageTypes: reviewAllowedPackageTypesSchemaV1.parse(
      WORKSHOP_PACKAGE_TYPES.filter((type) => allowedPackageTypes.includes(type)),
    ),
    ...decisions,
  };
}

export function projectReviewDecisionTransport(
  rawDecision: ReviewDecisionReadModelV1,
): ReviewDecisionTransportV2 {
  const decision = reviewDecisionReadModelSchemaV1.parse(rawDecision);
  const identity = {
    reviewer: {
      role: decision.reviewerEffectiveRole,
    },
    decidedAt: decision.decidedAt,
  } as const;
  return reviewDecisionTransportSchemaV2.parse(decision.outcome === 'approved'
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
      });
}

function projectReviewDiffMetadataTransport(
  diff: Pick<ReviewDiffDataV1, 'isInitialRelease' | 'baselinePackage' | 'currentPackage' | 'summary'>,
): ReviewDiffMetadataTransportV1 {
  return reviewDiffMetadataTransportSchemaV1.parse({
    isInitialRelease: diff.isInitialRelease,
    baselinePackage: diff.baselinePackage,
    currentPackage: diff.currentPackage,
    summary: diff.summary,
  });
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

/**
 * The bounded diff with the visible entry changes that are in-place
 * replacements on either side, read from the two contents it compares.
 */
export function projectReviewDiffTransport(
  diff: ReviewDiffDataV1,
  sides: ReviewDiffSides,
): ReviewSubmissionDiffTransport {
  const projected = projectReviewDiffDataTransport(diff);
  const replacements = projected.entryChanges.flatMap(({ entryId }) => {
    const before = replacementSide(sides.baseline, entryId);
    const after = replacementSide(sides.current, entryId);
    return before === null && after === null ? [] : [{ entryId, before, after }];
  });
  return { ...projected, replacements };
}

function projectAsset(asset: ReviewSubmissionDetailReadModelV2['content']['data']['assets'][string]) {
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
function ineligibleReleases(evidence: ReviewSubmissionDetailReadModelV2['resolutionEvidence']) {
  const releases = new Map<string, Readonly<{ packageId: string; version: string; componentIds: readonly string[] }>>();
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
  evidence: ReviewSubmissionDetailReadModelV2['resolutionEvidence'],
): ReviewResolutionSummaryTransportV1 {
  const ineligible = ineligibleReleases(evidence);
  return reviewResolutionSummaryTransportSchemaV1.parse({
    resolverVersion: ResolverVersion,
    resolvable: evidence.resolvable,
    compatibleCoreVersions: evidence.compatibleCoreVersions,
    attemptCount: evidence.attempts.length,
    failedAttemptCount: evidence.attempts.filter(({ status }) => status === 'failed').length,
    ineligibleReleases: ineligible.slice(0, WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS),
    ineligibleReleaseCount: ineligible.length,
  });
}

const EN_COLLATOR = new Intl.Collator('en');

/**
 * Every entry in the order Review lists them: additions in their signed
 * inventory order, then in-place replacements, which have no ordering slot,
 * by binary entry ID.
 */
function reviewEntryIds(content: Pick<StoredSubmissionContentData, 'entries' | 'ordering'>): readonly string[] {
  return [
    ...workshopReleaseInventoryEntryIds(content.ordering),
    ...workshopReplacementEntries(content.entries).map(([entryId]) => entryId),
  ];
}

function locatorOptions(detail: Pick<ReviewSubmissionDetailReadModelV2, 'content'>) {
  const content = detail.content.data;
  const limit = WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS;
  const orderedEntryIds = reviewEntryIds(content);
  const assets = Object.entries(content.assets)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  const dependencies = Object.entries(content.dependencies)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  const conflicts = Object.entries(content.conflicts)
    .sort(([left], [right]) => EN_COLLATOR.compare(left, right));
  return {
    entries: orderedEntryIds.slice(0, limit).flatMap((entryId) => {
      const entry = content.entries[entryId];
      return entry ? [{ id: entryId, label: `${reviewEntryKindLabel(entry.type)} · ${entryId}` }] : [];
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
  detail: Omit<ReviewSubmissionDetailReadModelV2, 'diff'> & Readonly<{
    diff: Parameters<typeof projectReviewDiffMetadataTransport>[0];
    initialSections?: ReviewSubmissionSectionTransport[];
    publisher: ReviewSubmissionDetailTransport['publisher'];
  }>,
): ReviewSubmissionDetailTransport {
  const content = detail.content.data;
  const projected = reviewSubmissionDetailTransportSchemaV4.parse({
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
      : projectReviewDecisionTransport(detail.decision),
    diff: projectReviewDiffMetadataTransport(detail.diff),
    resolution: projectReviewResolutionSummaryTransport(
      detail.resolutionEvidence,
    ),
  });
  return projected;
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

function utf8Prefix(source: string, maxBytes: number): string {
  let byteLength = 0;
  let codeUnitLength = 0;
  while (codeUnitLength < source.length) {
    const point = source.codePointAt(codeUnitLength)!;
    const characterBytes = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    if (byteLength + characterBytes > maxBytes) break;
    byteLength += characterBytes;
    codeUnitLength += point > 0xffff ? 2 : 1;
  }
  return source.slice(0, codeUnitLength);
}

export function projectReviewSourcePreview(source: string) {
  const sourceByteLength = Buffer.byteLength(source, 'utf8');
  return {
    preview: sourceByteLength <= WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES
      ? source
      : utf8Prefix(source, WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES),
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
  contentEnvelope: ReviewSubmissionDetailReadModelV2['content'],
  query: ReviewContentSectionQuery,
): ReviewSubmissionSectionTransport {
  const content = contentEnvelope.data;
  let projected: unknown;

  switch (query.kind) {
    case 'opening-presets':
      projected = { kind: query.kind, ...paginate(content.ordering.openingPresetOrder.map((entryId, position) => ({
        entryId, displayName: content.openingPresets[entryId]!.displayName,
        scope: content.openingPresets[entryId]!.scope, position,
      })), query.offset) };
      break;
    case 'opening-preset': {
      const preset = content.openingPresets[query.entryId];
      if (!preset) throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review opening preset not found');
      projected = { kind: query.kind, entryId: query.entryId, preset };
      break;
    }
    case 'package':
      projected = {
        kind: query.kind,
        package: content.package,
        summary: content.summary,
        tags: content.tags,
      };
      break;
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
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
    case 'entries': {
      const ids = reviewEntryIds(content);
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
        const excludeRecursion = entry.content.worldbook.extensions.exclude_recursion === true;
        const preventRecursion = entry.content.worldbook.extensions.prevent_recursion === true;
        return [{
          ...summary,
          excludeRecursion,
          preventRecursion,
          recursionWarning: !(excludeRecursion && preventRecursion),
        }];
      });
      projected = {
        kind: query.kind,
        contentVersion: content.contentVersion,
        ...paginate(items, query.offset),
      };
      break;
    }
    case 'entry': {
      const entry = content.entries[query.entryId];
      if (!entry) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
      }
      projected = {
        kind: query.kind,
        contentVersion: content.contentVersion,
        entryId: query.entryId,
        type: entry.type,
        ...(isWorkshopReplacementEntry(entry)
          ? {
              operation: 'replace',
              ...projectReviewSourcePreview(JSON.stringify({ target: entry.target, patch: entry.patch })),
            }
          : {
              operation: 'add',
              ...projectReviewSourcePreview(JSON.stringify(reviewEntryContent(entry))),
            }),
      };
      break;
    }
    case 'readme':
      projected = { kind: query.kind, ...projectReviewMarkdownPreview(content.readme) };
      break;
    case 'styles': {
      const items = content.ordering.styleOrder.map((path, position) => ({ path, position }));
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
    case 'style': {
      const source = content.styles[query.path];
      if (source === undefined) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review style not found');
      }
      projected = {
        kind: query.kind,
        path: query.path,
        ...projectReviewSourcePreview(source),
      };
      break;
    }
    case 'assets': {
      const items = Object.entries(content.assets)
        .sort(([left], [right]) => EN_COLLATOR.compare(left, right))
        .map(([assetId, asset]) => ({ assetId, asset: projectAsset(asset) }));
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
  }

  return reviewSubmissionSectionTransportSchemaV3.parse(projected);
}

/** Projects one page of the verified validation report's findings. */
export function projectReviewValidationSectionTransport(
  validationReport: ReviewSubmissionDetailReadModelV2['validationReport'],
  offset: number,
): ReviewSubmissionSectionTransport {
  return reviewSubmissionSectionTransportSchemaV3.parse({
    kind: 'validation',
    ...paginate(validationReport.data.findings, offset),
  });
}

/** Projects one page of a rejection's feedback; any other decision has none. */
export function projectReviewFeedbackSectionTransport(
  decision: ReviewSubmissionDetailReadModelV2['decision'],
  offset: number,
): ReviewSubmissionSectionTransport {
  const items = decision?.outcome === 'rejected' ? decision.feedback : [];
  return reviewSubmissionSectionTransportSchemaV3.parse({
    kind: 'feedback',
    ...paginate(items, offset),
  });
}

/** Projects any section from the sources a full detail read verified. */
export function projectReviewSubmissionSectionTransport(
  detail: Pick<
    ReviewSubmissionDetailReadModelV2,
    'content' | 'validationReport' | 'decision'
  >,
  rawQuery: ReviewSubmissionSectionQueryV2,
): ReviewSubmissionSectionTransport {
  const query = reviewSubmissionSectionQuerySchemaV2.parse(rawQuery);
  if (isReviewContentSectionQuery(query)) {
    return projectReviewContentSectionTransport(detail.content, query);
  }
  return query.kind === 'validation'
    ? projectReviewValidationSectionTransport(detail.validationReport, query.offset)
    : projectReviewFeedbackSectionTransport(detail.decision, query.offset);
}
