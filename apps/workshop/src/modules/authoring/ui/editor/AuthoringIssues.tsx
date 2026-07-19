'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';
import type { ValidationFindingV1, ValidationLocatorV1 } from '@/modules/content/domain';
import type { WorkshopAuthorValidationRunTransportV1 } from '@/modules/validation/domain';

import { getValidationFindings } from '../api';
import { draftEditorPath, validationLocatorPath } from '../routes';
import { useDraftCoordinatorSnapshot } from '../state';
import {
  authoringValidationFromRun,
  authoringValidationStaleReasons,
  isAuthoringValidationCurrent,
  isAuthoringValidationStale,
  validationViewFromEditor,
  type AuthoringValidationView,
} from './authoring-validation-state';

const SEVERITY_COPY = { error: '错误', warning: '警告', info: '提示' } as const;
const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;
const STALE_REASON_COPY = {
  revision_changed: '草稿 revision 已变化',
  ruleset_changed: '规则集已更新',
  catalog_changed: 'Registry 已变化',
  workflow_not_editable: '工作流已不再可编辑',
} as const;

type AuthoringIssue = Readonly<{
  id: string;
  source: 'validation' | 'review';
  severity: keyof typeof SEVERITY_COPY;
  message: string;
  code: string;
  locator: ValidationLocatorV1;
  currentForFields: boolean;
}>;

type AuthoringIssuesContextValue = Readonly<{
  issues: readonly AuthoringIssue[];
  validation: AuthoringValidationView | null;
  findings: readonly ValidationFindingV1[];
  nextOffset: number | null;
  totalFindings: number;
  loadingMore: boolean;
  replaceValidationRun: (run: WorkshopAuthorValidationRunTransportV1) => void;
  loadMoreFindings: () => Promise<void>;
}>;

const AuthoringIssuesContext = createContext<AuthoringIssuesContextValue | null>(null);

function validationStatus(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): string {
  if (!validation) return '尚未运行完整校验';
  if (validation.purpose === 'submission_evidence') return '不可变的提交校验证据';
  if (validation.status === 'queued') return '完整校验已排队';
  if (validation.status === 'running') return '正在运行完整校验';
  if (validation.status === 'failed') return `校验未完成：${validation.failure.message}`;
  if (isAuthoringValidationStale(validation, currentRevision)) return '完整校验报告已过期';
  return validation.summary.gate === 'passed' ? '当前完整校验已通过' : '当前完整校验未通过';
}

function locatorMatches(
  locator: ValidationLocatorV1,
  query: Readonly<{
    area: ValidationLocatorV1['area'] | readonly ValidationLocatorV1['area'][];
    pointer?: string;
    entryId?: string;
    assetId?: string;
    stylePath?: string;
  }>,
): boolean {
  const areas = Array.isArray(query.area) ? query.area : [query.area];
  if (!areas.includes(locator.area)) return false;
  if (query.pointer !== undefined && (!('pointer' in locator) || locator.pointer !== query.pointer)) {
    return false;
  }
  if (query.entryId !== undefined) {
    return locator.target.kind === 'entry' && locator.target.entryId === query.entryId;
  }
  if (query.assetId !== undefined) {
    return locator.target.kind === 'asset' && locator.target.assetId === query.assetId;
  }
  if (query.stylePath !== undefined) {
    return locator.target.kind === 'file' && locator.target.path === query.stylePath;
  }
  return true;
}

export function useAuthoringFieldIssues(query: Parameters<typeof locatorMatches>[1]) {
  const context = useContext(AuthoringIssuesContext);
  if (!context) throw new Error('useAuthoringFieldIssues requires AuthoringIssuesProvider');
  const { issues } = context;
  return issues.filter((issue) => issue.currentForFields && locatorMatches(issue.locator, query));
}

export function useAuthoringValidation(): AuthoringIssuesContextValue {
  const context = useContext(AuthoringIssuesContext);
  if (!context) throw new Error('useAuthoringValidation requires AuthoringIssuesProvider');
  return context;
}

export interface AuthoringIssuesProviderProps extends PropsWithChildren {
  editor: WorkshopAuthoringEditorReadModelV1;
  initialFindings: WorkshopAuthoringValidationFindingsPageV1 | null;
}

export function AuthoringIssuesProvider({
  children,
  editor,
  initialFindings,
}: AuthoringIssuesProviderProps) {
  const coordinator = useDraftCoordinatorSnapshot();
  const [validation, setValidation] = useState(() => validationViewFromEditor(editor.validation));
  const matchingInitialFindings = initialFindings?.validationRunId
    === editor.validation?.validationRunId
    ? initialFindings
    : null;
  const [findings, setFindings] = useState<readonly ValidationFindingV1[]>(
    matchingInitialFindings?.findings ?? [],
  );
  const [findingsValidationRunId, setFindingsValidationRunId] = useState<string | null>(
    matchingInitialFindings?.validationRunId ?? null,
  );
  const [nextOffset, setNextOffset] = useState(
    matchingInitialFindings?.nextOffset ?? null,
  );
  const [totalFindings, setTotalFindings] = useState(
    matchingInitialFindings?.total ?? 0,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const findingsRequest = useRef({ generation: 0, inFlight: false });
  const validationRunId = validation?.validationRunId;
  const validationCurrent = isAuthoringValidationCurrent(validation, coordinator.revision)
    && (findings.length === 0 || findingsValidationRunId === validationRunId);
  const issues = useMemo<readonly AuthoringIssue[]>(() => [
    ...findings.map((finding, index) => ({
      id: `validation:${validationRunId ?? 'unknown'}:${finding.ruleId}:${finding.code}:${index}`,
      source: 'validation' as const,
      severity: finding.severity,
      message: finding.message,
      code: `${finding.ruleId} · ${finding.code}`,
      locator: finding.locator,
      currentForFields: validationCurrent,
    })),
    ...(editor.rejection?.feedback.map((feedback) => ({
      id: `review:${feedback.feedbackId}`,
      source: 'review' as const,
      severity: 'error' as const,
      message: feedback.message,
      code: feedback.code,
      locator: feedback.locator,
      currentForFields: true,
    })) ?? []),
  ].sort((left, right) => SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity]), [
    editor.rejection?.feedback,
    findings,
    validationRunId,
    validationCurrent,
  ]);

  const replaceValidationRun = useCallback((run: WorkshopAuthorValidationRunTransportV1) => {
    const result = authoringValidationFromRun(run);
    const generation = findingsRequest.current.generation + 1;
    findingsRequest.current = { generation, inFlight: false };
    setValidation(result.validation);
    setFindings([]);
    setFindingsValidationRunId(run.validationRunId);
    setNextOffset(run.status === 'completed' ? 0 : null);
    setTotalFindings(run.status === 'completed'
      ? run.summary.errorCount + run.summary.warningCount + run.summary.infoCount
      : 0);
    setLoadingMore(false);
    setLoadError(null);

    if (run.status !== 'completed') return;
    findingsRequest.current.inFlight = true;
    setLoadingMore(true);
    void getValidationFindings(editor.draft.draftId, 0).then((page) => {
      if (findingsRequest.current.generation !== generation) return;
      if (page.validationRunId !== run.validationRunId) {
        setLoadError('校验报告已变化，请刷新页面后查看最新问题。');
        return;
      }
      setFindings(page.findings);
      setFindingsValidationRunId(page.validationRunId);
      setNextOffset(page.nextOffset);
      setTotalFindings(page.total);
    }).catch((error: unknown) => {
      if (findingsRequest.current.generation !== generation) return;
      setLoadError(error instanceof Error ? error.message : '无法载入校验问题');
    }).finally(() => {
      if (findingsRequest.current.generation !== generation) return;
      findingsRequest.current.inFlight = false;
      setLoadingMore(false);
    });
  }, [editor.draft.draftId]);

  const loadMoreFindings = useCallback(async () => {
    if (
      nextOffset === null
      || !validationRunId
      || findingsRequest.current.inFlight
    ) return;
    const generation = findingsRequest.current.generation;
    findingsRequest.current.inFlight = true;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const page = await getValidationFindings(editor.draft.draftId, nextOffset);
      if (findingsRequest.current.generation !== generation) return;
      if (page.validationRunId !== validationRunId) {
        setLoadError('校验报告已变化，请刷新页面后查看最新问题。');
        return;
      }
      setFindings((current) => [...current, ...page.findings]);
      setFindingsValidationRunId(page.validationRunId);
      setNextOffset(page.nextOffset);
      setTotalFindings(page.total);
    } catch (error) {
      if (findingsRequest.current.generation !== generation) return;
      setLoadError(error instanceof Error ? error.message : '无法载入更多问题');
    } finally {
      if (findingsRequest.current.generation === generation) {
        findingsRequest.current.inFlight = false;
        setLoadingMore(false);
      }
    }
  }, [editor.draft.draftId, nextOffset, validationRunId]);

  const validationCounts = validation?.status === 'completed'
    ? {
        error: validation.summary.errorCount,
        warning: validation.summary.warningCount,
        info: validation.summary.infoCount,
      }
    : { error: 0, warning: 0, info: 0 };
  const severityCounts = {
    ...validationCounts,
    error: validationCounts.error + (editor.rejection?.feedback.length ?? 0),
  };
  const staleReasons = authoringValidationStaleReasons(validation, coordinator.revision);
  const validationStale = isAuthoringValidationStale(validation, coordinator.revision);
  const contextValue = useMemo<AuthoringIssuesContextValue>(() => ({
    issues,
    validation,
    findings,
    nextOffset,
    totalFindings,
    loadingMore,
    replaceValidationRun,
    loadMoreFindings,
  }), [
    findings,
    issues,
    loadMoreFindings,
    loadingMore,
    nextOffset,
    replaceValidationRun,
    totalFindings,
    validation,
  ]);

  return (
    <AuthoringIssuesContext.Provider value={contextValue}>
      <section className="c-authoring-issues" aria-labelledby="authoring-issues-title">
        <div className="c-authoring-issues__heading">
          <div>
            <p>统一问题清单</p>
            <h2 id="authoring-issues-title">校验与审核反馈</h2>
            <span>{validationStatus(validation, coordinator.revision)}</span>
          </div>
          <div className="c-authoring-issues__summary" aria-label="问题严重级别汇总">
            <Badge variant={severityCounts.error > 0 ? 'destructive' : 'outline'}>错误 {severityCounts.error}</Badge>
            <Badge variant="outline">警告 {severityCounts.warning}</Badge>
            <Badge variant="outline">提示 {severityCounts.info}</Badge>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={expanded}
              aria-controls="authoring-issues-list"
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? '收起' : '展开'}
            </Button>
          </div>
        </div>
        {validation?.purpose === 'draft_gate' && validationStale ? (
          <p className="c-authoring-issues__stale" role="status">
            这份报告已过期，仅供追溯，不会关联到当前字段，也不能用于提交。
            {staleReasons.length > 0 ? ` 原因：${staleReasons.map((reason) => STALE_REASON_COPY[reason]).join('、')}。` : ''}
          </p>
        ) : null}
        {editor.rejection ? (
          <p className="c-authoring-issues__rejection">
            <strong>人工审核驳回：</strong>{editor.rejection.reason}
          </p>
        ) : null}
        {expanded ? (
          <div id="authoring-issues-list" className="c-authoring-issues__body">
            {issues.length === 0 ? (
              <p className="c-authoring-issues__empty" role={loadingMore ? 'status' : undefined}>
                {loadingMore
                  ? '正在载入当前校验的问题…'
                  : '当前没有可展示的权威问题。普通字段提示只会在操作字段后出现，不会创建完整校验。'}
              </p>
            ) : (
              (['error', 'warning', 'info'] as const).map((severity) => {
                const group = issues.filter((issue) => issue.severity === severity);
                return group.length > 0 ? (
                  <section key={severity} className="c-authoring-issues__group" data-severity={severity}>
                    <h3>{SEVERITY_COPY[severity]} <span>{group.length}</span></h3>
                    <ol>
                      {group.map((issue) => (
                        <li key={issue.id} data-severity={issue.severity}>
                          <div className="c-authoring-issues__labels">
                            <Badge variant={issue.severity === 'error' ? 'destructive' : 'outline'}>
                              {SEVERITY_COPY[issue.severity]}
                            </Badge>
                            <Badge variant="outline">{issue.source === 'review' ? '人工审核' : '完整校验'}</Badge>
                          </div>
                          <div>
                            <strong>{issue.message}</strong>
                            <span>
                              {issue.code}
                              {!issue.currentForFields && issue.source === 'validation' ? ' · 已过期' : ''}
                              {issue.source === 'validation' && validation?.purpose === 'submission_evidence'
                                ? ' · 提交校验证据'
                                : ''}
                            </span>
                          </div>
                          <Link href={validationLocatorPath(editor.draft.draftId, issue.locator)}>前往对应位置</Link>
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null;
              })
            )}
            {loadError ? <p className="c-inline-message c-inline-message--error" role="alert">{loadError}</p> : null}
            {nextOffset !== null ? (
              <Button type="button" size="sm" variant="outline" disabled={loadingMore} onClick={() => void loadMoreFindings()}>
                {loadingMore ? '正在载入…' : `载入其余问题（已显示 ${findings.length} / ${totalFindings}）`}
              </Button>
            ) : null}
            {validation?.status === 'completed' && findings.length === 0 && !loadingMore ? (
              <Link className="c-authoring-issues__release-link" href={draftEditorPath(editor.draft.draftId, 'release')}>
                在“版本与提交”查看完整校验详情
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>
      {children}
    </AuthoringIssuesContext.Provider>
  );
}
