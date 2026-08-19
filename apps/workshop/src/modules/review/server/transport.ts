import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { publisherIdSchema } from '@/modules/content/domain';
import { ResolverVersion } from '@/modules/resolution/domain';
import {
  hasWorkshopReviewCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  reviewClaimTransportSchemaV1,
  reviewDecisionReadModelSchemaV1,
  reviewDecisionTransportSchemaV1,
  projectReviewDiffDataTransport,
  reviewDiffMetadataTransportSchemaV1,
  reviewQueueItemSchemaV1,
  reviewQueueItemTransportSchemaV1,
  reviewQueueReadModelSchemaV1,
  reviewQueueTransportSchemaV1,
  reviewSubmissionDetailReadModelSchemaV1,
  reviewSubmissionDetailTransportSchemaV1,
  reviewResolutionSummaryTransportSchemaV1,
  reviewSubmissionMutationTokenSchemaV1,
  reviewSubmissionSectionQuerySchemaV1,
  reviewSubmissionSectionTransportSchemaV1,
  WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS,
  WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SOURCE_PREVIEW_MAX_BYTES,
  WORKSHOP_REVIEW_SECTION_PAGE_SIZE,
  WorkshopReviewError,
  authorRejectedRevisionTransportSchemaV1,
  authorSubmissionRejectionTransportSchemaV1,
  authorRejectionRevisionCasTokenSchemaV1,
  type ReviewClaimReadModelV1,
  type ReviewClaimTransportV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionTransportV1,
  type ReviewDiffDataV1,
  type ReviewDiffDataTransportV1,
  type ReviewDiffMetadataTransportV1,
  type ReviewQueueItemTransportV1,
  type ReviewQueueItemV1,
  type ReviewQueueReadModelV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailReadModelV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewResolutionSummaryTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
  type ReviewSubmissionOwnerTransportV1,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
  type RejectedRevisionReadModelV1,
  type SubmissionRejectionReadModelV1,
} from '@/modules/review/domain';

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
  if (item.packageType === 'dlc') return Object.freeze({ kind: 'official' });
  const separator = item.packageId.indexOf('.', 'mod:'.length);
  const publisherId = publisherIdSchema.parse(
    separator === -1 ? '' : item.packageId.slice('mod:'.length, separator),
  );
  return Object.freeze({ kind: 'community', publisherId });
}

export function projectReviewClaimTransport(
  rawClaim: ReviewClaimReadModelV1 | null,
  viewerProfileId: string,
): ReviewClaimTransportV1 {
  const ownedByViewer = rawClaim?.claimedByProfileId === viewerProfileId;
  return reviewClaimTransportSchemaV1.parse({
    claimed: rawClaim !== null,
    expiresAt: rawClaim?.expiresAt ?? null,
    ownedByViewer,
    releaseToken: ownedByViewer && rawClaim !== null
      ? {
          claimId: rawClaim.claimId,
          claimGeneration: rawClaim.claimGeneration,
        }
      : null,
  });
}

export function projectReviewQueueItemTransport(
  rawItem: ReviewQueueItemV1,
  viewerProfileId: string,
): ReviewQueueItemTransportV1 {
  const item = reviewQueueItemSchemaV1.parse(rawItem);
  return reviewQueueItemTransportSchemaV1.parse({
    submissionId: item.submissionId,
    packageId: item.packageId,
    version: item.version,
    packageType: item.packageType,
    displayName: item.displayName,
    owner: projectOwner(item),
    submittedAt: item.submittedAt,
    advisoryClaim: projectReviewClaimTransport(item.advisoryClaim, viewerProfileId),
  });
}

export function projectReviewQueueTransport(
  rawQueue: ReviewQueueReadModelV1,
  viewer: WorkshopActor,
): ReviewQueueTransportV1 {
  const queue = reviewQueueReadModelSchemaV1.parse(rawQueue);
  return reviewQueueTransportSchemaV1.parse({
    allowedPackageTypes: [
      ...(hasWorkshopReviewCapability(viewer, 'mod') ? ['mod' as const] : []),
      ...(hasWorkshopReviewCapability(viewer, 'dlc') ? ['dlc' as const] : []),
    ],
    items: queue.items.map((item) => (
      projectReviewQueueItemTransport(item, viewer.profileId)
    )),
    nextCursor: queue.nextCursor,
  });
}

export function projectReviewDecisionTransport(
  rawDecision: ReviewDecisionReadModelV1,
): ReviewDecisionTransportV1 {
  const decision = reviewDecisionReadModelSchemaV1.parse(rawDecision);
  const identity = {
    reviewer: {
      role: decision.reviewerEffectiveRole,
      label: decision.reviewerEffectiveRole === 'admin' ? '管理员' : '审核员',
    },
    decidedAt: decision.decidedAt,
  } as const;
  return reviewDecisionTransportSchemaV1.parse(decision.outcome === 'approved'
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

export function projectReviewDiffMetadataTransport(
  diff: ReviewDiffDataV1,
): ReviewDiffMetadataTransportV1 {
  return reviewDiffMetadataTransportSchemaV1.parse({
    isInitialRelease: diff.isInitialRelease,
    baselinePackage: diff.baselinePackage,
    currentPackage: diff.currentPackage,
    summary: diff.summary,
  });
}

export function projectReviewDiffTransport(
  diff: ReviewDiffDataV1,
): ReviewDiffDataTransportV1 {
  return projectReviewDiffDataTransport(diff);
}

function projectAsset(asset: ReviewSubmissionDetailReadModelV1['content']['data']['assets'][string]) {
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

export function projectReviewResolutionSummaryTransport(
  evidence: ReviewSubmissionDetailReadModelV1['resolutionEvidence'],
): ReviewResolutionSummaryTransportV1 {
  return reviewResolutionSummaryTransportSchemaV1.parse({
    resolverVersion: ResolverVersion,
    resolvable: evidence.resolvable,
    compatibleCoreVersions: evidence.compatibleCoreVersions,
    attemptCount: evidence.attempts.length,
    failedAttemptCount: evidence.attempts.filter(({ status }) => status === 'failed').length,
  });
}

function locatorOptions(detail: ReviewSubmissionDetailReadModelV1) {
  const content = detail.content.data;
  const limit = WORKSHOP_REVIEW_LOCATOR_OPTION_MAX_ITEMS;
  const orderedEntryIds = [
    ...content.ordering.worldbookOrder,
    ...content.ordering.regexOrder,
  ];
  const assets = Object.entries(content.assets)
    .sort(([left], [right]) => left.localeCompare(right, 'en'));
  const dependencies = Object.entries(content.dependencies)
    .sort(([left], [right]) => left.localeCompare(right, 'en'));
  const conflicts = Object.entries(content.conflicts)
    .sort(([left], [right]) => left.localeCompare(right, 'en'));
  const typeLabels = { worldbook: '世界书', character: '角色', regex: '正则脚本' } as const;
  return {
    entries: orderedEntryIds.slice(0, limit).flatMap((entryId) => {
      const entry = content.entries[entryId];
      return entry ? [{ id: entryId, label: `${typeLabels[entry.type]} · ${entryId}` }] : [];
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
  rawDetail: ReviewSubmissionDetailReadModelV1,
  viewerProfileId: string,
): ReviewSubmissionDetailTransportV1 {
  const detail = reviewSubmissionDetailReadModelSchemaV1.parse(rawDetail);
  const content = detail.content.data;
  const projected = reviewSubmissionDetailTransportSchemaV1.parse({
    submission: projectReviewQueueItemTransport(
      detail.submission,
      viewerProfileId,
    ),
    mutationToken: projectReviewMutationToken(detail.submission),
    contentSummary: {
      dependencyCount: Object.keys(content.dependencies).length,
      conflictCount: Object.keys(content.conflicts).length,
      entryCount: Object.keys(content.entries).length,
      styleCount: Object.keys(content.styles).length,
      assetCount: Object.keys(content.assets).length,
      hasReadme: content.readme !== null,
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

export function projectReviewMarkdownPreview(source: string | null) {
  if (source === null) {
    return { preview: null, sourceByteLength: 0, truncated: false } as const;
  }
  const sourceByteLength = Buffer.byteLength(source, 'utf8');
  if (sourceByteLength <= WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES) {
    return { preview: source, sourceByteLength, truncated: false } as const;
  }

  const boundedPrefix = utf8Prefix(source, WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES);
  const blockBoundary = boundedPrefix.lastIndexOf('\n\n');
  return {
    // An oversized first Markdown block is intentionally omitted rather than
    // returning a partial block that can misrepresent fenced or nested syntax.
    preview: blockBoundary === -1 ? '' : boundedPrefix.slice(0, blockBoundary + 2),
    sourceByteLength,
    truncated: true,
  } as const;
}

function utf8Prefix(source: string, maxBytes: number): string {
  let byteLength = 0;
  let codeUnitLength = 0;
  for (const character of source) {
    const characterBytes = Buffer.byteLength(character, 'utf8');
    if (byteLength + characterBytes > maxBytes) break;
    byteLength += characterBytes;
    codeUnitLength += character.length;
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

export function projectReviewSubmissionSectionTransport(
  rawDetail: ReviewSubmissionDetailReadModelV1,
  rawQuery: ReviewSubmissionSectionQueryV1,
): ReviewSubmissionSectionTransportV1 {
  const detail = reviewSubmissionDetailReadModelSchemaV1.parse(rawDetail);
  const query = reviewSubmissionSectionQuerySchemaV1.parse(rawQuery);
  const content = detail.content.data;
  let projected: unknown;

  switch (query.kind) {
    case 'package':
      projected = { kind: query.kind, package: content.package, summary: content.summary };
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
        left.relation.localeCompare(right.relation, 'en')
        || left.targetId.localeCompare(right.targetId, 'en')
      ));
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
    case 'entries': {
      const ids = [...content.ordering.worldbookOrder, ...content.ordering.regexOrder];
      const items = ids.flatMap((entryId, position) => {
        const entry = content.entries[entryId];
        return entry
          ? [{
              entryId,
              type: entry.type,
              label: entry.type === 'regex'
                ? entry.content.scriptName
                : entry.content.displayName,
              position,
            }]
          : [];
      });
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
    case 'entry': {
      const entry = content.entries[query.entryId];
      if (!entry) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
      }
      projected = {
        kind: query.kind,
        entryId: query.entryId,
        type: entry.type,
        ...projectReviewSourcePreview(JSON.stringify(entry.content)),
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
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([assetId, asset]) => ({ assetId, asset: projectAsset(asset) }));
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
    case 'validation':
      projected = {
        kind: query.kind,
        ...paginate(detail.validationReport.data.findings, query.offset),
      };
      break;
    case 'feedback': {
      const items = detail.decision?.outcome === 'rejected'
        ? detail.decision.feedback
        : [];
      projected = { kind: query.kind, ...paginate(items, query.offset) };
      break;
    }
  }

  return reviewSubmissionSectionTransportSchemaV1.parse(projected);
}
