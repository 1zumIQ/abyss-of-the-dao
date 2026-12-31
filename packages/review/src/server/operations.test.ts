import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { workshopAddedEntries, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import {
  PUBLICATION_BUILD_PROFILE_V1,
} from '@daoyuan/publication/domain/build-plan';
import {
  reviewDecisionReadModelSchemaV1,
  reviewSubmissionEntryRawTransportCodec,
  WorkshopReviewError,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionRequestCommandV1,
} from '@daoyuan/review/domain';
import {
  ResolverVersion,
  trustedCatalogSnapshotDataSchemaV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  projectValidationSnapshotToSubmissionContent,
} from '@daoyuan/domain/submission/content';
import {
  encodeSubmissionContent,
  encodeValidationExecutionReport,
} from '@daoyuan/validation/server/canonical';
import { freezeStaticWorkshopValidationCatalog } from '@daoyuan/validation/testing/static-catalog';
import {
  storedReviewSnapshot,
  createReviewTestCatalog as createValidTrustedCatalog,
  createReviewTestSnapshot as createValidValidationSnapshot,
  reviewTestIds as validationTestIds,
} from './__fixtures__/review';

import type {
  ReviewSubmissionRead,
  WorkshopReviewDecisionPersistence,
  WorkshopReviewReadPersistence,
} from './persistence';
import { materializeApprovalCatalog } from '@daoyuan/publication/server/approval-catalog';
import { createWorkshopApprovalPublicationPlanFactory } from './approval-publication';
import {
  createWorkshopReviewDecisionOperation,
  createWorkshopReviewDecisionSubmission,
  createWorkshopReviewFeedbackBodyOpener,
} from './decision-operation';
import { reviewFeedbackLocatorEntryIds } from './feedback-locator';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { readNativeSubmissionEntries } from './submission-entry-source';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  ReviewDecisionAnalysisRejectedError,
  type ReviewDecisionAnalysisParticipant,
  type ReviewDecisionAnalysisSubject,
} from './decision-participant';
import type { ReleaseDiffBaseline } from '@daoyuan/validation/server/release-baseline';
import { createWorkshopReviewReadOperations, type ReviewReplacementOriginalReader } from './read-operations';
import { projectReviewMutationToken } from './transport';
import {
  createSubmissionOriginals,
  createStoredSubmissionContent,
  createTestEntryContentStore,
  privateAssetSource,
  createValidScriptValidationDraft,
  createValidValidationSnapshot as createValidDomainValidationSnapshot,
  validationTestIds as domainValidationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { legacyEntryContentMarker } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import type { ReviewEntryContentResolverFactory } from './submission-entry-source';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

/** Every test resource, content-addressed as private entry-content objects are. */
const entryContentStore = createTestEntryContentStore();

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => (
  createStoredSubmissionContent(content, entryContentStore).content
);

/** A frozen content row as stored, with the identity recorded for its value. */
function storedContentRow(envelope: unknown, recordedValue: unknown = envelope) {
  const { sha256, payloadBytes } = canonicalJsonIdentity(recordedValue);
  return { envelope, sha256, payloadBytes, storedSha256: recordedValue === envelope ? sha256 : canonicalJsonIdentity(envelope).sha256 };
}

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
const scriptProjection = projectValidationSnapshotToSubmissionContent(
  createValidDomainValidationSnapshot({ draft: createValidScriptValidationDraft() }),
);
if (!scriptProjection.success) throw new TypeError('Expected a valid script submission fixture');
/** Submission content with one native script entry, `domainValidationTestIds.scriptEntryId`. */
const scriptData = scriptProjection.data;
const mutationToken = projectReviewMutationToken({
  submissionId: ids.submission,
  snapshotHash: report.snapshotHash,
});
/** A token for a snapshot the submission no longer has. */
const staleMutationToken = projectReviewMutationToken({
  submissionId: ids.submission,
  snapshotHash: 'b'.repeat(64),
});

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
  const packageContent = storedReviewContent(packageType === 'mod'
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
      });
  return {
    queueItem: {
      submissionId: ids.submission,
      packageRecordId: validationTestIds.packageRecordId,
      workItemId: validationTestIds.workItemId,
      snapshotId: validationTestIds.snapshotId,
      snapshotHash: report.snapshotHash,
      validationRunId: validationTestIds.validationRunId,
      rulesetVersion: report.rulesetVersion,
      reportHash: encodedReport.reportHash,
      contentHash: encodeSubmissionContent(storedReviewContent(packageContent)).contentHash,
      packageId,
      version: content.package.version,
      packageType,
      displayName: content.package.displayName,
      ownerProfileId: packageType === 'dlc'
        ? null
        : (options.ownerProfileId ?? ids.publisher),
      submittedAt: '2026-07-19T00:00:00.000Z',
    },
    owner: packageType === 'dlc'
      ? null
      : { publisherId: `pub_v1_${'a'.repeat(32)}`, displayName: 'Snow Studio', username: 'snowstudio' },
    baseReleaseId: options.baseReleaseId ?? null,
    workflowStatus: options.decision ? options.decision.outcome : 'awaiting_review',
    contentEnvelope: { schemaVersion: 4, data: packageContent },
    content: packageContent,
    storedContent: storedContentRow({ schemaVersion: 4, data: packageContent }),
    validationSnapshot: storedReviewSnapshot(snapshot),
    validationReportEnvelope: {
      schemaVersion: 1,
      data: report,
    },
    decision: options.decision ?? null,
  };
}

/** The frozen lineage and reviewer every stored decision of `submission` carries. */
function decisionOf({ queueItem }: ReviewSubmissionRead) {
  return {
    decisionId: ids.decision,
    submissionId: queueItem.submissionId,
    packageRecordId: queueItem.packageRecordId,
    workItemId: queueItem.workItemId,
    snapshotId: queueItem.snapshotId,
    snapshotHash: queueItem.snapshotHash,
    validationRunId: queueItem.validationRunId,
    rulesetVersion: queueItem.rulesetVersion,
    reportHash: queueItem.reportHash,
    contentHash: queueItem.contentHash,
    packageId: queueItem.packageId,
    version: queueItem.version,
    reviewerProfileId: ids.reviewer,
    reviewerEffectiveRole: 'moderator',
    detailsHash: 'c'.repeat(64),
    decidedAt: '2026-07-19T00:01:00.000Z',
  };
}

function approvedDecision(
  submission = submissionRead(),
  note: string | null = null,
): ReviewDecisionReadModelV1 {
  return reviewDecisionReadModelSchemaV1.parse({
    ...decisionOf(submission),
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
    ...decisionOf(submission),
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

type TestReviewPersistence = WorkshopReviewReadPersistence<null>
  & WorkshopReviewDecisionPersistence<null>;

function persistenceMock(
  overrides: Partial<TestReviewPersistence> = {},
): TestReviewPersistence {
  const unused = async () => {
    throw new Error('Unexpected review persistence operation');
  };
  return {
    listQueue: unused,
    listDecisions: unused,
    readSubmission: unused,
    readSubmissionAccess: unused,
    readSubmissionContent: unused,
    readSubmissionValidationReport: unused,
    readSubmissionDecision: unused,
    lockDecisionTarget: unused,
    persistDecision: unused,
    ...overrides,
  };
}

type SourceReads = Pick<
  TestReviewPersistence,
  | 'readSubmissionAccess'
  | 'readSubmissionContent'
  | 'readSubmissionValidationReport'
  | 'readSubmissionDecision'
>;

/** The access read and each source read of one submission, served from its full read. */
function sourceReads(submission: ReviewSubmissionRead): SourceReads {
  return {
    readSubmissionAccess: async () => ({ ok: true, value: submission }),
    readSubmissionContent: async () => ({ ok: true, value: submission }),
    readSubmissionValidationReport: async () => ({ ok: true, value: submission.validationReportEnvelope }),
    readSubmissionDecision: async () => ({ ok: true, value: submission.decision }),
  };
}

/** Only the access read and the content read: a raw entry or content section uses no other. */
function contentReads(submission: ReviewSubmissionRead): Partial<TestReviewPersistence> {
  const { readSubmissionAccess, readSubmissionContent } = sourceReads(submission);
  return { readSubmissionAccess, readSubmissionContent };
}

/** The reads that open the bodies rejection feedback points into. */
function feedbackBodyReads(submission: ReviewSubmissionRead): Partial<TestReviewPersistence> {
  const { readSubmissionDecision } = sourceReads(submission);
  return { ...contentReads(submission), readSubmissionDecision };
}

function lockedTarget(
  submission: ReviewSubmissionRead,
  reviewer: WorkshopActor,
  reviewerEffectiveRole: 'moderator' | 'admin',
) {
  return {
    ...submission,
    reviewerProfileId: reviewer.profileId,
    reviewerEffectiveRole,
    modOwnerProfileStatus: 'active' as const,
  };
}

/**
 * The reads and lock a decision on `submission` uses: a moderator locks it, its
 * MOD owner `ownerStatus`, and `persistDecision` stores a fresh decision.
 */
function decisionPersistence(
  submission: ReviewSubmissionRead,
  options: Readonly<{
    reviewer?: WorkshopActor;
    role?: 'moderator' | 'admin';
    ownerStatus?: 'active' | 'banned';
    persistDecision?: TestReviewPersistence['persistDecision'];
  }> = {},
): TestReviewPersistence {
  const target = lockedTarget(submission, options.reviewer ?? actor(['moderator']), options.role ?? 'moderator');
  return persistenceMock({
    readSubmissionAccess: async () => ({ ok: true, value: submission }),
    lockDecisionTarget: async () => ({
      ok: true,
      value: { ...target, modOwnerProfileStatus: options.ownerStatus ?? 'active' },
    }),
    ...(options.persistDecision ? { persistDecision: options.persistDecision } : {}),
  });
}

function decisionCommand(
  action: 'approve' | 'reject',
  viewToken: string | null = null,
): ReviewDecisionRequestCommandV1 {
  const identity = {
    submissionId: ids.submission,
    mutationToken,
    ...(viewToken === null ? {} : { analysisViewToken: viewToken }),
  };
  return action === 'approve'
    ? { ...identity, action, note: null }
    : { ...identity, action, reason: 'Please clarify the entry.', feedback: [] };
}

function frozenCatalog(value = createValidTrustedCatalog()) {
  return freezeStaticWorkshopValidationCatalog(value);
}

function service(
  persistence: TestReviewPersistence,
  options: Readonly<{
    catalog?: ReturnType<typeof frozenCatalog>;
    currentRulesetVersion?: string;
    analysis?: ReviewDecisionAnalysisParticipant<null>;
    entryContent?: ReviewEntryContentResolverFactory;
    replacementOriginals?: ReviewReplacementOriginalReader;
    baseline?: ReleaseDiffBaseline;
  }> = {},
) {
  const generated = [
    ids.decision,
    ids.audit,
    ids.publication,
    ids.plannedRelease,
    ids.attempt,
  ];
  const baseline = { readBaseline: async () => options.baseline ?? null };
  const catalog = { readCurrent: async () => options.catalog ?? frozenCatalog() };
  const read = createWorkshopReviewReadOperations({
    persistence,
    baseline,
    catalog,
    currentRulesetVersion: options.currentRulesetVersion ?? report.rulesetVersion,
    entryContent: options.entryContent ?? (() => entryContentStore.resolver),
    ...(options.replacementOriginals ? { replacementOriginals: options.replacementOriginals } : {}),
  });
  const decide = createWorkshopReviewDecisionOperation({
    readPersistence: persistence,
    decisionPersistence: persistence,
    catalog,
    approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory({
      environment: 'preview',
      trustDomain: 'preview',
      activeKeyId: 'workshop-preview-review-tests-v1',
      publicStoreIdentity: 'workshop-preview-blob-public',
      publicOrigin: 'https://workshop-preview.public.blob.example.test',
      buildProfile: PUBLICATION_BUILD_PROFILE_V1,
    }),
    ...(options.analysis ? { analysis: options.analysis } : {}),
    generateId: () => generated.shift() ?? ids.audit,
    now: () => '2026-07-19T00:00:30.000Z',
  });
  return { ...read, decide };
}

const queueQuery = {
  schemaVersion: 1 as const,
  data: { packageType: 'all' as const, lane: 'all' as const, cursor: null, limit: 30 },
};
const emptyQueuePage = {
  ok: true as const,
  value: { lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 }, items: [], unavailable: [], nextCursor: null },
};

describe('Workshop review operations authorization', () => {
  it('bundles bounded initial sections from one verified submission only when requested', async () => {
    const base = submissionRead();
    const bundledContent = {
      ...base.content, readme: '# Submission', styles: { 'assets/theme.css': '' },
      ordering: { ...base.content.ordering, styleOrder: ['assets/theme.css'] },
    };
    const submission = { ...base, content: bundledContent, contentEnvelope: { schemaVersion: 4 as const, data: bundledContent } };
    let submissionReads = 0;
    const review = service(persistenceMock({
      ...sourceReads(submission),
      readSubmission: async () => {
        submissionReads += 1;
        return { ok: true, value: submission };
      },
    }));
    const moderator = actor(['moderator']);
    const initial = await review.getSubmission(moderator, null, ids.submission, {
      includeInitialSections: true,
    });
    expect(submissionReads).toBe(1);
    expect(initial.initialSections?.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['entries', 'readme', 'styles']),
    );
    for (const section of initial.initialSections ?? []) {
      const query = section.kind === 'readme'
        ? { kind: 'readme' as const }
        : { kind: section.kind, offset: 0 };
      expect(section).toEqual(await review.getSubmissionSection(
        moderator, null, ids.submission, query as Parameters<typeof review.getSubmissionSection>[3],
      ));
    }
    // Sections never use the full read.
    expect(submissionReads).toBe(1);
    expect((await review.getSubmission(moderator, null, ids.submission)).initialSections)
      .toBeUndefined();
  });

  const servedBy = {
    content: (reads: SourceReads) => ({ readSubmissionContent: reads.readSubmissionContent }),
    validation: (reads: SourceReads) => ({
      readSubmissionValidationReport: reads.readSubmissionValidationReport,
    }),
    decision: (reads: SourceReads) => ({ readSubmissionDecision: reads.readSubmissionDecision }),
  } as const;

  it.each([
    ['package', 'content', (read: ReviewSubmissionRead) => ({ package: { id: read.content.package.id } })],
    ['relations', 'content', (read: ReviewSubmissionRead) => ({
      total: Object.keys(read.content.dependencies).length + Object.keys(read.content.conflicts).length,
    })],
    ['entries', 'content', (read: ReviewSubmissionRead) => ({ contentVersion: read.content.contentVersion })],
    ['assets', 'content', (read: ReviewSubmissionRead) => ({ total: Object.keys(read.content.assets).length })],
    ['styles', 'content', (read: ReviewSubmissionRead) => ({ total: read.content.ordering.styleOrder.length })],
    ['opening-presets', 'content', (read: ReviewSubmissionRead) => ({
      total: read.content.ordering.openingPresetOrder.length,
    })],
    ['validation', 'validation', (read: ReviewSubmissionRead) => ({
      total: read.validationReportEnvelope.data.findings.length,
    })],
    ['feedback', 'decision', () => ({ items: [{ feedbackId: ids.feedback }] })],
  ] as const)('serves the %s section from its own source', async (kind, source, served) => {
    const submission = submissionRead({ decision: rejectedDecision() });
    const reads = sourceReads(submission);
    const review = service(persistenceMock({
      readSubmissionAccess: reads.readSubmissionAccess,
      ...servedBy[source](reads),
    }));

    const section = await review.getSubmissionSection(
      actor(['moderator']),
      null,
      ids.submission,
      kind === 'package' ? { kind } : { kind, offset: 0 },
    );

    expect(section).toMatchObject({ kind, ...served(submission) });
  });

  /** A submission with three validation findings and three rejection feedback items. */
  function pagedSubmissionReads(): SourceReads {
    const rejection = rejectedDecision();
    if (rejection.outcome !== 'rejected') throw new TypeError('Expected a rejected decision fixture');
    const [feedback] = rejection.feedback;
    const submission = submissionRead({
      decision: {
        ...rejection,
        feedback: [
          ids.feedback,
          '019b1022-8a8e-7a86-96e8-3d458ac3700e',
          '019b1022-8a8e-7a86-96e8-3d458ac3700f',
        ].map((feedbackId) => ({ ...feedback!, feedbackId })),
      },
    });
    const findings = ['first', 'second', 'third'].map((name) => ({
      source: 'validation' as const,
      ruleId: 'entry-schema-v1',
      ruleVersion: '1',
      code: `${name}_finding`,
      severity: 'warning' as const,
      message: 'Entry is incomplete',
      locator: { area: 'package' as const, target: { kind: 'package' as const }, pointer: '/summary' },
      relatedLocators: [],
    }));
    const { data } = submission.validationReportEnvelope;
    return {
      ...sourceReads(submission),
      readSubmissionValidationReport: async () => ({
        ok: true,
        value: {
          ...submission.validationReportEnvelope,
          data: { ...data, findings, summary: { ...data.summary, warningCount: findings.length } },
        },
      }),
    };
  }

  it.each([
    {
      query: { kind: 'validation', offset: 1 },
      items: [{ code: 'second_finding' }, { code: 'third_finding' }],
    },
    {
      query: { kind: 'feedback', offset: 2 },
      items: [{ feedbackId: '019b1022-8a8e-7a86-96e8-3d458ac3700f' }],
    },
  ] as const)('serves the $query.kind section from offset $query.offset', async ({ query, items }) => {
    const review = service(persistenceMock(pagedSubmissionReads()));

    await expect(review.getSubmissionSection(actor(['moderator']), null, ids.submission, query))
      .resolves.toMatchObject({ kind: query.kind, items, total: 3, nextOffset: null });
  });

  it.each([
    { kind: 'package' },
    { kind: 'validation', offset: 0 },
    { kind: 'feedback', offset: 0 },
  ] as const)('hides the $kind section of a package type the actor cannot review before reading its source', async (query) => {
    const review = service(persistenceMock({
      readSubmissionAccess: async () => ({ ok: true, value: submissionRead({ packageType: 'dlc' }) }),
    }));

    await expect(review.getSubmissionSection(actor(['moderator']), null, ids.submission, query))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
  });

  it.each<Readonly<{
    read: string;
    run: (review: ReturnType<typeof service>, moderator: WorkshopActor) => Promise<unknown>;
  }>>([
    {
      read: 'README',
      run: (review, moderator) => review.getSubmissionReadme(moderator, null, ids.submission),
    },
    {
      read: 'raw entry',
      run: (review, moderator) => review.openSubmissionEntry(
        moderator, null, ids.submission, Object.keys(submissionRead().content.entries)[0]!,
      ),
    },
    {
      read: 'style',
      run: (review, moderator) => review.getSubmissionStyle(moderator, null, ids.submission, 'assets/theme.css'),
    },
  ])('hides the $read of a package type the actor cannot review before reading it', async ({ run }) => {
    const review = service(persistenceMock({
      readSubmissionAccess: async () => ({ ok: true, value: submissionRead({ packageType: 'dlc' }) }),
    }));

    await expect(run(review, actor(['moderator'])))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
  });

  it('serves a style from its content read, not the full submission read', async () => {
    const base = submissionRead();
    const styled = {
      ...base.content,
      styles: { 'assets/theme.css': ':root { --snow: #fff; }' },
      ordering: { ...base.content.ordering, styleOrder: ['assets/theme.css'] },
    };
    const review = service(persistenceMock(contentReads({
      ...base,
      content: styled,
      contentEnvelope: { schemaVersion: 4 as const, data: styled },
    })));

    await expect(review.getSubmissionStyle(actor(['moderator']), null, ids.submission, 'assets/theme.css'))
      .resolves.toBe(':root { --snow: #fff; }');
  });

  it('enforces publisher, moderator, admin, and banned queue permissions', async () => {
    const seen: Array<readonly ('dlc' | 'mod')[]> = [];
    const review = service(persistenceMock({
      listQueue: async (_transaction, query) => {
        seen.push(query.allowedPackageTypes);
        return emptyQueuePage;
      },
    }));

    await expect(review.listQueue(actor([]), null, queueQuery))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
    await expect(review.listQueue(actor(['moderator']), null, queueQuery))
      .resolves.toMatchObject({ allowedPackageTypes: ['mod'] });
    await expect(review.listQueue(actor(['admin']), null, queueQuery))
      .resolves.toMatchObject({ allowedPackageTypes: ['mod', 'dlc'] });
    await expect(review.listQueue(actor(['admin'], { status: 'banned' }), null, queueQuery))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
    expect(seen).toEqual([['mod'], ['mod', 'dlc']]);
  });

  it('flags queue checks against the current rule set and catalog', async () => {
    const seen: Array<Readonly<{ currentRulesetVersion: string; currentCatalogHash: string }>> = [];
    const catalog = frozenCatalog();
    const review = service(persistenceMock({
      listQueue: async (_transaction, query) => {
        seen.push(query);
        return emptyQueuePage;
      },
    }), { catalog });

    await review.listQueue(actor(['moderator']), null, {
      ...queueQuery,
      data: { ...queueQuery.data, lane: 'stale' },
    });
    expect(seen).toEqual([expect.objectContaining({
      lane: 'stale',
      currentRulesetVersion: report.rulesetVersion,
      currentCatalogHash: catalog.catalogHash,
    })]);
  });

  it('lists decisions only of the package types the actor reviews', async () => {
    const seen: Array<readonly ('dlc' | 'mod')[]> = [];
    const review = service(persistenceMock({
      listDecisions: async (_transaction, query) => {
        seen.push(query.allowedPackageTypes);
        return { ok: true, value: { items: [], unavailable: [], nextCursor: null } };
      },
    }));
    const decisionsQuery = {
      schemaVersion: 1 as const,
      data: { packageType: 'all' as const, cursor: null, limit: 30 },
    };

    await expect(review.listDecisions(actor([]), null, decisionsQuery))
      .rejects.toMatchObject({ code: 'REVIEW_FORBIDDEN' });
    await expect(review.listDecisions(actor(['moderator']), null, decisionsQuery))
      .resolves.toEqual({ allowedPackageTypes: ['mod'], items: [], unavailable: [], nextCursor: null });
    await review.listDecisions(actor(['admin']), null, decisionsQuery);
    expect(seen).toEqual([['mod'], ['mod', 'dlc']]);
  });

  it('allows a current moderator to self-review an owned MOD', async () => {
    const moderator = actor(['moderator']);
    const owned = submissionRead({ ownerProfileId: moderator.profileId });
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>(async () => ({
      ok: true,
      value: approvedDecision(owned, 'Looks good.'),
    }));
    const review = service(decisionPersistence(owned, { reviewer: moderator, persistDecision }));
    await expect(review.decide(moderator, null, {
      submissionId: ids.submission,
      mutationToken,
      action: 'approve',
      note: 'Looks good.',
    })).resolves.toMatchObject({ changed: true });
    expect(persistDecision).toHaveBeenCalledTimes(1);
  });

  it('conceals a DLC submission from a MOD-only reviewer across resource reads', async () => {
    const moderator = actor(['moderator']);
    const dlc = submissionRead({ packageType: 'dlc' });
    const review = service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: dlc }),
      ...sourceReads(dlc),
    }));

    await expect(review.getSubmission(moderator, null, ids.submission))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
    await expect(review.getDiff(moderator, null, ids.submission))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
  });

  it('lets an active MOD owner read the frozen rejection reason without review access or content', async () => {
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
    // Only the access and decision reads: any other read would fail the mock.
    const { readSubmissionAccess, readSubmissionDecision } = sourceReads(rejected);
    const review = service(persistenceMock({ readSubmissionAccess, readSubmissionDecision }));

    await expect(review.getRejection(owner, null, ids.submission)).resolves.toEqual({
      decisionId: decision.decisionId,
      submissionId: decision.submissionId,
      packageRecordId: decision.packageRecordId,
      workItemId: decision.workItemId,
      snapshotId: decision.snapshotId,
      snapshotHash: decision.snapshotHash,
      validationRunId: decision.validationRunId,
      rulesetVersion: decision.rulesetVersion,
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

describe('Workshop review decision operation', () => {
  it('rejects a stale review token before locking or writing a decision', async () => {
    const lockDecisionTarget = vi.fn<TestReviewPersistence['lockDecisionTarget']>();
    const review = service(persistenceMock({
      readSubmissionAccess: async () => ({ ok: true, value: submissionRead() }),
      lockDecisionTarget,
    }));

    await expect(review.decide(actor(['moderator']), null, {
      ...decisionCommand('approve'),
      mutationToken: staleMutationToken,
    })).rejects.toMatchObject({ code: 'SUBMISSION_SNAPSHOT_CONFLICT' });
    expect(lockDecisionTarget).not.toHaveBeenCalled();
  });

  it('blocks a fresh approval when the locked MOD owner is banned', async () => {
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>();
    const review = service(decisionPersistence(submissionRead(), { ownerStatus: 'banned', persistDecision }));

    await expect(review.decide(actor(['moderator']), null, decisionCommand('approve')))
      .rejects.toMatchObject({ code: 'REVIEW_OWNER_INELIGIBLE' });
    expect(persistDecision).not.toHaveBeenCalled();
  });

  it('replays an approval after its MOD owner is banned', async () => {
    const approved = approvedDecision();
    const review = service(decisionPersistence(submissionRead({ decision: approved }), { ownerStatus: 'banned' }));

    await expect(review.decide(actor(['moderator']), null, decisionCommand('approve')))
      .resolves.toMatchObject({ changed: false, decision: approved });
  });

  it('rejects a fresh submission whose MOD owner is banned', async () => {
    const fresh = submissionRead();
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>(
      async () => ({ ok: true, value: rejectedDecision(fresh) }),
    );
    const review = service(decisionPersistence(fresh, { ownerStatus: 'banned', persistDecision }));

    await expect(review.decide(actor(['moderator']), null, decisionCommand('reject')))
      .resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
    expect(persistDecision).toHaveBeenCalledTimes(1);
  });

  it('shows frozen resolution evidence and reports current fact drift without invalidating it', async () => {
    const currentCatalogData = trustedCatalogSnapshotDataSchemaV2.parse({
      ...createValidTrustedCatalog(),
      cardManifests: createValidTrustedCatalog().cardManifests.map((manifest) => ({
        ...manifest,
        coreVersion: '6.0.0',
        cardManifestHash: `sha256:${'d'.repeat(64)}`,
      })),
    });
    const currentCatalog = frozenCatalog(currentCatalogData);
    expect(currentCatalog.catalogHash).not.toBe(report.catalogHash);
    const review = service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: submissionRead() }),
    }), {
      catalog: currentCatalog,
      currentRulesetVersion: 'review-tests-v2',
    });

    const detail = await review.getSubmission(
      actor(['moderator']),
      null,
      ids.submission,
    );

    expect(detail.resolution).toEqual({
      resolverVersion: ResolverVersion,
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
      attemptCount: 1,
      failedAttemptCount: 0,
      ineligibleReleases: [],
      ineligibleReleaseCount: 0,
    });
    expect(detail.validation.evidence).toEqual({
      isStale: true,
      staleReasons: ['ruleset_changed', 'catalog_changed'],
    });
  });

  it('accepts harmless catalog drift and freezes exact current catalog B', async () => {
    const target = submissionRead({ baseReleaseId: ids.baseRelease });
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>(async () => ({
      ok: true,
      value: approvedDecision(target),
    }));
    const validationCatalog = createValidTrustedCatalog();
    const currentCatalog = trustedCatalogSnapshotDataSchemaV2.parse({
      ...validationCatalog,
      cardManifests: validationCatalog.cardManifests.map((manifest) => ({
        ...manifest,
        cardManifestHash: `sha256:${'d'.repeat(64)}`,
      })),
    });
    const catalog = frozenCatalog(currentCatalog);
    expect(catalog.catalogHash).not.toBe(snapshot.catalogHash);
    const review = service(decisionPersistence(target, { persistDecision }), { catalog });

    await review.decide(actor(['moderator']), null, decisionCommand('approve'));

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
          approvalCatalogReference: expect.objectContaining({ catalogSchemaVersion: 2 }),
          approvalCatalogHash: expect.any(String),
          frozenAt: '2026-07-19T00:00:30.000Z',
        },
      }),
    }));
    const publication = persistDecision.mock.calls[0]![1].publication!;
    const frozen = materializeApprovalCatalog(
      publication.buildPlan.approvalCatalogReference!,
      publication.buildPlan.approvalCatalogHash,
      publication.approvalCardManifests,
    );
    // The candidate reaches none of catalog B's packages, so its approval freezes only B's cards.
    expect(frozen).toEqual({ cardManifests: currentCatalog.cardManifests, packages: [] });
  });

  it('replays an exact rejection and conflicts on changed or opposite commands', async () => {
    const existing = rejectedDecision();
    const target = submissionRead({ decision: existing });
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>();
    const review = service(decisionPersistence(target, { persistDecision }));
    const command = {
      submissionId: ids.submission,
      mutationToken,
      action: 'reject' as const,
      reason: 'Please clarify the entry.',
      feedback: [{
        message: 'Clarify this field.',
        locator: { area: 'package' as const, target: { kind: 'package' as const }, pointer: '/summary' },
        relatedLocators: [],
      }],
    };
    await expect(review.decide(actor(['moderator']), null, command))
      .resolves.toMatchObject({ decision: existing, changed: false });
    await expect(review.decide(actor(['moderator']), null, {
      ...command,
      reason: 'A different reason.',
    })).rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' });
    await expect(review.decide(actor(['moderator']), null, decisionCommand('approve')))
      .rejects.toMatchObject({ code: 'SUBMISSION_ALREADY_DECIDED' });
    expect(persistDecision).not.toHaveBeenCalled();
  });

  it.each([
    ['primary', {
      area: 'entries' as const,
      target: {
        kind: 'entry' as const,
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aa1',
      },
    }, []],
    ['related', {
      area: 'package' as const,
      target: { kind: 'package' as const },
      pointer: '/summary',
    }, [{
      area: 'relations' as const,
      target: {
        kind: 'relation' as const,
        relation: 'dependency' as const,
        targetId: 'dlc:daoyuan.missing',
      },
    }]],
  ])('rejects an unresolved %s feedback locator before persistence', async (
    _name,
    locator,
    relatedLocators,
  ) => {
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>();
    const review = service(decisionPersistence(submissionRead(), { persistDecision }));

    await expect(review.decide(actor(['moderator']), null, {
      submissionId: ids.submission,
      mutationToken,
      action: 'reject',
      reason: 'Please revise this submission.',
      feedback: [{
        message: 'This location should resolve against the frozen submission.',
        locator,
        relatedLocators,
      }],
    })).rejects.toMatchObject({ code: 'REVIEW_FEEDBACK_LOCATOR_INVALID' });
    expect(persistDecision).not.toHaveBeenCalled();
  });

  it('blocks approval when the exact version has entered the current catalog', async () => {
    const current = trustedCatalogSnapshotDataSchemaV2.parse({
      ...createValidTrustedCatalog(),
      packages: [{
        availability: 'available',
        id: content.package.id,
        type: 'mod',
        releases: [{
          availability: 'available',
          version: content.package.version,
          artifactSha256: 'd'.repeat(64),
          blobIds: [],
          dependencies: content.dependencies,
          conflicts: content.conflicts,
          contentVersion: 1,
          entries: workshopAddedEntries(content.entries).map(([entryId, entry]) => ({
            entryId,
            kind: entry.type,
            defaultEnabled: workshopEntryDefaultEnabled(entry),
          })),
        }],
      }],
    });
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>();
    const review = service(decisionPersistence(submissionRead(), { persistDecision }), {
      catalog: frozenCatalog(current),
    });

    await expect(review.decide(actor(['moderator']), null, decisionCommand('approve')))
      .rejects.toMatchObject({ code: 'REVIEW_DEPENDENCY_INVALID' });
    expect(persistDecision).not.toHaveBeenCalled();
  });
});

describe('Workshop review reads', () => {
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

  describe('raw entry read', () => {
    const scriptEntryId = domainValidationTestIds.scriptEntryId;
    const nativeScript = scriptData.entries[scriptEntryId] as Readonly<{
      type: 'script';
      content: Readonly<{ name: string; content: string }>;
    }>;

    function scriptSubmission(storedContent?: ReviewSubmissionRead['storedContent']): ReviewSubmissionRead {
      const scriptContent = storedReviewContent(scriptData as never);
      const envelope = { schemaVersion: 4 as const, data: scriptContent };
      return {
        ...submissionRead(),
        content: scriptContent,
        contentEnvelope: envelope,
        storedContent: storedContent ?? storedContentRow(envelope),
      };
    }

    function reviewOf(submission: ReviewSubmissionRead, entryContent?: ReviewEntryContentResolverFactory) {
      const review = service(
        persistenceMock(contentReads(submission)),
        entryContent ? { entryContent } : {},
      );
      return {
        ...review,
        getSubmissionEntry: async (...args: Parameters<typeof review.openSubmissionEntry>) => (
          (await review.openSubmissionEntry(...args))()
        ),
      };
    }

    it('fetches a raw entry only after its read transaction has ended', async () => {
      const read = vi.fn(entryContentStore.resolver.read);
      const opened = await service(
        persistenceMock(contentReads(scriptSubmission())),
        { entryContent: () => ({ read }) },
      ).openSubmissionEntry(actor(['moderator']), null, ids.submission, scriptEntryId);
      expect(read).not.toHaveBeenCalled();
      await expect(opened()).resolves.toMatchObject({ entryId: scriptEntryId, type: 'script' });
      expect(read).toHaveBeenCalledOnce();
    });

    it('returns a Regex body in the submitted form publication compiles from', async () => {
      const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab2';
      const nativeRegex = {
        id: '3fa85f64-5717-4562-b3fc-2c963f66afa6', scriptName: 'Snow', disabled: false, runOnEdit: false,
        findRegex: 'snow', trimStrings: [], replaceString: '', placement: [2], substituteRegex: '1',
        minDepth: '2', maxDepth: null, markdownOnly: false, promptOnly: false,
      };
      const content = storedReviewContent({
        ...submissionRead().content,
        entries: { ...submissionRead().content.entries, [entryId]: { type: 'regex', operation: 'add', content: nativeRegex } },
      } as never);
      const envelope = { schemaVersion: 4 as const, data: content };
      const raw = await reviewOf({
        ...submissionRead(),
        content,
        contentEnvelope: envelope,
        storedContent: storedContentRow(envelope),
      }).getSubmissionEntry(actor(['moderator']), null, ids.submission, entryId);
      expect(raw).toMatchObject({ operation: 'add', content: { substituteRegex: 1, minDepth: 2 } });
    });

    it('returns the native script body through a lazily loaded package resolver', async () => {
      const submission = scriptSubmission();
      expect(submission.content.entries[scriptEntryId]).toHaveProperty('source');
      const packages: string[] = [];
      const raw = await reviewOf(submission, async (packageRecordId) => {
        packages.push(packageRecordId);
        return entryContentStore.resolver;
      }).getSubmissionEntry(actor(['moderator']), null, ids.submission, scriptEntryId);
      expect(raw).toEqual({
        contentVersion: submission.content.contentVersion,
        entryId: scriptEntryId,
        type: 'script',
        operation: 'add',
        content: nativeScript.content,
      });
      expect(packages).toEqual([submission.queueItem.packageRecordId]);
    });

    it('fails closed when a resource does not verify', async () => {
      const review = reviewOf(scriptSubmission(), () => ({
        read: async () => {
          throw new Error('Entry content bytes do not match their blob ID');
        },
      }));
      await expect(review.getSubmissionEntry(actor(['moderator']), null, ids.submission, scriptEntryId))
        .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    });

    it('verifies a legacy-marked record against its recorded identity before materializing', async () => {
      const reference = scriptSubmission().content.entries[scriptEntryId] as unknown as Readonly<{
        name: string;
        enabled: boolean;
        source: Readonly<{ privateObjectId: string; blobId: string; byteLength: number }>;
      }>;
      // A legacy record predates entry operations: its native body states none.
      const legacyScript = { type: 'script', content: nativeScript.content };
      const original = { schemaVersion: 3, data: { entries: { [scriptEntryId]: legacyScript } } };
      const marked = {
        schemaVersion: 3,
        data: {
          entries: {
            [scriptEntryId]: {
              type: 'script',
              content: legacyEntryContentMarker(reference.source, {
                name: reference.name, enabled: reference.enabled, localId: null,
              }),
            },
          },
        },
      };
      const moderator = actor(['moderator']);
      await expect(reviewOf(scriptSubmission(storedContentRow(marked, original)))
        .getSubmissionEntry(moderator, null, ids.submission, scriptEntryId))
        .resolves.toMatchObject({ content: nativeScript.content });
      const tampered = { ...legacyScript, content: { ...nativeScript.content, content: 'tampered();' } };
      await expect(reviewOf(scriptSubmission(storedContentRow(marked, {
        ...original, data: { entries: { [scriptEntryId]: tampered } },
      }))).getSubmissionEntry(moderator, null, ids.submission, scriptEntryId))
        .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
    });

    function rejectScript(
      submission: ReviewSubmissionRead,
      locator: Record<string, unknown>,
      entryContent?: ReviewEntryContentResolverFactory,
    ) {
      const persisted = new Error('Locators resolved; persistence reached');
      const review = service(decisionPersistence(submission, {
        persistDecision: async () => { throw persisted; },
      }));
      return {
        persisted,
        decision: (async () => review.decide(actor(['moderator']), null, scriptRejection(locator), Object.freeze({
          snapshotHash: submission.queueItem.snapshotHash,
          entries: await runPromise(readNativeSubmissionEntries(
            submission,
            reviewFeedbackLocatorEntryIds([locator as never]),
            entryContent ?? (() => entryContentStore.resolver),
          )),
        })))(),
      };
    }

    const scriptLocator = (pointer: string, textRange?: unknown) => ({
      area: 'entries',
      target: { kind: 'entry', entryId: scriptEntryId },
      pointer,
      ...(textRange ? { textRange } : {}),
    });

    /** A rejection with one feedback item at `locator`. */
    function scriptRejection(locator: Record<string, unknown>) {
      return {
        submissionId: ids.submission,
        mutationToken,
        action: 'reject' as const,
        reason: 'Please revise this script.',
        feedback: [{ message: 'Revise this line.', locator: locator as never, relatedLocators: [] }],
      };
    }

    it('resolves feedback pointers and text ranges inside a reference-backed script body', async () => {
      const { persisted, decision } = rejectScript(scriptSubmission(), scriptLocator('/content/content', {
        start: { line: 1, column: 1 },
        end: { line: 1, column: 2 },
      }));
      await expect(decision).rejects.toBe(persisted);
    });

    it('refuses feedback bodies read from another snapshot', async () => {
      const review = service(decisionPersistence(scriptSubmission()));
      await expect(review.decide(actor(['moderator']), null, scriptRejection(scriptLocator('/content/content')), {
        snapshotHash: 'f'.repeat(64),
        entries: {},
      }))
        .rejects.toMatchObject({ code: 'SUBMISSION_SNAPSHOT_CONFLICT' });
    });

    it('reads feedback bodies between its read and decision transactions', async () => {
      const events: string[] = [];
      const submission = scriptSubmission();
      const moderator = actor(['moderator']);
      const open = createWorkshopReviewFeedbackBodyOpener<null>({
        persistence: persistenceMock(feedbackBodyReads(submission)),
        entryContent: () => ({
          read: async (source) => {
            events.push('blob read');
            return entryContentStore.resolver.read(source);
          },
        }),
      });
      const decide = vi.fn(async (_actor: unknown, _transaction: unknown, _command: unknown, bodies: unknown) => {
        events.push('decision');
        return { decision: { outcome: 'rejected' }, bodies } as never;
      });
      const command = scriptRejection(scriptLocator('/content/content'));
      await createWorkshopReviewDecisionSubmission(
        { openFeedbackBodies: open as never, decide: decide as never },
        vi.fn(),
      )({
        withReadOnlyActor: async (_request: Request, callback: (actor: unknown, transaction: unknown) => Promise<unknown>) => {
          const result = await callback(moderator, null);
          events.push('read committed');
          return { actor: moderator, result };
        },
        withCallerLockedMutationActor: async (_request: Request, mutation: (actor: unknown, transaction: unknown) => Promise<never>) => (
          { result: ((await mutation(moderator, null)) as unknown as { value: unknown }).value }
        ),
      } as never, new Request('https://daoyuan.example/decisions', { method: 'POST' }), command, {});
      expect(events).toEqual(['read committed', 'blob read', 'decision']);
      expect(decide.mock.calls[0]![3]).toMatchObject({
        snapshotHash: submission.queueItem.snapshotHash,
        entries: { [scriptEntryId]: { type: 'script' } },
      });
    });

    it('opens a decided submission without reading its content', async () => {
      const submission = scriptSubmission();
      const { readSubmissionAccess, readSubmissionDecision } = sourceReads({
        ...submission, decision: rejectedDecision(submission),
      });
      const read = await createWorkshopReviewFeedbackBodyOpener<null>({
        persistence: persistenceMock({ readSubmissionAccess, readSubmissionDecision }),
        entryContent: () => entryContentStore.resolver,
      })(actor(['moderator']), null, ids.submission, [scriptEntryId]);
      await expect(read()).resolves.toBeNull();
    });

    describe('through the submission wrapper', () => {
      const scriptLineRejection = scriptRejection(scriptLocator('/content/content', {
        start: { line: 1, column: 1 },
        end: { line: 1, column: 2 },
      }));
      const sourceUnavailable: ReviewEntryContentResolverFactory = () => {
        throw new Error('Private entry content is unavailable');
      };

      /** The committed rejection of `scriptLineRejection`, as the decision lock reads it back. */
      function storedScriptRejection(submission: ReviewSubmissionRead): ReviewDecisionReadModelV1 {
        return reviewDecisionReadModelSchemaV1.parse({
          ...rejectedDecision(submission),
          reason: scriptLineRejection.reason,
          feedback: scriptLineRejection.feedback.map((item) => ({
            ...item,
            source: 'review',
            feedbackId: ids.feedback,
            code: 'review_feedback',
          })),
        });
      }

      /**
       * Sends a decision as `reviewer` through the real wrapper: a read transaction opens the
       * feedback bodies, then the decision transaction locks the submission and decides.
       */
      function submit(input: Readonly<{
        submission: ReviewSubmissionRead;
        entryContent: ReviewEntryContentResolverFactory;
        reviewer?: WorkshopActor;
        command?: ReviewDecisionRequestCommandV1;
        persistDecision?: TestReviewPersistence['persistDecision'];
      }>) {
        const reviewer = input.reviewer ?? actor(['moderator']);
        const persistence: TestReviewPersistence = {
          ...decisionPersistence(input.submission, {
            reviewer,
            ...(input.persistDecision ? { persistDecision: input.persistDecision } : {}),
          }),
          ...feedbackBodyReads(input.submission),
        };
        const identity = {
          withReadOnlyActor: async (
            _request: Request,
            callback: (actor: WorkshopActor, transaction: null) => Promise<unknown>,
          ) => ({ actor: reviewer, result: await callback(reviewer, null) }),
          withCallerLockedMutationActor: async (
            _request: Request,
            mutation: (actor: WorkshopActor, transaction: null) => Promise<
              Readonly<{ status: 'commit'; value: unknown }> | Readonly<{ status: 'rollback'; error: unknown }>
            >,
          ) => {
            const outcome = await mutation(reviewer, null);
            if (outcome.status === 'rollback') throw outcome.error;
            return { actor: reviewer, result: outcome.value };
          },
        };
        return createWorkshopReviewDecisionSubmission({
          openFeedbackBodies: createWorkshopReviewFeedbackBodyOpener<null>({
            persistence,
            entryContent: input.entryContent,
          }) as never,
          decide: service(persistence).decide as never,
        }, vi.fn())(
          identity as never,
          new Request(`https://daoyuan.example/workshop/api/review/submissions/${ids.submission}/decisions`, {
            method: 'POST',
          }),
          input.command ?? scriptLineRejection,
          {},
        );
      }

      it('commits a fresh rejection after verifying its line against the script source', async () => {
        const submission = scriptSubmission();
        const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>(async () => (
          { ok: true, value: storedScriptRejection(submission) }
        ));

        await expect(submit({ submission, entryContent: () => entryContentStore.resolver, persistDecision }))
          .resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
        expect(persistDecision).toHaveBeenCalledOnce();
      });

      it('fails a fresh rejection closed while the script source is unavailable', async () => {
        const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>();

        await expect(submit({ submission: scriptSubmission(), entryContent: sourceUnavailable, persistDecision }))
          .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
        expect(persistDecision).not.toHaveBeenCalled();
      });

      it('replays the stored rejection exactly while the script source is unavailable', async () => {
        const decided = scriptSubmission();
        const stored = storedScriptRejection(decided);

        await expect(submit({ submission: { ...decided, decision: stored }, entryContent: sourceUnavailable }))
          .resolves.toMatchObject({ changed: false, decision: stored });
      });

      it.each([
        ['a different rejection', {
          command: { ...scriptLineRejection, reason: 'A different reason.' },
        }, 'SUBMISSION_ALREADY_DECIDED'],
        ['a rejection by an actor who cannot review it', {
          reviewer: actor([]),
        }, 'SUBMISSION_NOT_FOUND'],
      ] as const)('refuses %s of a decided submission', async (_name, input, code) => {
        const decided = scriptSubmission();

        await expect(submit({
          submission: { ...decided, decision: storedScriptRejection(decided) },
          entryContent: sourceUnavailable,
          ...input,
        })).rejects.toMatchObject({ code });
      });
    });

    it('still rejects a pointer the native body does not have', async () => {
      const { decision } = rejectScript(scriptSubmission(), scriptLocator('/content/missing'));
      await expect(decision).rejects.toMatchObject({ code: 'REVIEW_FEEDBACK_LOCATOR_INVALID' });
    });

    it('fails closed when a targeted resource does not verify, and reads none for entry-level feedback', async () => {
      const failing = () => ({
        read: async () => {
          throw new Error('Entry content bytes do not match their blob ID');
        },
      });
      await expect(rejectScript(scriptSubmission(), scriptLocator('/content/content'), failing).decision)
        .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
      const entryLevel = rejectScript(scriptSubmission(), {
        area: 'entries', target: { kind: 'entry', entryId: scriptEntryId },
      }, () => {
        throw new Error('Unexpected resource read');
      });
      await expect(entryLevel.decision).rejects.toBe(entryLevel.persisted);
    });

    it('returns an inline entry as stored without reading resources', async () => {
      const submission = submissionRead();
      const [entryId, entry] = Object.entries(submission.content.entries)
        .find(([, value]) => !('source' in value))!;
      const raw = await reviewOf(submission, () => {
        throw new Error('Unexpected resource read');
      }).getSubmissionEntry(actor(['moderator']), null, ids.submission, entryId);
      expect(raw).toMatchObject({ entryId, type: entry.type, content: (entry as { content: unknown }).content });
    });
  });
});

const analysisViewToken = 'opaque_analysis-view_1';

describe('Workshop review of one opened change', () => {
  const scriptEntryId = domainValidationTestIds.scriptEntryId;
  const worldbookId = validationTestIds.entryId;
  const moderator = actor(['moderator']);
  type Native = Parameters<typeof storedReviewContent>[0];

  function submissionOf(native: Native): ReviewSubmissionRead {
    const data = storedReviewContent(native);
    const envelope = { schemaVersion: 4 as const, data };
    return {
      ...submissionRead({ baseReleaseId: ids.baseRelease }),
      content: data,
      contentEnvelope: envelope,
      storedContent: storedContentRow(envelope),
    };
  }

  function baselineOf(native: Native): ReleaseDiffBaseline {
    const { content: baselineContent, storedContent: { envelope, sha256 } } = submissionOf(native);
    return { content: baselineContent, storedContent: { envelope, sha256 } };
  }

  const withEntries = (native: Native, entries: Readonly<Record<string, unknown>>) => (
    { ...native, entries: { ...native.entries, ...entries } } as Native
  );
  const script = scriptData.entries[scriptEntryId] as Readonly<{ content: Readonly<Record<string, unknown>> }>;
  const withCode = (code: string) => withEntries(scriptData as never, {
    [scriptEntryId]: { ...script, content: { ...script.content, content: code } },
  });

  it('compares a script by its body on both sides, read after the transaction', async () => {
    const read = vi.fn(entryContentStore.resolver.read);
    const review = service(persistenceMock(contentReads(submissionOf(withCode('after();')))), {
      baseline: baselineOf(withCode('before();')), entryContent: () => ({ read }),
    });
    const opened = await review.openDiffChange(moderator, null, ids.submission, { entryId: scriptEntryId });
    expect(read).not.toHaveBeenCalled();

    expect(await opened()).toMatchObject({
      kind: 'entry',
      change: { kind: 'changed', fields: [{ kind: 'changed', pointer: '/content/content', before: 'before();', after: 'after();' }] },
    });
  });

  it('fails closed when a baseline body does not match the hash its release recorded', async () => {
    const baseline = baselineOf(withCode('before();'));
    const { name, enabled, source } = baseline.content.entries[scriptEntryId] as never;
    const marked = { schemaVersion: 3, data: { entries: { [scriptEntryId]: {
      type: 'script', content: legacyEntryContentMarker(source, { name, enabled, localId: null }),
    } } } };
    const review = service(persistenceMock(contentReads(submissionOf(withCode('after();')))), {
      baseline: { ...baseline, storedContent: { envelope: marked, sha256: 'f'.repeat(64) } },
    });
    await expect((await review.openDiffChange(moderator, null, ids.submission, { entryId: scriptEntryId }))())
      .rejects.toMatchObject({ code: 'REVIEW_DATA_INTEGRITY_FAILED' });
  });

  it('names the images an entry change refers to', async () => {
    const { assetId } = domainValidationTestIds;
    const sha256 = 'd'.repeat(64);
    const asset = { label: 'Snow portrait', path: 'assets/snow.webp', blobId: `sha256:${sha256}`, source: privateAssetSource({ sha256 }) };
    const entry = content.entries[worldbookId] as Readonly<{ content: Readonly<Record<string, unknown>> }>;
    const withImages = (images: readonly unknown[]) => withEntries({ ...content, assets: { [assetId]: asset } }, { [worldbookId]: { ...entry, content: { ...entry.content, images } } });
    const review = service(persistenceMock(contentReads(submissionOf(withImages([{ assetId, theme: 'Snow', tags: [] }])))), {
      baseline: baselineOf(withImages([])),
    });
    expect(await (await review.openDiffChange(moderator, null, ids.submission, { entryId: worldbookId }))())
      .toMatchObject({ imageLabels: { [assetId]: asset.label } });
  });

  it('returns package fields and both sides of a text file', async () => {
    const review = service(persistenceMock(contentReads(submissionOf({ ...content, tags: ['visual'], readme: '# After' }))), {
      baseline: baselineOf({ ...content, tags: ['story'], readme: '# Before' }),
    });
    const open = async (query: Parameters<typeof review.openDiffChange>[3]) => (await review.openDiffChange(moderator, null, ids.submission, query))();

    expect(await open({ section: 'package' })).toEqual({
      kind: 'package', changes: [{ kind: 'changed', pointer: '/tags', before: ['story'], after: ['visual'] }],
    });
    expect(await open({ path: 'README.md' })).toEqual({ kind: 'text', path: 'README.md', before: '# Before', after: '# After' });
  });

  it('answers an unchanged entry, an unknown file and a hidden submission as not found', async () => {
    const submission = submissionOf(content);
    const review = service(persistenceMock(contentReads(submission)), { baseline: baselineOf(content) });
    const missing = { code: 'SUBMISSION_NOT_FOUND' };
    await expect((await review.openDiffChange(moderator, null, ids.submission, { entryId: worldbookId }))()).rejects.toMatchObject(missing);
    await expect(review.openDiffChange(moderator, null, ids.submission, { path: 'assets/none.css' })).rejects.toMatchObject(missing);
    await expect(review.openDiffChange(actor([]), null, ids.submission, { section: 'package' })).rejects.toMatchObject(missing);
  });

  it('names every visible entry and folds the ones converted alike', async () => {
    const native = content.entries[worldbookId] as Readonly<{ content: Readonly<{ worldbook: Readonly<Record<string, unknown>> }> }>;
    const id = (n: number) => `entry_01890d57-02d8-7cc1-98a1-123456789f0${n}`;
    const person = (n: number, type: string, body: string, extra = {}) => ({
      type, operation: 'add',
      content: { ...native.content, displayName: `Person ${n}`, worldbook: { ...native.content.worldbook, id: n, comment: `Person ${n}`, content: body }, ...extra },
    });
    const people = [1, 2, 3];
    const version = (entries: Readonly<Record<string, unknown>>) => ({
      ...withEntries(content, entries),
      ordering: { ...content.ordering, worldbookOrder: [...content.ordering.worldbookOrder, ...people.map(id)] },
    });
    const injection = { automaticEncounters: false };
    const submission = submissionOf(version({
      [id(1)]: person(1, 'character', 'One.', { injection }),
      [id(2)]: person(2, 'character', 'Two.', { injection }),
      // The same kinds, but its body did not change.
      [id(3)]: person(3, 'character', 'Before 3', { injection }),
    }));
    const diff = await service(persistenceMock(contentReads(submission)), {
      baseline: baselineOf(version(Object.fromEntries(people.map((n) => [id(n), person(n, 'worldbook', `Before ${n}`)])))),
    }).getDiff(moderator, null, ids.submission);

    expect(diff.entryLabels).toEqual({ [id(1)]: 'Person 1', [id(2)]: 'Person 2', [id(3)]: 'Person 3' });
    expect(diff.conversions).toEqual([{
      beforeType: 'worldbook',
      afterType: 'character',
      entryIds: [id(1), id(2)],
      fields: [
        { kind: 'added', pointer: '/content/injection', after: injection },
        { kind: 'varies', pointer: '/content/worldbook/content' },
        { kind: 'changed', pointer: '/type', before: 'worldbook', after: 'character' },
      ],
    }]);
  });
});

describe('Workshop review decision analysis participant', () => {
  const reviewers = [
    ['the owning moderator', actor(['moderator'], { profileId: ids.publisher }), 'moderator'],
    ['another moderator', actor(['moderator']), 'moderator'],
    ['an administrator', actor(['admin']), 'admin'],
  ] as const;
  const decisions = reviewers.flatMap(([name, reviewer, role]) => (
    (['approve', 'reject'] as const).flatMap((action) => [analysisViewToken, null].map((viewToken) => ({
      name, reviewer, role, action, viewToken,
    })))
  ));

  it.each(decisions)('joins a fresh $action by $name once with view token $viewToken', async ({
    reviewer,
    role,
    action,
    viewToken,
  }) => {
    const submission = submissionRead();
    const decision = action === 'approve' ? approvedDecision(submission) : rejectedDecision(submission);
    let persisted = false;
    const joined: Array<Readonly<{ subject: ReviewDecisionAnalysisSubject; afterPersist: boolean }>> = [];
    const review = service(decisionPersistence(submission, {
      reviewer,
      role,
      persistDecision: async () => {
        persisted = true;
        return { ok: true, value: decision };
      },
    }), {
      analysis: async (_transaction, subject) => {
        joined.push({ subject, afterPersist: persisted });
        return 'accepted';
      },
    });

    await expect(review.decide(reviewer, null, decisionCommand(action, viewToken)))
      .resolves.toMatchObject({ changed: true, decision: { outcome: decision.outcome } });
    expect(joined).toEqual([{
      afterPersist: true,
      subject: {
        decisionId: ids.decision,
        submissionId: ids.submission,
        packageRecordId: submission.queueItem.packageRecordId,
        snapshotHash: submission.queueItem.snapshotHash,
        containsScript: false,
        viewToken,
      },
    }]);
  });

  it('tells the participant the locked snapshot has a script from its verified content', async () => {
    const moderator = actor(['moderator']);
    const submission = submissionRead();
    const scriptTarget = {
      ...lockedTarget(submission, moderator, 'moderator'),
      content: storedReviewContent(scriptData as never),
    };
    const analysis = vi.fn<ReviewDecisionAnalysisParticipant<null>>(async () => 'accepted');
    const review = service({
      ...decisionPersistence(submission, {
        persistDecision: async () => ({ ok: true, value: rejectedDecision(submission) }),
      }),
      lockDecisionTarget: async () => ({ ok: true, value: scriptTarget }),
    }, { analysis });

    await review.decide(moderator, null, decisionCommand('reject'));
    expect(analysis).toHaveBeenCalledExactlyOnceWith(null, expect.objectContaining({ containsScript: true }));
  });

  it('never joins a replay', async () => {
    const analysis = vi.fn<ReviewDecisionAnalysisParticipant<null>>(async () => 'accepted');
    const existing = approvedDecision();
    const review = service(decisionPersistence(submissionRead({ decision: existing })), { analysis });

    await expect(review.decide(actor(['moderator']), null, decisionCommand('approve', analysisViewToken)))
      .resolves.toMatchObject({ changed: false, decision: existing });
    expect(analysis).not.toHaveBeenCalled();
  });

  it.each<readonly [string, () => TestReviewPersistence, ReviewDecisionRequestCommandV1, string]>([
    [
      'a conflicting decision',
      () => decisionPersistence(submissionRead({ decision: approvedDecision() })),
      decisionCommand('reject', analysisViewToken),
      'SUBMISSION_ALREADY_DECIDED',
    ],
    [
      'a stale token',
      () => decisionPersistence(submissionRead({ decision: approvedDecision() })),
      { ...decisionCommand('approve', analysisViewToken), mutationToken: staleMutationToken },
      'SUBMISSION_SNAPSHOT_CONFLICT',
    ],
    [
      'an approval for a banned owner',
      () => decisionPersistence(submissionRead(), { ownerStatus: 'banned' }),
      decisionCommand('approve', analysisViewToken),
      'REVIEW_OWNER_INELIGIBLE',
    ],
    [
      'a decision the actor cannot review',
      () => persistenceMock({
        readSubmissionAccess: async () => ({ ok: true, value: submissionRead({ packageType: 'dlc' }) }),
      }),
      decisionCommand('reject', analysisViewToken),
      'SUBMISSION_NOT_FOUND',
    ],
    [
      'a decision persistence refuses',
      () => decisionPersistence(submissionRead(), {
        persistDecision: async () => ({ ok: false, code: 'SUBMISSION_NOT_REVIEWABLE' }),
      }),
      decisionCommand('reject', analysisViewToken),
      'SUBMISSION_NOT_REVIEWABLE',
    ],
  ])('never joins %s', async (_case, persistence, command, code) => {
    const analysis = vi.fn<ReviewDecisionAnalysisParticipant<null>>(async () => 'accepted');

    await expect(service(persistence(), { analysis }).decide(actor(['moderator']), null, command))
      .rejects.toMatchObject({ code });
    expect(analysis).not.toHaveBeenCalled();
  });

  it.each([analysisViewToken, null])('fails a fresh decision the participant rejects (view token %s)', async (viewToken) => {
    const moderator = actor(['moderator']);
    const submission = submissionRead();
    const persistDecision = vi.fn<TestReviewPersistence['persistDecision']>(async () => ({
      ok: true,
      value: approvedDecision(submission),
    }));
    const review = service(decisionPersistence(submission, { persistDecision }), { analysis: async () => 'rejected' });

    const failure = await review.decide(moderator, null, decisionCommand('approve', viewToken))
      .then(() => null, (error: unknown) => error);
    expect(failure).toBeInstanceOf(ReviewDecisionAnalysisRejectedError);
    // The shipped Review error codes stay closed; the App maps this rejection itself.
    expect(failure).not.toBeInstanceOf(WorkshopReviewError);
    expect(persistDecision).toHaveBeenCalledOnce();
  });

  it('ignores a view token when no participant is bound', async () => {
    const moderator = actor(['moderator']);
    const submission = submissionRead();
    const review = service(decisionPersistence(submission, {
      persistDecision: async () => ({ ok: true, value: rejectedDecision(submission) }),
    }));

    await expect(review.decide(moderator, null, decisionCommand('reject', analysisViewToken)))
      .resolves.toMatchObject({ changed: true, decision: { outcome: 'rejected' } });
  });
});

describe('Workshop review submission access gate', () => {
  const viewers = [
    ['an active moderator', actor(['moderator']), { mod: true, dlc: false }],
    ['an active administrator', actor(['admin']), { mod: true, dlc: true }],
    ['a publisher without a review role', actor([]), { mod: false, dlc: false }],
    ['a banned moderator', actor(['moderator'], { status: 'banned' }), { mod: false, dlc: false }],
    ['a banned administrator', actor(['admin'], { status: 'banned' }), { mod: false, dlc: false }],
  ] as const;
  const matrix = viewers.flatMap(([name, viewer, visibility]) => (['mod', 'dlc'] as const).map((packageType) => ({
    name, viewer, packageType, visible: visibility[packageType],
  })));

  it.each(matrix)('decides $name on a $packageType submission as the detail read does', async ({
    viewer,
    packageType,
    visible,
  }) => {
    const submission = submissionRead({ packageType });
    const { submissionId, snapshotHash } = submission.queueItem;
    // The gate only has the narrow access read; a content read would fail the mock.
    const gate = service(persistenceMock({
      readSubmissionAccess: async () => ({
        ok: true,
        value: { queueItem: { submissionId, snapshotHash, packageType, ownerProfileId: submission.queueItem.ownerProfileId } },
      }),
    }));
    const detail = service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: submission }),
    }));

    if (visible) {
      await expect(gate.authorizeSubmissionAccess(viewer, null, ids.submission))
        .resolves.toEqual({ submissionId, snapshotHash });
      await expect(detail.getSubmission(viewer, null, ids.submission)).resolves.toBeDefined();
    } else {
      await expect(gate.authorizeSubmissionAccess(viewer, null, ids.submission))
        .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
      await expect(detail.getSubmission(viewer, null, ids.submission))
        .rejects.toMatchObject({ code: 'SUBMISSION_NOT_FOUND' });
    }
  });

  it.each(['SUBMISSION_NOT_FOUND', 'REVIEW_DATA_INTEGRITY_FAILED'] as const)(
    'passes the persistence failure %s through as the detail read does',
    async (code) => {
      const admin = actor(['admin']);
      const gate = service(persistenceMock({ readSubmissionAccess: async () => ({ ok: false, code }) }));
      const detail = service(persistenceMock({ readSubmission: async () => ({ ok: false, code }) }));
      await expect(gate.authorizeSubmissionAccess(admin, null, ids.submission)).rejects.toMatchObject({ code });
      await expect(detail.getSubmission(admin, null, ids.submission)).rejects.toMatchObject({ code });
    },
  );
});

describe('Workshop review of in-place replacements', () => {
  const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab4';
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' };
  const base = submissionRead();
  const addedEntry = Object.values(base.content.entries)[0] as Readonly<{
    type: 'worldbook';
    content: Readonly<{ displayName: string; worldbook: Readonly<Record<string, unknown>>; images: readonly unknown[] }>;
  }>;
  /** The built-in entry's published original: a Worldbook entity whose image is already published. */
  const original = {
    ...addedEntry.content,
    displayName: 'Snow field',
    worldbook: { ...addedEntry.content.worldbook, comment: 'Snow field', content: 'An empty field.' },
    images: [{ url: 'https://assets.example.test/snow.webp', theme: 'Snow', tags: [] }],
  };

  function withReplacement(patch: readonly Readonly<Record<string, unknown>>[] | { baseVersion: string; baseHash: string; diff: string }): ReviewSubmissionRead {
    const replaced = storedReviewContent({
      ...base.content,
      entries: { ...base.content.entries, [replacementId]: {
        type: 'worldbook', operation: 'replace', target, ...('diff' in patch ? { textPatch: patch } : { patch }),
      } },
    } as never);
    const envelope = { schemaVersion: 4 as const, data: replaced };
    return { ...base, content: replaced, contentEnvelope: envelope, storedContent: storedContentRow(envelope) };
  }

  async function readRaw(submission: ReviewSubmissionRead, replacementOriginals?: ReviewReplacementOriginalReader) {
    const review = service(persistenceMock(contentReads(submission)), {
      entryContent: () => {
        throw new Error('A Worldbook replacement reads no entry resource');
      },
      ...(replacementOriginals ? { replacementOriginals } : {}),
    });
    return (await review.openSubmissionEntry(actor(['moderator']), null, ids.submission, replacementId))();
  }

  const rewrite = [
    { op: 'test', path: '/worldbook/content', value: 'An empty field.' },
    { op: 'replace', path: '/worldbook/content', value: 'A field of fresh snow.' },
  ];

  it('evaluates the patch on the exact original the owner range admits, after the read transaction', async () => {
    const originals = createSubmissionOriginals([{ target, kind: 'worldbook', ownerVersion: '5.2.0', content: original }]);
    const submission = withReplacement(rewrite);
    const review = service(persistenceMock(contentReads(submission)), { replacementOriginals: originals });
    const opened = await review.openSubmissionEntry(actor(['moderator']), null, ids.submission, replacementId);
    expect(originals.requests).toEqual([]);

    expect(await opened()).toEqual({
      contentVersion: submission.content.contentVersion,
      entryId: replacementId,
      type: 'worldbook',
      operation: 'replace',
      target,
      patch: rewrite,
      effect: {
        status: 'patched',
        ownerVersion: '5.2.0',
        original,
        result: { ...original, worldbook: { ...original.worldbook, content: 'A field of fresh snow.' } },
      },
    });
    expect(originals.requests).toEqual([{
      submissionId: ids.submission,
      target,
    }]);
  });

  it('shows the effective mixed template and its exact signed text patch to the reviewer', async () => {
    const textPatch = {
      baseVersion: '5.2.0',
      baseHash: 'sha256:33854b93dbe38ddffe201c011bcf9344785b10fed1aaf998b4a15a0b1fc7fc96',
      diff: '@@ -0,0 +1 @@\n+Hello <%= name %>\n',
    };
    const originals = createSubmissionOriginals([{ target, kind: 'worldbook', ownerVersion: '5.2.0', content: original }]);
    expect(await readRaw(withReplacement(textPatch), originals)).toMatchObject({
      textPatch, effect: { status: 'patched', result: { worldbook: { content: 'Hello <%= name %>\nAn empty field.' } } },
    });
  });

  it('states an unavailable original instead of showing the bare patch', async () => {
    const submission = withReplacement(rewrite);
    const unavailable = { status: 'original-unavailable' };
    const reported = vi.fn();
    installWorkshopFailureReporter(reported);
    // No reader, an unknown target, a failing reader and an original of another kind.
    expect(await readRaw(submission)).toMatchObject({ effect: unavailable });
    expect(await readRaw(submission, createSubmissionOriginals([]))).toMatchObject({ effect: unavailable });
    expect(await readRaw(submission, async () => {
      throw new Error('Release content is withdrawn');
    })).toMatchObject({ effect: unavailable });
    expect(await readRaw(submission, createSubmissionOriginals([{
      target, kind: 'worldbook', ownerVersion: '5.2.0', content: { name: 'Not a Worldbook entity' },
    }]))).toMatchObject({ effect: unavailable });
    // Only the failed read is an incident; the others are answers.
    expect(reported).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: 'Release content is withdrawn' }),
      expect.objectContaining({ subsystem: 'review', operation: 'read_replacement_original', workItemId: ids.submission }),
      undefined,
    );
  });

  it('reports a patch that does not apply, keeping the original it was evaluated on', async () => {
    const originals = createSubmissionOriginals([{ target, kind: 'worldbook', ownerVersion: '5.2.0', content: original }]);
    expect(await readRaw(withReplacement([
      { op: 'test', path: '/worldbook/content', value: 'Some other text.' },
      { op: 'replace', path: '/worldbook/content', value: 'A field of fresh snow.' },
    ]), originals)).toMatchObject({
      effect: {
        status: 'patch-invalid',
        ownerVersion: '5.2.0',
        original,
        failure: { reason: 'operation-failed', operationIndex: 0, pointer: '/worldbook/content' },
      },
    });
    // Renaming the lookup comment changes the target's identity.
    expect(await readRaw(withReplacement([
      { op: 'replace', path: '/worldbook/comment', value: 'Renamed' },
    ]), originals)).toMatchObject({
      effect: { status: 'patch-invalid', failure: { reason: 'identity-changed' } },
    });
    // The reviewer sees why a signed text patch does not apply, not a generic content failure.
    expect(await readRaw(withReplacement({
      baseVersion: '5.1.0', baseHash: `sha256:${'0'.repeat(64)}`, diff: '@@ -0,0 +1 @@\n+Hello\n',
    }), originals)).toMatchObject({
      effect: {
        status: 'patch-invalid',
        failure: { reason: 'text-base-mismatch', pointer: '/worldbook/content', baseVersion: '5.1.0' },
      },
    });
  });

  it('cuts a failure message to what the response carries', async () => {
    const originals = createSubmissionOriginals([{ target, kind: 'worldbook', ownerVersion: '5.2.0', content: original }]);
    const raw = await readRaw(withReplacement([
      { op: 'add', path: `/worldbook/${'x'.repeat(600)}`, value: 1 },
    ]), originals);

    expect(raw).toMatchObject({
      effect: {
        failure: {
          reason: 'content-invalid',
          issues: [{ message: expect.stringMatching(/^Unrecognized key.{496}$/u) }],
        },
      },
    });
    expect(reviewSubmissionEntryRawTransportCodec.currentSchema.safeParse({ schemaVersion: 3, data: raw }).success).toBe(true);
  });

  it('lists a replacement in the version diff by its target', async () => {
    const submission = withReplacement(rewrite);
    const review = service(persistenceMock({
      ...contentReads(submission),
      readSubmission: async () => ({ ok: true, value: submission }),
    }));
    const diff = await review.getDiff(actor(['moderator']), null, ids.submission);
    expect(diff.entryChanges.map(({ entryId }) => entryId)).toContain(replacementId);
    expect(diff.replacements).toEqual([{ entryId: replacementId, before: null, after: { target } }]);
  });

  it('resolves a submission that holds a replacement against its frozen catalog', async () => {
    const submission = withReplacement(rewrite);
    const detail = await service(persistenceMock({
      readSubmission: async () => ({ ok: true, value: submission }),
    })).getSubmission(actor(['moderator']), null, ids.submission);
    expect(detail.contentSummary.entryCount).toBe(2);
    expect(detail.resolution).toMatchObject({ resolverVersion: 2, ineligibleReleaseCount: 0 });
  });
});
