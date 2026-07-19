'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type {
  WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain';

import {
  createNextVersionDraft,
  deleteUnpublishedPackage,
  getEditorShell,
  getValidationRun,
  startValidation,
  submitDraft,
} from '../../api';
import { authoringDashboardPath, draftEditorPath, validationLocatorPath } from '../../routes';
import { useDraftCoordinatorSnapshot, useDraftSection } from '../../state';
import { useAuthoringValidation } from '../AuthoringIssues';
import {
  isAuthoringValidationCurrent,
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from '../authoring-validation-state';

const SEVERITY_COPY = { error: '错误', warning: '警告', info: '提示' } as const;

type ReleaseWorkflowValue = Pick<
  WorkshopAuthoringEditorReadModelV1,
  'workflowStatus' | 'validation' | 'submission' | 'rejection' | 'publication'
> & Readonly<{ frozen: boolean }>;

function releaseWorkflowValue(editor: WorkshopAuthoringEditorReadModelV1): ReleaseWorkflowValue {
  return {
    workflowStatus: editor.workflowStatus,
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
  if (validation.status === 'failed') return '基础设施失败';
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? '提交校验证据通过'
      : '提交校验证据未通过';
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

function releaseDescription(editor: WorkshopAuthoringEditorReadModelV1): string {
  if (editor.publication?.status === 'succeeded') return '正式版本已经发布。';
  if (editor.publication?.status === 'failed') return '发布构建发生技术故障，原审核结论仍然有效。';
  if (editor.publication?.status === 'pending' || editor.publication?.status === 'running') return '审核已通过，正式发布正在后台执行。';
  if (editor.rejection) return '审核员已驳回此版本；请根据反馈创建修订草稿。';
  if (editor.submission) return '不可变 submission 已进入审核，当前草稿只读。';
  return '完整校验通过后，提交会冻结当前 revision 与报告。';
}

export interface VersionSubmissionWorkspaceProps {
  diffContent: ReactNode;
  editor: WorkshopAuthoringEditorReadModelV1;
}

export function VersionSubmissionWorkspace({ diffContent, editor }: VersionSubmissionWorkspaceProps) {
  const router = useRouter();
  const coordinator = useDraftCoordinatorSnapshot();
  const validationState = useAuthoringValidation();
  const { replaceValidationRun } = validationState;
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getEditorShell(editor.draft.draftId);
      return { revision: loaded.draft.revision, value: releaseWorkflowValue(loaded) };
    },
    save: async (_value: ReleaseWorkflowValue, expectedRevision: number) => ({ revision: expectedRevision, changed: false }),
  }), [editor.draft.draftId]);
  const releaseController = useDraftSection<ReleaseWorkflowValue>('release', {
    revision: editor.draft.revision,
    value: releaseWorkflowValue(editor),
  }, adapter);
  const [pending, setPending] = useState<'validation' | 'submit' | 'delete' | 'next' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const pollingRunId = validationState.validation?.purpose === 'draft_gate'
    && (
      validationState.validation.status === 'queued'
      || validationState.validation.status === 'running'
    )
    ? validationState.validation.validationRunId
    : null;

  useEffect(() => {
    if (!pollingRunId) return undefined;
    let active = true;
    let timeout: number | undefined;
    const poll = () => {
      timeout = window.setTimeout(() => {
        void getValidationRun(pollingRunId).then((next) => {
          if (!active) return;
          replaceValidationRun(next);
          setMessage(null);
          if (next.status === 'queued' || next.status === 'running') {
            poll();
          }
        }).catch((error: unknown) => {
          if (!active) return;
          setMessage(error instanceof Error ? error.message : '无法刷新校验状态');
          poll();
        });
      }, 1_500);
    };
    poll();
    return () => {
      active = false;
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [pollingRunId, replaceValidationRun]);

  async function validate() {
    setPending('validation');
    setMessage(null);
    try {
      await releaseController.structural(async (expectedRevision) => {
        const nextRun = await startValidation(editor.draft.draftId, expectedRevision);
        validationState.replaceValidationRun(nextRun);
        return { revision: nextRun.revision };
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法启动完整校验');
    } finally {
      setPending(null);
    }
  }

  async function submit() {
    setPending('submit');
    setMessage(null);
    try {
      await releaseController.structural(async (expectedRevision) => {
        const outcome = await submitDraft(editor.draft.draftId, expectedRevision);
        validationState.replaceValidationRun(outcome.validation);
        if (
          outcome.outcome === 'validation_failed'
          && outcome.validation.status === 'failed'
        ) {
          setMessage(outcome.validation.failure.message);
        }
        if (outcome.outcome === 'submitted') {
          setMessage('已创建不可变 submission，正在进入审核。');
          router.refresh();
        }
        return { revision: outcome.validation.revision };
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法提交审核');
    } finally {
      setPending(null);
    }
  }

  async function removePackage() {
    if (!window.confirm('永久删除这份从未发布的 package？此操作会释放 slug，且无法恢复。')) return;
    setPending('delete');
    try {
      await deleteUnpublishedPackage(editor.package.packageRecordId);
      router.push(authoringDashboardPath);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法删除 package');
      setPending(null);
    }
  }

  async function nextVersion() {
    setPending('next');
    try {
      const created = await createNextVersionDraft(editor.package.packageRecordId);
      router.push(draftEditorPath(created.draftId, 'basic'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法创建下一版本');
      setPending(null);
    }
  }

  const submitReady = canSubmitValidation(validationState.validation, coordinator.revision);

  return (
    <section className="c-editor-panel" aria-labelledby="release-title">
      <div className="c-editor-panel__heading">
        <div><p>区域 6 / 6</p><h2 id="release-title">版本与提交</h2><span>{releaseDescription(editor)}</span></div>
      </div>

      <div className="l-release-summary">
        <section className="c-release-card"><p>当前草稿</p><strong>revision {coordinator.revision}</strong><span>{editor.contentSummary.entryCount} 条目 · {editor.contentSummary.assetCount} 图片 · {editor.contentSummary.styleCount} CSS</span></section>
        <section className="c-release-card"><p>比较基线</p><strong>{editor.baseRelease?.version ?? '首次发布'}</strong><span>{editor.baseRelease ? '稳定身份将与此正式版本匹配' : '没有上一正式版本'}</span></section>
        <section className="c-release-card"><p>最新正式版本</p><strong>{editor.latestRelease?.version ?? '尚未发布'}</strong><span>{editor.latestRelease?.publishedAt ? new Date(editor.latestRelease.publishedAt).toLocaleString('zh-CN') : '公开目录中还没有此 package'}</span></section>
      </div>

      <section className="c-release-diff" aria-labelledby="release-diff-title">
        <div><h3 id="release-diff-title">版本差异</h3><Badge variant="outline">服务端权威投影</Badge></div>
        <p>与审核页共用同一份服务端结果；条目和资源按稳定身份匹配，长文本只展示行数与字节数元数据，正文请进入对应编辑分区核对。</p>
        <div className="c-release-diff__content">{diffContent}</div>
      </section>

      <section className="c-validation-panel" aria-labelledby="validation-title">
        <div className="c-validation-panel__heading">
          <div><h3 id="validation-title">完整校验</h3><p>自动保存不运行 ruleset；只有下面的明确操作会冻结快照并校验。</p></div>
          <Badge variant={submitReady ? 'default' : 'outline'}>{validationStatus(validationState.validation, coordinator.revision)}</Badge>
        </div>
        <div className="c-validation-panel__actions">
          <Button type="button" variant="outline" disabled={!editor.permissions.canValidate || pending !== null} onClick={() => void validate()}>{pending === 'validation' ? '正在校验…' : '完整校验'}</Button>
          <Button type="button" disabled={!editor.permissions.canSubmit || pending !== null} onClick={() => void submit()}>{pending === 'submit' ? '正在提交…' : '提交审核'}</Button>
        </div>
        {isAuthoringValidationStale(validationState.validation, coordinator.revision) ? <p className="c-inline-message c-inline-message--warning">这份报告已过期，不能用于提交；请针对当前 revision、规则与 Registry 重新校验。</p> : null}
        {message ? <p className="c-inline-message c-inline-message--error" role="alert">{message}</p> : null}
        <div className="c-validation-findings">
          {validationState.findings.length === 0 ? <p>没有可展示的问题。</p> : (
            <ol>
              {validationState.findings.map((finding, index) => (
                <li key={`${finding.ruleId}:${finding.code}:${index}`} data-severity={finding.severity}>
                  <Badge variant={finding.severity === 'error' ? 'destructive' : 'outline'}>{SEVERITY_COPY[finding.severity]}</Badge>
                  <div><strong>{finding.message}</strong><span>{finding.ruleId} · {finding.code}</span></div>
                  <a href={validationLocatorPath(editor.draft.draftId, finding.locator)}>前往修复</a>
                </li>
              ))}
            </ol>
          )}
          {validationState.nextOffset !== null ? <Button type="button" size="sm" variant="ghost" disabled={validationState.loadingMore} onClick={() => void validationState.loadMoreFindings()}>{validationState.loadingMore ? '正在载入…' : '载入更多问题'}</Button> : null}
        </div>
      </section>

      {editor.rejection ? (
        <section className="c-review-feedback" aria-labelledby="rejection-title">
          <div><Badge variant="destructive">人工审核</Badge><h3 id="rejection-title">驳回反馈</h3></div>
          <p>{editor.rejection.reason}</p>
          <ol>{editor.rejection.feedback.map((feedback) => <li key={feedback.feedbackId}><span>{feedback.message}</span><a href={validationLocatorPath(editor.draft.draftId, feedback.locator)}>前往对应位置</a></li>)}</ol>
        </section>
      ) : null}

      {editor.submission || editor.publication ? (
        <section className="c-workflow-timeline" aria-labelledby="workflow-title">
          <h3 id="workflow-title">工作流状态</h3>
          <ol>
            <li data-current={!editor.publication}><strong>提交审核</strong><span>{editor.submission?.submittedAt ?? '等待提交'}</span></li>
            <li data-current={editor.workflowStatus === 'approved'}><strong>审核决定</strong><span>{editor.rejection ? '已驳回' : editor.publication ? '已批准' : '审核中'}</span></li>
            <li data-current={editor.publication?.status === 'pending' || editor.publication?.status === 'running'}><strong>发布构建</strong><span>{editor.publication?.status ?? '尚未开始'}</span></li>
          </ol>
          {editor.publication?.failure ? <p className="c-inline-message c-inline-message--error">{editor.publication.failure.safeMessage}</p> : null}
        </section>
      ) : null}

      <section className="c-danger-zone" aria-labelledby="package-actions-title">
        <div><h3 id="package-actions-title">Package 操作</h3><p>删除只适用于从未正式发布的 package；下一版本始终从最新正式快照完整继承。</p></div>
        <div>
          {editor.permissions.canCreateNextVersion ? <Button type="button" variant="outline" disabled={pending !== null} onClick={() => void nextVersion()}>{pending === 'next' ? '正在创建…' : '创建下一版本'}</Button> : null}
          {editor.permissions.canDeletePackage ? <Button type="button" variant="destructive" disabled={pending !== null} onClick={() => void removePackage()}>{pending === 'delete' ? '正在删除…' : '永久删除未发布 package'}</Button> : null}
        </div>
      </section>
    </section>
  );
}
