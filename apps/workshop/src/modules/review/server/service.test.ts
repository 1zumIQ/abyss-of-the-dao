import { describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'node:crypto';

import type { WorkshopActor } from '@/modules/identity/domain';
import {
  PUBLICATION_BUILD_PROFILE_V1,
} from '@/modules/publication/domain';
import { buildReleaseImageBlobPathname } from '@/platform/blob';
import {
  reviewDecisionReadModelSchemaV1,
  type ReviewDecisionReadModelV1,
} from '@/modules/review/domain';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV1,
} from '@/modules/resolution/domain';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
} from '@/modules/validation/domain';
import {
  encodeSubmissionContent,
  encodeValidationExecutionReport,
  sha256CanonicalJson,
} from '@/modules/validation/server';
import {
  createReviewTestCatalog as createValidTrustedCatalog,
  createReviewTestSnapshot as createValidValidationSnapshot,
  reviewTestIds as validationTestIds,
} from './test-fixtures';

import type {
  ReviewSubmissionRead,
  WorkshopReviewPersistence,
} from './persistence';
import { createWorkshopApprovalPublicationPlanFactory } from './approval-publication';
import { createWorkshopReviewService } from './service';

const ids = {
  reviewer: '019b1022-8a8e-7a86-96e8-3d458ac37001',
  publisher: '019b1022-8a8e-7a86-96e8-3d458ac37002',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac37003',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac37004',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac37005',
  feedback: '019b1022-8a8e-7a86-96e8-3d458ac37006',
  claim: '019b1022-8a8e-7a86-96e8-3d458ac37007',
  audit: '019b1022-8a8e-7a86-96e8-3d458ac37008',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac37009',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac3700a',
  plannedRelease: '019b1022-8a8e-7a86-96e8-3d458ac3700b',
  attempt: '019b1022-8a8e-7a86-96e8-3d458ac3700c',
  baseRelease: '019b1022-8a8e-7a86-96e8-3d458ac3700d',
} as const;

function actor(
  roles: WorkshopActor['roles'],
  options: Readonly<{ status?: WorkshopActor['status']; profileId?: string }> = {},
): WorkshopActor {
  return {
    profileId: options.profileId ?? ids.reviewer,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: options.status ?? 'active',
    roles,
  };
}

const snapshot = createValidValidationSnapshot();
const projection = projectValidationSnapshotToSubmissionContent(snapshot);
if (!projection.success) throw new TypeError('Expected a valid submission fixture');
const content = projection.data;
const report = {
  validationRunId: validationTestIds.validationRunId,
  snapshotId: validationTestIds.snapshotId,
  draftId: validationTestIds.draftId,
  revision: snapshot.revision,
  sourceDraftHash: snapshot.sourceDraftHash,
  snapshotHash: 'a'.repeat(64),
  catalogHash: snapshot.catalogHash,
  rulesetVersion: 'review-tests-v1',
  rulesetManifestHash: 'b'.repeat(64),
  status: 'completed' as const,
  findings: [],
  summary: {
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    gate: 'passed' as const,
  },
};
const encodedReport = encodeValidationExecutionReport(report);

function submissionRead(options: Readonly<{
  packageType?: 'dlc' | 'mod';
  ownerProfileId?: string | null;
  decision?: ReviewDecisionReadModelV1 | null;
  baseReleaseId?: string | null;
}> = {}): ReviewSubmissionRead {
  const packageType = options.packageType ?? 'mod';
  const packageId = packageType === 'mod'
    ? content.package.id
    : 'dlc:daoyuan.snow';
  const packageContent = packageType === 'mod'
    ? content
    : {
        ...content,
        package: {
          type: 'dlc' as const,
          id: packageId,
          name: 'daoyuan.snow',
          version: content.package.version,
          displayName: content.package.displayName,
        },
      };
  return {
    queueItem: {
      submissionId: ids.submission,
      packageRecordId: validationTestIds.packageRecordId,
      workItemId: validationTestIds.workItemId,
      snapshotId: validationTestIds.snapshotId,
      snapshotHash: report.snapshotHash,
      validationRunId: validationTestIds.validationRunId,
      rulesetVersion: report.rulesetVersion,
      rulesetManifestHash: report.rulesetManifestHash,
      reportHash: encodedReport.reportHash,
      contentHash: encodeSubmissionContent(packageContent).contentHash,
      packageId,
      version: content.package.version,
      packageType,
      displayName: content.package.displayName,
      ownerProfileId: packageType === 'dlc'
        ? null
        : (options.ownerProfileId ?? ids.publisher),
      submittedAt: '2026-07-19T00:00:00.000Z',
      advisoryClaim: null,
    },
    baseReleaseId: options.baseReleaseId ?? null,
    workflowStatus: options.decision ? options.decision.outcome : 'awaiting_review',
    contentEnvelope: submissionContentCodec.encode(packageContent),
    content: packageContent,
    validationReportEnvelope: {
      schemaVersion: 1,
      data: report,
    },
    decision: options.decision ?? null,
  };
}

function approvedDecision(
  submission = submissionRead(),
  note: string | null = null,
): ReviewDecisionReadModelV1 {
  return reviewDecisionReadModelSchemaV1.parse({
    decisionId: ids.decision,
    submissionId: submission.queueItem.submissionId,
    packageRecordId: submission.queueItem.packageRecordId,
    workItemId: submission.queueItem.workItemId,
    snapshotId: submission.queueItem.snapshotId,
    snapshotHash: submission.queueItem.snapshotHash,
    validationRunId: submission.queueItem.validationRunId,
    rulesetVersion: submission.queueItem.rulesetVersion,
    rulesetManifestHash: submission.queueItem.rulesetManifestHash,
    reportHash: submission.queueItem.reportHash,
    contentHash: submission.queueItem.contentHash,
    packageId: submission.queueItem.packageId,
    version: submission.queueItem.version,
    reviewerProfileId: ids.reviewer,
    reviewerEffectiveRole: 'moderator',
    detailsHash: 'c'.repeat(64),
    decidedAt: '2026-07-19T00:01:00.000Z',
    outcome: 'approved',
    note,
    releasePublication: {
      releasePublicationId: ids.publication,
      status: 'pending',
    },
  });
}

function rejectedDecision(submission = submissionRead()): ReviewDecisionReadModelV1 {
  return reviewDecisionReadModelSchemaV1.parse({
    decisionId: ids.decision,
    submissionId: submission.queueItem.submissionId,
    packageRecordId: submission.queueItem.packageRecordId,
    workItemId: submission.queueItem.workItemId,
    snapshotId: submission.queueItem.snapshotId,
    snapshotHash: submission.queueItem.snapshotHash,
    validationRunId: submission.queueItem.validationRunId,
    rulesetVersion: submission.queueItem.rulesetVersion,
    rulesetManifestHash: submission.queueItem.rulesetManifestHash,
    reportHash: submission.queueItem.reportHash,
    contentHash: submission.queueItem.contentHash,
    packageId: submission.queueItem.packageId,
    version: submission.queueItem.version,
    reviewerProfileId: ids.reviewer,
    reviewerEffectiveRole: 'moderator',
    detailsHash: 'c'.repeat(64),
    decidedAt: '2026-07-19T00:01:00.000Z',
    outcome: 'rejected',
    reason: 'Please clarify the entry.',
    feedback: [{
      source: 'review',
      feedbackId: ids.feedback,
      code: 'review_feedback',
      message: 'Clarify this field.',
      locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      relatedLocators: [],
    }],
  });
}

function persistenceMock(
  overrides: Partial<WorkshopReviewPersistence<null>> = {},
): WorkshopReviewPersistence<null> {
  const unused = async () => {
    throw new Error('Unexpected review persistence operation');
  };
  return {
    listQueue: unused,
    readSubmission: unused,
    readSubmissionAsset: unused,
    acquireClaim: unused,
    releaseClaim: unused,
    lockDecisionTarget: unused,
    persistDecision: unused,
    ...overrides,
  } as WorkshopReviewPersistence<null>;
}

function frozenCatalog(value = createValidTrustedCatalog()) {
  const envelope = trustedCatalogSnapshotCodec.encode(value);
  return { envelope, catalogHash: sha256CanonicalJson(envelope).sha256 };
}

function service(
  persistence: WorkshopReviewPersistence<null>,
  options: Readonly<{
    catalog?: ReturnType<typeof frozenCatalog>;
    generatedIds?: readonly string[];
  }> = {},
) {
  const generated = [...(options.generatedIds ?? [
    ids.decision,
    ids.audit,
    ids.publication,
    ids.plannedRelease,
    ids.attempt,
  ])];
  return createWorkshopReviewService({
    persistence,
    baseline: { readBaseline: async () => null },
    catalog: { readCurrent: async () => options.catalog ?? frozenCatalog() },
    assetPreview: {
      read: async (source) => ({
        bytes: new TextEncoder().encode('test'),
        contentType: source.mimeType,
        etag: 'preview-etag',
      }),
    },
    createRejectedRevisionDraft: async () => ({
      ok: false,
      code: 'REJECTED_REVISION_CONFLICT',
    }),
    approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory({
      environment: 'preview',
      trustDomain: 'preview',
      activeKeyId: 'workshop-preview-review-tests-v1',
      publicStoreIdentity: 'workshop-preview-blob-public',
      publicOrigin: 'https://workshop-preview.public.blob.example.test',
      buildProfile: PUBLICATION_BUILD_PROFILE_V1,
    }),
    generateId: () => generated.shift() ?? ids.audit,
    now: () => '2026-07-19T00:00:30.000Z',
  });
}

const queueQuery = {
  schemaVersion: 1 as const,
  data: { packageType: 'all' as const, cursor: null, limit: 30 },
};

describe('Workshop review service authorization', () => {
  it('enforces publisher, moderator, admin, and banned queue permissions', async () => {
    const seen: Array<readonly ('dlc' | 'mod')[]> = [];
    const review = service(persistenceMock({
      listQueue: async (_transaction, query) => {
        seen.push(query.allowedPackageTypes);
        return { ok: true, value: { items: [], nextCursor: null } };
      },
    }));

    await expect(review.listQueue(actor([]), null, queueQuery))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
    await review.listQueue(actor(['moderator']), null, queueQuery);
    await review.listQueue(actor(['admin']), null, queueQuery);
    await expect(review.listQueue(actor(['admin'], { status: 'banned' }), null, queueQuery))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
    expect(seen).toEqual([['mod'], ['dlc', 'mod']]);
  });

  it('allows a current moderator to self-review an owned MOD but not a DLC', async () => {
    const moderator = actor(['moderator']);
    const owned = submissionRead({ ownerProfileId: moderator.profileId });
    const persistDecision = jest.fn<
      WorkshopReviewPersistence<null>['persistDecision']
    >(async () => ({
      ok: true as const,
      value: approvedDecision(owned, 'Looks good.'),
    }));
    const review = service(persistenceMock({
      lockDecisionTarget: async () => ({
        ok: true,
        value: {
          ...owned,
          reviewerProfileId: moderator.profileId,
          reviewerEffectiveRole: 'moderator',
        },
      }),
      persistDecision,
    }));
    await expect(review.approveSubmission(moderator, null, {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
        note: 'Looks good.',
      },
    })).resolves.toMatchObject({ changed: true });
    expect(persistDecision).toHaveBeenCalledTimes(1);

    const dlc = submissionRead({ packageType: 'dlc' });
    const dlcReview = service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: dlc }),
    }));
    await expect(dlcReview.getSubmission(moderator, null, ids.submission))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
  });

  it('lets an active MOD owner read the frozen rejection reason without review access', async () => {
    const owner = actor([], { profileId: ids.publisher });
    const source = submissionRead({ ownerProfileId: owner.profileId });
    const decision = reviewDecisionReadModelSchemaV1.parse({
      ...rejectedDecision(source),
      feedback: [],
    });
    if (decision.outcome !== 'rejected') throw new TypeError('Expected a rejection');
    const rejected = submissionRead({
      ownerProfileId: owner.profileId,
      decision,
    });
    const review = service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: rejected }),
    }));

    await expect(review.getRejection(owner, null, ids.submission)).resolves.toEqual({
      decisionId: decision.decisionId,
      submissionId: decision.submissionId,
      packageRecordId: decision.packageRecordId,
      workItemId: decision.workItemId,
      snapshotId: decision.snapshotId,
      snapshotHash: decision.snapshotHash,
      validationRunId: decision.validationRunId,
      rulesetVersion: decision.rulesetVersion,
      rulesetManifestHash: decision.rulesetManifestHash,
      reportHash: decision.reportHash,
      contentHash: decision.contentHash,
      packageId: decision.packageId,
      version: decision.version,
      reason: decision.reason,
      feedback: [],
      decidedAt: decision.decidedAt,
    });
    await expect(review.getRejection(actor([]), null, ids.submission))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
  });
});

describe('Workshop review decision idempotency and current facts', () => {
  it('accepts harmless catalog drift and freezes exact current catalog B', async () => {
    const target = submissionRead({ baseReleaseId: ids.baseRelease });
    const persistDecision = jest.fn<
      WorkshopReviewPersistence<null>['persistDecision']
    >(async () => ({
      ok: true as const,
      value: approvedDecision(target),
    }));
    const validationCatalog = createValidTrustedCatalog();
    const currentCatalog = trustedCatalogSnapshotDataSchemaV1.parse({
      ...validationCatalog,
      cardManifests: validationCatalog.cardManifests.map((manifest) => ({
        ...manifest,
        cardManifestHash: `sha256:${'d'.repeat(64)}`,
      })),
    });
    const catalog = frozenCatalog(currentCatalog);
    expect(catalog.catalogHash).not.toBe(snapshot.catalogHash);
    const review = service(persistenceMock({
      lockDecisionTarget: async () => ({
        ok: true,
        value: {
          ...target,
          reviewerProfileId: ids.reviewer,
          reviewerEffectiveRole: 'moderator',
        },
      }),
      persistDecision,
    }), {
      catalog,
      generatedIds: [
        ids.decision,
        ids.audit,
        ids.publication,
        ids.plannedRelease,
        ids.attempt,
      ],
    });

    await review.approveSubmission(actor(['moderator']), null, {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
        note: null,
      },
    });

    expect(persistDecision).toHaveBeenCalledWith(null, expect.objectContaining({
      decisionId: ids.decision,
      auditEventId: ids.audit,
      publication: expect.objectContaining({
        releasePublicationId: ids.publication,
        initialAttemptId: ids.attempt,
        buildPlan: {
          configuration: 'configured',
          plannedReleaseId: ids.plannedRelease,
          sourceLineage: expect.objectContaining({
            releasePublicationId: ids.publication,
            approvalDecisionId: ids.decision,
            baseReleaseId: ids.baseRelease,
            contentHash: target.queueItem.contentHash,
          }),
          environment: 'preview',
          trustDomain: 'preview',
          keyId: 'workshop-preview-review-tests-v1',
          buildProfile: PUBLICATION_BUILD_PROFILE_V1,
          publicStoreIdentity: 'workshop-preview-blob-public',
          publicOrigin: 'https://workshop-preview.public.blob.example.test',
          approvalCatalog: catalog.envelope,
          approvalCatalogHash: catalog.catalogHash,
          frozenAt: '2026-07-19T00:00:30.000Z',
        },
      }),
    }));
  });

  it('replays an exact rejection and conflicts on changed or opposite commands', async () => {
    const existing = rejectedDecision();
    const target = submissionRead({ decision: existing });
    const persistDecision = jest.fn<
      WorkshopReviewPersistence<null>['persistDecision']
    >(async () => { throw new Error('Unexpected decision persistence'); });
    const review = service(persistenceMock({
      lockDecisionTarget: async () => ({
        ok: true,
        value: {
          ...target,
          reviewerProfileId: ids.reviewer,
          reviewerEffectiveRole: 'moderator',
        },
      }),
      persistDecision,
    }));
    const command = {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
        reason: 'Please clarify the entry.',
        feedback: [{
          message: 'Clarify this field.',
          locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
          relatedLocators: [],
        }],
      },
    };
    await expect(review.rejectSubmission(actor(['moderator']), null, command))
      .resolves.toEqual({ decision: existing, changed: false });
    await expect(review.rejectSubmission(actor(['moderator']), null, {
      ...command,
      data: { ...command.data, reason: 'A different reason.' },
    })).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' });
    await expect(review.approveSubmission(actor(['moderator']), null, {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
        note: null,
      },
    })).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' });
    expect(persistDecision).not.toHaveBeenCalled();
  });

  it('blocks approval when the exact version has entered the current catalog', async () => {
    const current = trustedCatalogSnapshotDataSchemaV1.parse({
      ...createValidTrustedCatalog(),
      packages: [{
        availability: 'available',
        id: content.package.id,
        type: 'mod',
        releases: [{
          version: content.package.version,
          artifactSha256: 'd'.repeat(64),
          blobIds: [],
          dependencies: content.dependencies,
          conflicts: content.conflicts,
          entries: Object.entries(content.entries).map(([entryId, entry]) => ({
            entryId,
            kind: entry.type,
            defaultEnabled: entry.type === 'worldbook' ? entry.content.enabled : true,
          })),
        }],
      }],
    });
    const target = submissionRead();
    const persistDecision = jest.fn<
      WorkshopReviewPersistence<null>['persistDecision']
    >(async () => { throw new Error('Unexpected decision persistence'); });
    const review = service(persistenceMock({
      lockDecisionTarget: async () => ({
        ok: true,
        value: {
          ...target,
          reviewerProfileId: ids.reviewer,
          reviewerEffectiveRole: 'moderator',
        },
      }),
      persistDecision,
    }), { catalog: frozenCatalog(current) });

    await expect(review.approveSubmission(actor(['moderator']), null, {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
        note: null,
      },
    })).rejects.toMatchObject({ code: 'REVIEW_DEPENDENCY_INVALID' });
    expect(persistDecision).not.toHaveBeenCalled();
  });
});

describe('Workshop review claims, integrity, and previews', () => {
  it('passes distinct UUIDv7 claim and audit identities to the fenced persistence port', async () => {
    const acquireClaim = jest.fn<
      WorkshopReviewPersistence<null>['acquireClaim']
    >(async (_transaction, record) => ({
      ok: true as const,
      value: {
        submissionId: record.submissionId,
        advisoryClaim: {
          claimId: record.claimId,
          claimedByProfileId: record.actor.profileId,
          claimGeneration: 1,
          claimedAt: '2026-07-19T00:00:00.000Z',
          expiresAt: '2026-07-19T00:10:00.000Z',
        },
        changed: true,
      },
    }));
    const review = service(persistenceMock({ acquireClaim }), {
      generatedIds: [ids.claim, ids.audit],
    });
    await review.acquireClaim(actor(['moderator']), null, {
      schemaVersion: 1,
      data: {
        submissionId: ids.submission,
        expectedSnapshotHash: report.snapshotHash,
      },
    });
    expect(acquireClaim).toHaveBeenCalledWith(null, expect.objectContaining({
      claimId: ids.claim,
      auditEventId: ids.audit,
    }));
  });

  it('fails closed when queue or detail persistence detects poisoned data', async () => {
    const review = service(persistenceMock({
      listQueue: async () => ({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' }),
      readSubmission: async () => ({ ok: false, code: 'REVIEW_DATA_INTEGRITY_FAILED' }),
    }));
    await expect(review.listQueue(actor(['admin']), null, queueQuery))
      .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    await expect(review.getSubmission(actor(['admin']), null, ids.submission))
      .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('verifies preview bytes again after reviewer authorization', async () => {
    const bytes = new TextEncoder().encode('safe-preview');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = buildReleaseImageBlobPathname({
      packageRecordId: validationTestIds.packageRecordId,
      version: content.package.version,
      sha256,
    });
    const url = `https://workshop-preview.public.blob.example.test/${pathname}`;
    const submission = submissionRead();
    const review = createWorkshopReviewService({
      persistence: persistenceMock({
        readSubmission: async () => ({ ok: true, value: submission }),
        readSubmissionAsset: async () => ({
          ok: true,
          value: {
            submissionId: ids.submission,
            assetId: validationTestIds.assetId,
            source: {
              kind: 'inherited_release',
              environment: 'preview',
              releaseId: ids.publication,
              assetId: validationTestIds.assetId,
              access: 'public',
              storeIdentity: 'workshop-preview-blob-public',
              pathname,
              url,
              downloadUrl: `${url}?download=1`,
              etag: 'verified-etag',
              blobId: `sha256:${sha256}`,
              sha256,
              mimeType: 'image/webp',
              byteLength: bytes.byteLength,
              width: 1,
              height: 1,
            },
          },
        }),
      }),
      baseline: { readBaseline: async () => null },
      catalog: { readCurrent: async () => frozenCatalog() },
      assetPreview: {
        read: async () => ({ bytes, contentType: 'image/webp', etag: 'verified-etag' }),
      },
      createRejectedRevisionDraft: async () => ({
        ok: false,
        code: 'REJECTED_REVISION_CONFLICT',
      }),
      approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory({
        environment: 'preview',
        trustDomain: 'preview',
        activeKeyId: 'workshop-preview-review-tests-v1',
        publicStoreIdentity: 'workshop-preview-blob-public',
        publicOrigin: 'https://workshop-preview.public.blob.example.test',
        buildProfile: PUBLICATION_BUILD_PROFILE_V1,
      }),
    });
    const descriptor = await review.prepareAssetPreview(
      actor(['moderator']),
      null,
      { submissionId: ids.submission, assetId: validationTestIds.assetId },
    );
    await expect(review.openAssetPreview(descriptor)).resolves.toMatchObject({
      metadata: { size: bytes.byteLength, etag: 'verified-etag' },
    });
  });
});
