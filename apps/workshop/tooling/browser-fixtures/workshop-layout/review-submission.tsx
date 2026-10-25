import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { useCallback, useRef, useState, type ComponentProps, type ReactNode } from 'react';

import { Badge } from '@daoyuan/ui/badge';
import { messages } from '@/modules/review/ui/data/messages';
import { ReleaseImageGallery } from '@/modules/registry/ui/client/ReleaseImageGallery';
import { SafeReadme } from '@/modules/registry/ui/SafeReadme';
import { NavigationLink } from '@/modules/shell/ui/NavigationLink';
import { ReviewDecisionForm } from '@/modules/review/ui/client/decision-form';
import { ReviewWorkspace } from '@/modules/review/ui/client/review-workspace';
import { DecisionResult } from '@/modules/review/ui/display/DecisionResult';
import { DiffSummary } from '@/modules/review/ui/display/DiffSummary';
import { Hero } from '@/modules/review/ui/display/Hero';
import { IndexNav } from '@/modules/review/ui/display/IndexNav';
import { PublicationStatus } from '@/modules/review/ui/display/PublicationStatus';
import { RelationsPanel } from '@/modules/review/ui/display/RelationsPanel';
import { ResolutionEvidence } from '@/modules/review/ui/display/ResolutionEvidence';
import { ReviewSection } from '@/modules/review/ui/display/ReviewSection';
import { reviewPublicationPagePath } from '@/modules/review/ui/routes';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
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
const images = Array.from({ length: 8 }, (_, index) => {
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
    retryAvailableAt: null,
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
      checks={(
        <>
          <RelationsPanel relations={{
            dependencies: [{ relation: 'dependency', targetId: 'daoyuan.regex.workshop_character_injection', range: '^5.4.2' }],
            conflicts: [],
          }} variant="flat" />
          <ResolutionEvidence evidence={{
            resolverVersion: 1,
            resolvable: true,
            compatibleCoreVersions: ['5.4.2'],
            attemptCount: 7,
            failedAttemptCount: 6,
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
        summary={summary}
        tags={['story', 'visual']}
      />
      <IndexNav
        diffCount={29}
        summary={{
          dependencyCount: 1,
          conflictCount: 0,
          entryCount: 27,
          styleCount: 1,
          assetCount: 8,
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
