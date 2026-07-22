'use client';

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
import { useDraftCoordinatorSnapshot } from '../state';
import {
  authoringValidationFromRun,
  isAuthoringValidationCurrent,
  validationViewFromEditor,
  type AuthoringValidationView,
} from './authoring-validation-state';
import { validationFindingMessage } from './issue-presentation';

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

export type AuthoringIssue = Readonly<{
  id: string;
  source: 'validation' | 'review';
  severity: keyof typeof SEVERITY_ORDER;
  message: string;
  code: string;
  locator: ValidationLocatorV1;
  currentForFields: boolean;
}>;

export type AuthoringIssuesContextValue = Readonly<{
  issues: readonly AuthoringIssue[];
  validation: AuthoringValidationView | null;
  findings: readonly ValidationFindingV1[];
  nextOffset: number | null;
  totalFindings: number;
  loadingMore: boolean;
  loadError: string | null;
  replaceValidationRun: (run: WorkshopAuthorValidationRunTransportV1) => void;
  loadMoreFindings: () => Promise<void>;
}>;

const AuthoringIssuesContext = createContext<AuthoringIssuesContextValue | null>(null);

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

/**
 * Owns the unified issue list (validation findings + review feedback) for the
 * draft editor. Rendering lives in AuthoringIssuesDrawer; workspaces consume
 * the context through useAuthoringFieldIssues / useAuthoringValidation.
 */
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
  const findingsRequest = useRef({ generation: 0, inFlight: false });
  const validationRunId = validation?.validationRunId;
  const validationCurrent = isAuthoringValidationCurrent(validation, coordinator.revision)
    && (findings.length === 0 || findingsValidationRunId === validationRunId);
  const issues = useMemo<readonly AuthoringIssue[]>(() => [
    ...findings.map((finding, index) => ({
      id: `validation:${validationRunId ?? 'unknown'}:${finding.ruleId}:${finding.code}:${index}`,
      source: 'validation' as const,
      severity: finding.severity,
      message: validationFindingMessage(finding),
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

  const contextValue = useMemo<AuthoringIssuesContextValue>(() => ({
    issues,
    validation,
    findings,
    nextOffset,
    totalFindings,
    loadingMore,
    loadError,
    replaceValidationRun,
    loadMoreFindings,
  }), [
    findings,
    issues,
    loadError,
    loadMoreFindings,
    loadingMore,
    nextOffset,
    replaceValidationRun,
    totalFindings,
    validation,
  ]);

  return (
    <AuthoringIssuesContext.Provider value={contextValue}>
      {children}
    </AuthoringIssuesContext.Provider>
  );
}
