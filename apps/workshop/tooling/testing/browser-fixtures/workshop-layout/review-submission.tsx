import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { useCallback, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { SWRConfig, unstable_serialize } from 'swr';

import { Badge } from '@daoyuan/ui/badge';
import { reviewDataKeys } from '@daoyuan/review/ui/data/keys';
import type {
  ReviewSubmissionDetailTransport,
  ReviewSubmissionSectionTransport,
  ReviewEntrySummaryTransport,
} from '@daoyuan/review/domain';
import { messages } from '@daoyuan/review/ui/data/messages';
import { SubmissionData } from '@daoyuan/review/ui/data/SubmissionData';
import { ReleaseImageGallery } from '@daoyuan/release-presentation/ui/client/ReleaseImageGallery';
import { SafeReadme } from '@daoyuan/release-presentation/ui/SafeReadme';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { ReviewDecisionForm } from '@daoyuan/review/ui/client/decision-form';
import { ReviewWorkspace } from '@daoyuan/review/ui/client/review-workspace';
import { DecisionResult } from '@daoyuan/review/ui/display/DecisionResult';
import { DiffSummary } from '@daoyuan/review/ui/display/DiffSummary';
import { Hero } from '@daoyuan/review/ui/display/Hero';
import { IndexNav } from '@daoyuan/review/ui/display/IndexNav';
import { PublicationStatus } from '@daoyuan/review/ui/display/PublicationStatus';
import { RelationsPanel } from '@daoyuan/review/ui/display/RelationsPanel';
import { ResolutionEvidence } from '@daoyuan/review/ui/display/ResolutionEvidence';
import { ReviewSection } from '@daoyuan/review/ui/display/ReviewSection';
import { reviewPublicationPagePath } from '@daoyuan/review/ui/routes';
import { reviewDependencyFixtures, reviewLinkSummary } from '@daoyuan/review/testing/layout-fixtures';
import { ScriptReviewAnalysisSection } from '@daoyuan/script-review/ui/AnalysisSection';
import {
  availableAnalysisViewFixture,
  completedScriptReviewReport,
  scriptReviewReportFixtureIds,
  scriptReviewScriptSourceFixtures,
} from '@daoyuan/script-review/testing/report-fixtures';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const longComments = new URLSearchParams(window.location.search).has('long-comments');
const longEntries = new URLSearchParams(window.location.search).has('long-entries');
const longValues = new URLSearchParams(window.location.search).has('long-values');
const scriptReport = completedScriptReviewReport();
if (longComments) {
  scriptReport.comments = scriptReport.comments.map((comment) => ({
    ...comment,
    explanation: Array.from({ length: 12 }, () => comment.explanation).join('\n\n'),
  }));
}
const scriptAnalysisView = availableAnalysisViewFixture({
  report: { kind: 'present', report: scriptReport },
  scriptNames: {
    [scriptReviewReportFixtureIds.badgeEntryId]: 'Round badge',
    [scriptReviewReportFixtureIds.syncEntryId]: 'Chat sync',
  },
});
const scriptAnalysis = { view: scriptAnalysisView, error: null, reload: async () => scriptAnalysisView };
const publicationId = '01890d57-02d8-7cc1-98a1-123456789c01';
const packageId = 'mod:pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba.z';
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const submission = {
  submissionId,
  packageId,
  displayName: 'Snow',
  version: '5.2.2',
  packageType: 'mod' as const,
  owner: { kind: 'official' as const },
  submittedAt: '2026-09-15T12:00:00.000Z',
};
const diff = {
  isInitialRelease: false,
  baselinePackage: {
    type: 'mod' as const,
    id: packageId,
    name: 'pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba',
    version: '5.2.1',
    displayName: 'Snow',
    publisherId: 'pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba',
  },
  currentPackage: { ...submission, type: 'mod' as const, id: packageId, name: 'pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba', publisherId: 'pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba' },
  summary: {
    packageFieldChanges: 1,
    relationChanges: 0,
    entryChanges: 27,
    assetChanges: 0,
    textFileChanges: 1,
  },
};
const images = Array.from({ length: new URLSearchParams(window.location.search).has('large-gallery') ? 32 : 8 }, (_, index) => {
  const hue = 215 + index * 17;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 45% 16%)"/><stop offset="1" stop-color="hsl(${hue + 35} 55% 42%)"/></linearGradient></defs><rect width="480" height="720" fill="url(#g)"/><circle cx="240" cy="285" r="110" fill="hsl(${hue} 35% 75% / .45)"/><path d="M70 720Q110 440 240 420T410 720" fill="hsl(${hue} 30% 10% / .75)"/><text x="36" y="64" fill="white" font-family="serif" font-size="30">Snow ${index + 1}</text></svg>`;
  return {
    anchorId: `review-asset-asset_${index + 1}`,
    height: 720,
    label: `Snow ${index + 1}`,
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    width: 480,
  };
});

export function ReviewSubmissionFixture() {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState('review-section-decision');
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const openWorkspace = useCallback((target = 'review-section-decision') => {
    const activeElement = document.activeElement;
    returnFocusRef.current = activeElement instanceof HTMLElement
      && activeElement !== document.body ? activeElement : null;
    setTargetId(target);
    setOpen(true);
  }, []);
  const validationLabels = [
    translateCopy("reviewvalidationdata.error"),
    translateCopy("reviewvalidationdata.warning"),
    translateCopy("reviewvalidationdata.information"),
  ];
  const summary = locale === 'zh'
    ? '包含依赖检查、图片资源、版本说明和审核操作的视觉回归示例。'
    : 'A visual review fixture with dependency evidence, images, release notes, and reviewer actions.';
  const readmeSource = locale === 'zh'
    ? '## Snow 5.2.2\n\n本次修订包含 **27 个更新条目**，并刷新了角色立绘。\n\n- 调整开局触发逻辑\n- 优化角色表达\n- 验证 Core 5.4.2 兼容性\n\n### 审核说明\n\n版本说明与其他审核分区共用标题、分隔线、正文间距和舒适的阅读宽度。'
    : '## Snow 5.2.2\n\nA focused revision with **27 updated entries** and refreshed portraits.\n\n- Rebalanced opening hooks\n- Refined character expressions\n- Verified Core 5.4.2 compatibility\n\n### Review notes\n\nThe release description uses the same panel header, divider, body padding, and readable content measure as every other review section.';
  const approved = new URLSearchParams(window.location.search).get('state') === 'approved';
  const publication: ComponentProps<typeof PublicationStatus>['publication'] | null = approved ? {
    releasePublicationId: publicationId,
    packageId,
    version: submission.version,
    status: 'succeeded',
    canRetry: false,
    releaseId: `${packageId}@${submission.version}`,
    attemptCount: 1,
    attempts: [{
      attemptId: '01890d57-02d8-7cc1-98a1-123456789b01',
      reason: 'initial',
      status: 'succeeded',
      createdAt: '2026-09-15T12:05:00.000Z',
      startedAt: '2026-09-15T12:06:00.000Z',
      finishedAt: '2026-09-15T12:07:00.000Z',
      failure: null,
    }],
    createdAt: '2026-09-15T12:05:00.000Z',
    updatedAt: '2026-09-15T12:07:00.000Z',
  } : null;
  const approvedDecision: NonNullable<ComponentProps<typeof Hero>['decision']> = {
    reviewer: { role: 'moderator' },
    outcome: 'approved',
    decidedAt: '2026-09-15T12:05:00.000Z',
    note: locale === 'zh' ? '内容完整，依赖检查通过。' : 'Content is complete and dependency checks pass.',
    releasePublication: { releasePublicationId: publicationId, status: 'succeeded' },
  };

  const content = (decision: ReactNode) => (
    <ReviewWorkspace
      analysis={new URLSearchParams(window.location.search).has('scripts') ? (
        <ScriptReviewAnalysisSection
          analysis={scriptAnalysis}
          readScriptSource={async (entryId) => scriptReviewScriptSourceFixtures[entryId] ?? null}
          submissionId={scriptReviewReportFixtureIds.submissionId}
        />
      ) : null}
      checks={(
        <>
          <RelationsPanel relations={{
            dependencies: [reviewDependencyFixtures[longValues ? 'long' : 'short']],
            conflicts: [],
          }} variant="flat" />
          <ResolutionEvidence evidence={{
            resolverVersion: 2,
            resolvable: true,
            compatibleCoreVersions: ['5.4.2'],
            attemptCount: 7,
            failedAttemptCount: 6,
            ineligibleReleases: [],
            ineligibleReleaseCount: 0,
          }} variant="flat" />
        </>
      )}
      decision={decision}
      onOpen={() => { openWorkspace(); }}
      onOpenChange={setOpen}
      open={open}
      returnFocusRef={returnFocusRef}
      targetId={targetId}
    >
      <Hero
        decision={publication === null ? null : approvedDecision}
        submission={submission}
        summary={longValues ? reviewLinkSummary : summary}
        tags={['story', 'visual']}
      />
      <IndexNav
        diffCount={29}
        summary={{
          dependencyCount: 1,
          conflictCount: 0,
          entryCount: 27,
          styleCount: 1,
          assetCount: images.length,
          hasReadme: true,
          openingPresetCount: 0,
        }}
        validationCount={0}
      />
      <div className="c-pub-release__layout">
        <div className="c-pub-release__content c-review-main l-stack l-stack--lg">
          <ReviewSection
            anchorId="review-section-assets"
            title={translateCopy("reviewassetssectiondata.imageAsset")}
          >
            <ReleaseImageGallery images={images} />
          </ReviewSection>
          <ReviewSection
            anchorId="review-section-readme"
            title={translateCopy("reviewreadmesectiondata.releaseDescriptionReadme")}
          >
            <div className="c-pub-readme">
              <SafeReadme allowedImageUrls={[]} source={readmeSource} />
            </div>
          </ReviewSection>
        </div>
        <aside className="c-pub-release__sidebar c-review-aside l-stack">
          <ReviewSection
            actions={<Badge variant="success">{translateCopy("reviewvalidationdata.passed")}</Badge>}
            anchorId="review-section-validation"
            title={translateCopy("reviewvalidationdata.validationReport")}
          >
            <p className="c-workshop-notice" data-tone="neutral">
              {translateCopy("reviewvalidationdata.thisReportPreservesValidationResultsAtSubmissionApprovalAnd")}
            </p>
            <dl className="c-stats">
              {validationLabels.map((label) => (
                <div className="c-stat" key={label}>
                  <dt className="c-stat__label">{label}</dt>
                  <dd className="c-stat__value">0</dd>
                </div>
              ))}
              <div className="c-stat">
                <dt className="c-stat__label">{translateCopy("reviewvalidationdata.ruleSetVersion")}</dt>
                <dd className="c-stat__value"><code>2026-09-07.v1</code></dd>
              </div>
            </dl>
            <p className="c-empty-note">{translateCopy("reviewvalidationdata.theReportHasNoValidationFindings")}</p>
          </ReviewSection>
          <DiffSummary diff={diff} />
          {publication ? (
            <PublicationStatus publication={publication}>
              <div className="c-review-publication__footer">
                <p className="c-pub-note">
                  <NavigationLink href={reviewPublicationPagePath(publicationId)}>
                    {translateCopy("reviewsubmissiondata.openSeparatePublicationRecord")}
                  </NavigationLink>
                </p>
              </div>
            </PublicationStatus>
          ) : null}
        </aside>
      </div>
    </ReviewWorkspace>
  );

  if (publication) {
    return content(
      <DecisionResult
        decision={approvedDecision}
        feedback={null}
        onSelectSection={() => undefined}
        submissionId={submissionId}
        variant="flat"
      />,
    );
  }

  return (
    <ReviewDecisionForm
      locatorOptions={{ entries: [], assets: [], styles: [], relations: { dependency: [], conflict: [] } }}
      mutationToken={mutationToken}
      submissionId={submissionId}
      targetLabel={`Snow v5.2.2 (${packageId}; submission ${submissionId})`}
      variant="flat"
    >
      {content}
    </ReviewDecisionForm>
  );
}

const feedbackEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a11';
const feedbackAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a12';
const feedbackStylePath = 'assets/theme.css';
const feedbackRelationId = 'dlc:daoyuan.core';
const feedbackReadme = '## Feedback README\n\nThe submitted content remains available after following review feedback.';

const feedbackEntries: Extract<ReviewEntrySummaryTransport, Readonly<{ operation: 'add' }>>[] = (longEntries
  ? ['势力背景', 'ACharacterNameWithoutAnySpaces'.repeat(3)]
  : ['Feedback entry']).map((label, position) => ({
  entryId: position === 0 ? feedbackEntryId : `entry_01a0932e-4a71-7618-a59c-f9d787d7638${position}`,
  type: position === 0 ? 'worldbook' : 'character', operation: 'add', label, position,
  enabled: position === 0, excludeRecursion: longEntries ? true : null,
  preventRecursion: longEntries ? false : null, recursionWarning: false,
}));
const feedbackDetail: ReviewSubmissionDetailTransport = {
  submission: {
    ...submission,
    owner: { kind: 'community', publisherId: diff.currentPackage.publisherId },
  },
  publisher: {
    publisherId: diff.currentPackage.publisherId,
    displayName: 'Feedback Studio',
    username: 'feedbackstudio',
  },
  mutationToken,
  contentSummary: {
    dependencyCount: 1, conflictCount: 0, entryCount: feedbackEntries.length, styleCount: 1,
    assetCount: 1, hasReadme: true, openingPresetCount: 0,
  },
  locatorOptions: {
    entries: feedbackEntries.map(({ entryId, label }) => ({ id: entryId, label })),
    assets: [{ id: feedbackAssetId, label: images[0]!.label }],
    styles: [feedbackStylePath],
    relations: { dependency: [{ id: feedbackRelationId, label: 'Core' }], conflict: [] },
    truncated: false,
  },
  validation: {
    rulesetVersion: '2026-09-07.v1',
    summary: { gate: 'passed', errorCount: 0, warningCount: 0, infoCount: 0 },
    findingCount: 0,
    evidence: { isStale: false, staleReasons: [] },
  },
  decision: {
    reviewer: { role: 'moderator' },
    outcome: 'rejected',
    decidedAt: '2026-09-15T12:05:00.000Z',
    reason: 'Revise the reported content.',
    feedbackCount: 1,
  },
  diff,
  resolution: {
    resolverVersion: 2, resolvable: true, compatibleCoreVersions: ['5.4.2'],
    attemptCount: 1, failedAttemptCount: 0, ineligibleReleases: [], ineligibleReleaseCount: 0,
  },
  summary: 'A rejected submission with precise feedback across content sections.',
  tags: [],
  relations: {
    dependencies: [{ relation: 'dependency', targetId: feedbackRelationId, range: '^5.4.2' }],
    conflicts: [],
  },
};

const feedbackSections = [
  {
    kind: 'entries',
    contentVersion: 2,
    items: feedbackEntries,
    total: feedbackEntries.length, nextOffset: null,
  },
  {
    kind: 'assets',
    items: [{
      assetId: feedbackAssetId,
      asset: {
        label: images[0]!.label, path: 'assets/snow.webp',
        preview: {
          origin: 'draft_private', mimeType: 'image/webp', width: images[0]!.width,
          height: images[0]!.height, byteLength: 1024,
        },
      },
    }],
    total: 1, nextOffset: null,
  },
  { kind: 'styles', items: [{ path: feedbackStylePath, position: 0 }], total: 1, nextOffset: null },
  { kind: 'readme', preview: feedbackReadme, sourceByteLength: feedbackReadme.length, truncated: false },
  {
    kind: 'feedback',
    items: [{
      source: 'review', feedbackId: '01890d57-02d8-7cc1-98a1-123456789a13',
      code: 'content_revision', message: 'Inspect the entry and its related content.',
      locator: { area: 'entries', target: { kind: 'entry', entryId: feedbackEntryId } },
      relatedLocators: [
        { area: 'assets', target: { kind: 'asset', assetId: feedbackAssetId } },
        { area: 'styles', target: { kind: 'file', path: feedbackStylePath } },
        { area: 'readme', target: { kind: 'file', path: 'README.md' } },
        { area: 'relations', target: { kind: 'relation', relation: 'dependency', targetId: feedbackRelationId } },
      ],
    }],
    total: 1, nextOffset: null,
  },
] satisfies ReviewSubmissionSectionTransport[];

const feedbackCache = {
  [unstable_serialize(reviewDataKeys.submission(submissionId))]: feedbackDetail,
  ...Object.fromEntries(feedbackSections.map((section) => [
    unstable_serialize(reviewDataKeys.submissionSection(
      submissionId,
      section.kind === 'readme' ? { kind: 'readme' } : { kind: section.kind, offset: 0 },
    )),
    section,
  ])),
};

/** Seed the real submission data owner so navigation tests cover its drawer wiring. */
export function ReviewFeedbackFixture() {
  return (
    <SWRConfig value={{ fallback: feedbackCache, isPaused: () => true, provider: () => new Map() }}>
      <SubmissionData initialSectionQuery={null} submissionId={submissionId} />
    </SWRConfig>
  );
}
