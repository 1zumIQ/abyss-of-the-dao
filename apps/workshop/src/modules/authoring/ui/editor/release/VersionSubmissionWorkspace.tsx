'use client';

import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { getWorkshopAuthoringFailureDetails, type WorkshopAuthoringFailureDetails } from '../../failures';
import { Badge } from '@daoyuan/ui/badge';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { Button } from '@daoyuan/ui/button';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useSWRConfig } from 'swr';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';
import {
  workshopDataInvalidations,
  WorkshopDataError,
} from '@/modules/client-data';
import { ReviewDiffCompact } from '@/modules/review/ui/client/ReviewDiffCompact';

import {
  createNextVersionDraft,
  deleteUnpublishedPackage,
} from '../../api/packages';
import {
  startValidation,
  submitDraft,
} from '../../api/release';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useOpenCreatedDraft } from '../../open-created-draft';
import { authoringDashboardPath, validationLocatorPath } from '../../routes';
import {
  useDraftCoordinatorSelector,
  useDraftEditorLifecycle,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { DashboardStatusProgress } from '../../dashboard/DashboardStatusProgress';
import { formatAbsoluteTime, formatRelativeTime } from '../../dashboard/format';
import { useAuthoringValidation } from '../AuthoringIssues';
import { LoadMoreFindingsButton } from '../LoadMoreFindingsButton';
import {
  draftProjectionRevision,
} from '../data/projection-state';
import {
  useDraftDiffProjection,
} from '../data/release-data';
import {
  isAuthoringValidationCurrent,
  isAuthoringValidationRunActive,
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from '../authoring-validation-state';
import { locatorLinkLabel, validationFindingMessage } from '../issue-presentation';

const SEVERITY_COPY = { error: '错误', warning: '警告', info: '提示' } as const;

const WORKFLOW_STATUS_COPY: Readonly<Record<
  WorkshopAuthoringEditorReadModelV1['stage'],
  string
>> = {
  draft: '草稿',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布失败',
  published: '已发布',
};

type ReleaseWorkflowValue = Pick<
  WorkshopAuthoringEditorReadModelV1,
  'stage' | 'validation' | 'submission' | 'rejection' | 'publication'
> & Readonly<{ frozen: boolean }>;

function releaseWorkflowValue(editor: WorkshopAuthoringEditorReadModelV1): ReleaseWorkflowValue {
  return {
    stage: editor.stage,
    frozen: editor.draft.frozen,
    validation: editor.validation,
    submission: editor.submission,
    rejection: editor.rejection,
    publication: editor.publication,
  };
}

function validationStatus(
  validation: AuthoringValidationView | null,
  currentRevision: number,
) {
  if (!validation) return '尚未校验';
  if (validation.status === 'queued') return '已排队';
  if (validation.status === 'running') return '正在执行';
  if (validation.status === 'failed') return '校验中断';
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? '提交时校验通过'
      : '提交时校验未通过';
  }
  return isAuthoringValidationStale(validation, currentRevision)
    ? '报告已过期'
    : validation.summary.gate === 'passed' ? '校验通过' : '校验未通过';
}

function canSubmitValidation(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): boolean {
  return isAuthoringValidationCurrent(validation, currentRevision)
    && validation?.status === 'completed'
    && validation.canSubmit;
}

function submissionReadinessDescription(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): string {
  if (!validation) return '请先校验，通过后即可提交审核。';
  if (validation.status === 'queued' || validation.status === 'running') {
    return '校验中，请稍候。';
  }
  if (validation.status === 'failed') {
    return '校验未完成，请重新校验。';
  }
  if (validation.purpose === 'submission_evidence') {
    return '已提交审核。';
  }
  if (isAuthoringValidationStale(validation, currentRevision)) {
    return '内容已修改，请重新校验。';
  }
  if (validation.summary.gate !== 'passed') {
    return '请修复下方问题后重新校验。';
  }
  return validation.canSubmit
    ? '校验通过，可以提交审核。'
    : '请重新校验后再提交。';
}

function releaseDescription(editor: WorkshopAuthoringEditorReadModelV1): string | null {
  if (editor.publication?.status === 'succeeded') return null;
  if (editor.publication?.status === 'failed') {
    return '发布失败，审核结果已保留。请联系审核员重试发布。';
  }
  if (editor.publication?.status === 'pending' || editor.publication?.status === 'running') return null;
  if (editor.rejection) return '此版本未通过审核，请按反馈创建新草稿。';
  if (editor.submission) return '已提交审核，审核期间无法编辑。';
  return null;
}

/* ---- 发布流水线(校验 → 审核 → 发布) ---- */
export type ReleasePipelineStepState = 'done' | 'current' | 'failed' | 'pending';

export interface ReleasePipelineStep {
  readonly id: 'validation' | 'review' | 'publish';
  readonly label: string;
  readonly state: ReleasePipelineStepState;
  readonly detail: string | null;
  readonly timestamp: string | null;
}

export interface ReleasePipelineInput {
  readonly validation: AuthoringValidationView | null;
  readonly currentRevision: number;
  readonly submission: WorkshopAuthoringEditorReadModelV1['submission'];
  readonly rejection: WorkshopAuthoringEditorReadModelV1['rejection'];
  readonly publication: WorkshopAuthoringEditorReadModelV1['publication'];
}

function validationStep(input: ReleasePipelineInput): ReleasePipelineStep {
  const { validation, currentRevision } = input;
  const base = {
    id: 'validation',
    label: '校验',
    detail: null,
    timestamp: null,
  } as const;
  if (!validation) return { ...base, state: 'pending' };
  if (validation.status === 'queued') return { ...base, state: 'current' };
  if (validation.status === 'running') return { ...base, state: 'current' };
  if (validation.status === 'failed') {
    return { ...base, state: 'failed' };
  }
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? { ...base, state: 'done' }
      : { ...base, state: 'failed' };
  }
  if (isAuthoringValidationStale(validation, currentRevision)) {
    return { ...base, state: 'current' };
  }
  return validation.summary.gate === 'passed'
    ? { ...base, state: 'done' }
    : { ...base, state: 'failed' };
}

function reviewStep(input: ReleasePipelineInput): ReleasePipelineStep {
  const base = { id: 'review', label: '审核', timestamp: null } as const;
  if (input.rejection) return { ...base, state: 'failed', detail: '已驳回，请按反馈修订' };
  if (input.publication) {
    return { ...base, state: 'done', detail: '审核已通过', timestamp: input.publication.createdAt };
  }
  if (input.submission) {
    return { ...base, state: 'current', detail: '提交于', timestamp: input.submission.submittedAt };
  }
  return { ...base, state: 'pending', detail: '等待提交' };
}

function publishStep(input: ReleasePipelineInput): ReleasePipelineStep {
  const base = { id: 'publish', label: '发布', timestamp: null } as const;
  const { publication } = input;
  if (!publication) return { ...base, state: 'pending', detail: '尚未开始' };
  if (publication.status === 'pending' || publication.status === 'running') {
    return { ...base, state: 'current', detail: '发布进行中', timestamp: publication.updatedAt };
  }
  if (publication.status === 'failed') {
    return { ...base, state: 'failed', detail: '发布失败', timestamp: publication.updatedAt };
  }
  return { ...base, state: 'done', detail: '已发布', timestamp: publication.updatedAt };
}

export function releasePipelineSteps(
  input: ReleasePipelineInput,
): readonly ReleasePipelineStep[] {
  return [validationStep(input), reviewStep(input), publishStep(input)];
}

/* 映射到 dashboard 流水线阶段;草稿校验进行中时按「正在校验」展示。 */
function releaseDashboardStage(
  stage: WorkshopAuthoringEditorReadModelV1['stage'],
  validation: AuthoringValidationView | null,
): WorkshopAuthoringDashboardStageV1 {
  if (isAuthoringValidationRunActive(validation)) {
    return 'validating';
  }
  return stage;
}

/** 校验/提交等发布操作的结果通知,展示在 controls 预留消息槽中。 */
type ReleaseNotice = Partial<WorkshopAuthoringFailureDetails> & Readonly<{
  tone: 'error' | 'success';
  text: string;
}>;

interface ReleaseCardProps {
  title: string;
  titleId: string;
  badge?: React.ReactNode;
  notice?: ReleaseNotice | null;
  danger?: boolean;
  className?: string;
  children: React.ReactNode;
}

function ReleaseCard({
  title,
  titleId,
  badge,
  notice,
  danger,
  className,
  children,
}: ReleaseCardProps) {
  const rootClassName = [
    'c-panel c-release-card',
    danger ? 'c-release-card--danger' : null,
    className,
  ].filter(Boolean).join(' ');

  return (
    <section
      aria-labelledby={titleId}
      className={rootClassName}
    >
      <div className="c-panel__head">
        <h3 className="c-panel__title" id={titleId}>{title}</h3>
        {notice !== undefined ? (
          <div className="c-release-card__feedback-anchor">
            <FeedbackStatus
              className="c-release-card__feedback"
              label="发布操作"
              message={notice?.text}
              tone={notice?.tone ?? 'error'}
            >
              {notice?.tone === 'error' ? (
                <WorkshopFailureDetails failureId={notice.failureId} code={notice.code} operation="authoring_release" />
              ) : null}
            </FeedbackStatus>
          </div>
        ) : null}
        {badge}
      </div>
      {children}
    </section>
  );
}

interface ReleaseActionRowProps {
  title?: string;
  description: React.ReactNode;
  actions: React.ReactNode;
}

function ReleaseActionRow({
  title,
  description,
  actions,
}: ReleaseActionRowProps) {
  return (
    <div className="c-release-card__row">
      <div className="c-release-card__copy">
        {title ? <strong>{title}</strong> : null}
        <p>{description}</p>
      </div>
      <div className="c-release-card__actions">
        {actions}
      </div>
    </div>
  );
}

export interface VersionSubmissionWorkspaceProps {
  editor: WorkshopAuthoringEditorReadModelV1;
}

export function VersionSubmissionWorkspace({
  editor: routeEditor,
}: VersionSubmissionWorkspaceProps) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const {
    applySubmittedDraft,
    editor: lifecycleEditor,
    refreshEditor,
    replaceEditor,
  } = useDraftEditorLifecycle();
  useLayoutEffect(() => {
    replaceEditor(routeEditor);
  }, [replaceEditor, routeEditor]);
  const currentRevision = useDraftCoordinatorSelector(
    (snapshot) => snapshot.revision,
  );
  const projectionRevision = useDraftCoordinatorSelector(draftProjectionRevision);
  const validationState = useAuthoringValidation();
  const adapter = useMemo(() => ({
    load: async () => {
      // Validation may change at the same Draft revision. Mutation recovery
      // must start a fresh read after the operation.
      const loaded = await refreshEditor(true);
      return { revision: loaded.draft.revision, value: releaseWorkflowValue(loaded) };
    },
    save: async (_value: ReleaseWorkflowValue, expectedRevision: number) => ({ revision: expectedRevision, changed: false }),
  }), [refreshEditor]);
  const releaseController = useDraftSection<ReleaseWorkflowValue>('release', {
    revision: routeEditor.draft.revision,
    value: releaseWorkflowValue(routeEditor),
  }, adapter);
  useDraftWebMcpStructuralAnchor('release');
  const editor = lifecycleEditor;
  const [pending, setPending] = useState<'validation' | 'submit' | 'delete' | 'next' | null>(null);
  const [notice, setNotice] = useState<ReleaseNotice | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const diffState = useDraftDiffProjection(
    editor.draft.draftId,
    projectionRevision,
  );
  const projectionSafe = projectionRevision !== null;
  const pollFailure = validationState.pollFailure;

  function revalidateAuthoringDashboard() {
    for (const key of workshopDataInvalidations.authoringPackageChanged()) {
      void mutate(key);
    }
  }

  async function validate() {
    setPending('validation');
    setNotice(null);
    try {
      await releaseController.structural(async (expectedRevision) => {
        const nextRun = await startValidation(editor.draft.draftId, expectedRevision);
        validationState.replaceValidationRun(nextRun);
        return { revision: nextRun.revision };
      });
      revalidateAuthoringDashboard();
    } catch (error) {
      setNotice({
        tone: 'error',
        ...getWorkshopAuthoringFailureDetails(error),
        text: presentWorkshopAuthoringFailure(error, '无法启动完整校验'),
      });
    } finally {
      setPending(null);
    }
  }

  async function submit() {
    setPending('submit');
    setNotice(null);
    try {
      await releaseController.structural(async (expectedRevision) => {
        const outcome = await submitDraft(editor.draft.draftId, expectedRevision);
        validationState.replaceValidationRun(outcome.validation);
        if (
          outcome.outcome === 'validation_failed'
          && outcome.validation.status === 'failed'
        ) {
          setNotice({ tone: 'error', text: '检查服务暂时未能完成校验，本次未提交审核。请稍后重新校验。', code: outcome.validation.failure.code });
        }
        if (outcome.outcome === 'submitted') {
          applySubmittedDraft(outcome);
          setNotice({ tone: 'success', text: '已提交审核，审核期间无法编辑。' });
        }
        return { revision: outcome.validation.revision };
      });
      revalidateAuthoringDashboard();
    } catch (error) {
      setNotice({
        tone: 'error',
        ...getWorkshopAuthoringFailureDetails(error),
        text: presentWorkshopAuthoringFailure(error, '无法提交审核'),
      });
    } finally {
      setPending(null);
    }
  }

  async function removePackage() {
    setPending('delete');
    setNotice(null);
    try {
      await deleteUnpublishedPackage(editor.package.packageRecordId);
      revalidateAuthoringDashboard();
      router.push(authoringDashboardPath);
    } catch (error) {
      setNotice({
        tone: 'error',
        ...getWorkshopAuthoringFailureDetails(error),
        text: presentWorkshopAuthoringFailure(error, '无法删除作品'),
      });
      setPending(null);
      setDeleteDialogOpen(false);
    }
  }

  async function nextVersion() {
    setPending('next');
    setNotice(null);
    try {
      await openReplayableCreatedDraft(
        `next-version:${editor.package.packageRecordId}`,
        (clientRequestId) => createNextVersionDraft(
          editor.package.packageRecordId,
          clientRequestId,
        ),
      );
    } catch (error) {
      setNotice({
        tone: 'error',
        ...getWorkshopAuthoringFailureDetails(error),
        text: presentWorkshopAuthoringFailure(error, '无法打开编辑器'),
      });
    } finally {
      setPending(null);
    }
  }

  const submitReady = canSubmitValidation(validationState.validation, currentRevision);
  const mutationLocked = editor.draft.frozen || pending !== null;
  const submissionLocked = mutationLocked
    || isAuthoringValidationRunActive(validationState.validation);
  const validationRunning = validationState.validation?.purpose === 'draft_gate'
    && validationState.validation.status === 'running';
  const hasFindings = validationState.findings.length > 0;
  const findingsError = validationState.loadError;
  const hasMoreFindings = validationState.nextOffset !== null;
  const showFindingsSection = hasFindings
    || findingsError !== null
    || hasMoreFindings;
  const showValidationDetails = Boolean(pollFailure)
    || showFindingsSection;
  const showPackageActions = editor.permissions.canCreateNextVersion
    || editor.permissions.canDeletePackage;
  const steps = releasePipelineSteps({
    validation: validationState.validation,
    currentRevision,
    submission: editor.submission,
    rejection: editor.rejection,
    publication: editor.publication,
  });
  const lastStep = steps[steps.length - 1];
  const releaseNote = releaseDescription(editor);
  const pipelineDetail = steps.find(
    (step) => (
      step.detail !== null
      && (step.state === 'current' || step.state === 'failed')
    ),
  ) ?? (lastStep?.state === 'done' ? lastStep : null);

  return (
    <div className="c-release">
      <header className="c-release__head">
        <div className="c-release__head-title">
          <h2 id="release-title">版本与提交</h2>
          <WorkshopHelpHint label="版本与提交">
            校验通过后可提交审核，审核期间无法编辑。版本差异只显示改动摘要，完整内容请在对应编辑区查看。
          </WorkshopHelpHint>
        </div>
        {releaseNote ? (
          <div className="c-release__head-meta">
            <p className="c-release__head-note" role="note">{releaseNote}</p>
          </div>
        ) : null}
      </header>

      <div className={`c-release__layout${showPackageActions ? '' : ' c-release__layout--solo'}`}>
        <ReleaseCard
          badge={<Badge variant="outline">{WORKFLOW_STATUS_COPY[editor.stage]}</Badge>}
          className="c-release-pipeline"
          title="发布进度"
          titleId="release-pipeline-title"
        >
          <div className="c-panel__body c-release-pipeline__body">
            <div className="c-release-pipeline__track">
              <DashboardStatusProgress
                stage={releaseDashboardStage(editor.stage, validationState.validation)}
              />
              {pipelineDetail ? (
                <p className="c-release-pipeline__detail" data-state={pipelineDetail.state}>
                  {pipelineDetail.detail}
                  {pipelineDetail.timestamp ? (
                    <>
                      {' '}
                      <time
                        dateTime={pipelineDetail.timestamp}
                        title={formatAbsoluteTime(pipelineDetail.timestamp)}
                      >
                        {formatRelativeTime(pipelineDetail.timestamp)}
                      </time>
                    </>
                  ) : null}
                </p>
              ) : null}
              {editor.publication?.failure ? (
                <p className="c-ed-note c-ed-note--warning c-release-pipeline__failure" role="alert">
                  {editor.publication.failure.safeMessage}
                </p>
              ) : null}
            </div>
            <dl className="c-release-facts">
              <div className="c-release-facts__row">
                <dt>草稿内容</dt>
                <dd>
                  <span className="c-release-facts__meta">
                    {editor.contentSummary.entryCount} 条目 · {editor.contentSummary.assetCount} 图片 · {editor.contentSummary.styleCount} CSS
                  </span>
                </dd>
              </div>
              <div className="c-release-facts__row">
                <dt>对比版本</dt>
                <dd>
                  <strong>{editor.baseRelease?.version ?? '首次发布'}</strong>
                </dd>
              </div>
              <div className="c-release-facts__row">
                <dt>最新正式版本</dt>
                <dd>
                  <strong>{editor.latestRelease?.version ?? '尚未发布'}</strong>
                  {editor.latestRelease ? (
                    <span className="c-release-facts__meta">
                      发布于{' '}
                      <time
                        dateTime={editor.latestRelease.publishedAt}
                        title={formatAbsoluteTime(editor.latestRelease.publishedAt)}
                      >
                        {formatRelativeTime(editor.latestRelease.publishedAt)}
                      </time>
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
          </div>
        </ReleaseCard>

        <div className="c-release__main">
          {editor.rejection ? (
            <section aria-labelledby="release-rejection-title" className="c-release-rejection">
              <div className="c-release-rejection__head">
                <Badge variant="destructive">人工审核</Badge>
                <h3 className="c-release-rejection__title" id="release-rejection-title">驳回反馈</h3>
              </div>
              <p className="c-release-rejection__reason">{editor.rejection.reason}</p>
              {editor.rejection.feedback.length > 0 ? (
                <ul className="c-release-rejection__list">
                  {editor.rejection.feedback.map((feedback) => (
                    <li
                      className="c-release-rejection__item"
                      data-feedback-code={feedback.code}
                      key={feedback.feedbackId}
                    >
                      <p className="c-release-rejection__message">{feedback.message}</p>
                      <div className="c-release-rejection__meta">
                        <WorkshopNavigationLink href={validationLocatorPath(editor.draft.draftId, feedback.locator)}>
                          前往{locatorLinkLabel(feedback.locator)}
                        </WorkshopNavigationLink>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <ReleaseCard
            badge={(
              <Badge variant={submitReady ? 'default' : 'outline'}>
                {validationStatus(validationState.validation, currentRevision)}
              </Badge>
            )}
            className="c-release-validation"
            notice={notice}
            title="完整校验"
            titleId="release-validation-title"
          >
            <ReleaseActionRow
              actions={(
                <>
                  <Button
                    className="c-action-button"
                    aria-busy={pending === 'validation' || validationRunning}
                    title={pending === 'validation' || validationRunning ? '正在校验…' : undefined}
                    disabled={!editor.permissions.canValidate || mutationLocked || validationRunning}
                    onClick={() => void validate()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <span>{validationState.validation?.status === 'queued' ? '重试启动' : '开始校验'}</span>
                    {pending === 'validation' || validationRunning ? <LoadingIcon className="c-action-button__pending" /> : null}
                  </Button>
                  <Button
                    className="c-action-button"
                    aria-busy={pending === 'submit'}
                    title={pending === 'submit' ? '正在提交…' : undefined}
                    disabled={!editor.permissions.canSubmit || submissionLocked || !submitReady}
                    onClick={() => void submit()}
                    size="sm"
                    type="button"
                  >
                    <span>提交审核</span>
                    {pending === 'submit' ? <LoadingIcon className="c-action-button__pending" /> : null}
                  </Button>
                </>
              )}
              description={submissionReadinessDescription(
                validationState.validation,
                currentRevision,
              )}
            />
            {showValidationDetails ? (
              <div className="c-panel__body c-release-validation__body">
                {pollFailure ? (
                  <div className="c-ed-note c-ed-note--warning c-release-validation__poll" role="alert">
                    <span>连续多次无法刷新校验状态：{pollFailure}</span>
                    <button
                      className="c-release-validation__retry"
                      onClick={validationState.retryPoll}
                      type="button"
                    >
                      重试
                    </button>
                  </div>
                ) : null}
                {showFindingsSection ? (
                  <div className="c-release-validation__findings">
                    {hasFindings ? (
                      <ul className="c-ed-issues__list">
                        {validationState.findings.map((finding, index) => (
                          <li
                            className="c-ed-issues__item"
                            data-issue-code={`${finding.ruleId} · ${finding.code}`}
                            key={`${finding.ruleId}:${finding.code}:${index}`}
                          >
                            <div className="c-ed-issues__meta">
                              <Badge variant={finding.severity === 'error' ? 'destructive' : 'outline'}>
                                {SEVERITY_COPY[finding.severity]}
                              </Badge>
                            </div>
                            <p className="c-ed-issues__message">
                              {validationFindingMessage(finding)}
                            </p>
                            <WorkshopNavigationLink
                              className="c-ed-issues__link"
                              href={validationLocatorPath(editor.draft.draftId, finding.locator)}
                            >
                              前往{locatorLinkLabel(finding.locator)}
                            </WorkshopNavigationLink>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {findingsError ? (
                      <p className="c-release-error" role="alert">{findingsError}</p>
                    ) : null}
                    {hasMoreFindings ? (
                      <LoadMoreFindingsButton
                        displayed={validationState.findings.length}
                        total={validationState.totalFindings}
                        pending={validationState.loadingMore}
                        onLoad={() => void validationState.loadMoreFindings()}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </ReleaseCard>
        </div>

        {showPackageActions ? (
          <div className="c-release__aside">
            {editor.permissions.canCreateNextVersion ? (
              <ReleaseCard title="作品操作" titleId="release-package-actions-title">
                <div className="c-release-card__list">
                  <ReleaseActionRow
                    actions={(
                      <Button
                        disabled={pending !== null}
                        onClick={() => void nextVersion()}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {pending === 'next' ? '正在打开…' : '编辑'}
                      </Button>
                    )}
                    description="基于最新发布版本创建草稿。"
                    title="编辑作品"
                  />
                </div>
              </ReleaseCard>
            ) : null}
            {editor.permissions.canDeletePackage ? (
              <ReleaseCard danger title="危险操作" titleId="release-danger-title">
                <div className="c-release-card__list">
                  <ReleaseActionRow
                    actions={(
                      <Button
                        aria-label="删除作品"
                        disabled={pending !== null}
                        onClick={() => setDeleteDialogOpen(true)}
                        size="sm"
                        type="button"
                        variant="destructive"
                      >
                        <Trash2 aria-hidden="true" data-icon="inline-start" />
                        删除作品
                      </Button>
                    )}
                    description="删除后无法恢复。"
                    title="删除作品"
                  />
                </div>
              </ReleaseCard>
            ) : null}
          </div>
        ) : null}

        <ReleaseCard
          className="c-release-diff"
          title="版本差异"
          titleId="release-diff-title"
        >
          <div className="c-panel__body c-release-diff__body">
            <div className="c-release-diff__content">
              {!projectionSafe ? (
                <p className="c-ed-note">
                  保存后即可查看最新差异。
                </p>
              ) : diffState.data ? (
                <ReviewDiffCompact diff={diffState.data.diff} />
              ) : diffState.isLoading ? (
                <p className="c-ed-note">正在生成版本差异…</p>
              ) : (
                <p className="c-ed-note c-ed-note--warning">
                  {diffState.error instanceof WorkshopDataError
                    && (diffState.error.status === 404 || diffState.error.status === 422)
                    ? '暂时无法生成差异，请检查草稿内容。'
                    : presentWorkshopAuthoringFailure(
                        diffState.error,
                        '暂时无法生成版本差异。',
                      )}
                </p>
              )}
            </div>
          </div>
        </ReleaseCard>
      </div>

      <ConfirmDialog
        busy={pending === 'delete'}
        confirmLabel={pending === 'delete' ? '正在删除…' : '永久删除'}
        description="仅可删除从未发布的内容；删除后无法恢复。"
        destructive
        onConfirm={() => void removePackage()}
        onOpenChange={setDeleteDialogOpen}
        open={deleteDialogOpen}
        title="删除作品"
      />
    </div>
  );
}
