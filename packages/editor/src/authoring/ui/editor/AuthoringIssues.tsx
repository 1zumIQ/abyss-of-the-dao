'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import useSWRInfinite from 'swr/infinite';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@daoyuan/editor/authoring/domain';
import type { ValidationFindingV1, ValidationLocatorV1 } from '@daoyuan/rules/findings';
import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';
import { shouldWithdrawWorkshopData, workshopDataMismatch, type WorkshopDataError } from '@daoyuan/workshop-client/data';

import { getValidationFindings } from '../api/validation-findings';
import { authoring, presentWorkshopAuthoringFailure } from '../api/request';
import { workshopAuthoringFailureDetails } from '../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useDraftCommittedValidationRun, useDraftCoordinatorSelector } from '../state';
import {
  isAuthoringValidationCurrent,
  isAuthoringValidationRunActive,
  type AuthoringValidationView,
} from './authoring-validation-state';
import { validationFindingMessage } from './issue-presentation';
import { useValidationRunPolling } from './data/release-data';
import { authoringDataKeys } from '../data-keys';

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
  /** The editor could not verify the latest run, and no later run replaced it. */
  validationUnavailable: boolean;
  /** Human-readable message when run polling gave up; null while healthy. */
  pollFailure: string | null;
  pollFailureDetails: WorkshopFailureDetailsData | null;
  /** Restarts run polling after it gave up. */
  retryPoll: () => void;
  findings: readonly ValidationFindingV1[];
  nextOffset: number | null;
  totalFindings: number;
  loadingMore: boolean;
  /** Human-readable message when a page of findings could not be read; null while every read page is shown. */
  loadError: string | null;
  loadErrorDetails: WorkshopFailureDetailsData | null;
  loadMoreFindings: () => Promise<void>;
  /** Reads the findings page that failed again. */
  retryFindings: () => void;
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
}

type ValidationFindingsKey = ReturnType<
  typeof authoringDataKeys.validationFindings
>;

type ValidationFindingsKeyLoader = (
  pageIndex: number,
  previous: WorkshopAuthoringValidationFindingsPageV1 | null,
) => ValidationFindingsKey | null;

type AuthoringValidationState = Readonly<{
  observedEditor: WorkshopAuthoringEditorReadModelV1;
  observedCommittedRun: ReturnType<typeof useDraftCommittedValidationRun>;
  value: AuthoringValidationView | null;
}>;

/** A run only moves forward: queued, then running, then completed or failed. */
const VALIDATION_RUN_PROGRESS = { queued: 0, running: 1, completed: 2, failed: 2 } as const;

/**
 * Reads of one run can arrive out of order: an editor read can capture a run
 * as queued and arrive after its poll reported the result. An earlier state of
 * the run already shown never replaces it; any other run does.
 */
function laterValidation(
  current: AuthoringValidationView | null,
  next: AuthoringValidationView | null,
): AuthoringValidationView | null {
  return current !== null
    && next !== null
    && next.validationRunId === current.validationRunId
    && VALIDATION_RUN_PROGRESS[next.status] < VALIDATION_RUN_PROGRESS[current.status]
    ? current
    : next;
}

/**
 * Owns the unified issue list (validation findings + review feedback) for the
 * draft editor. Rendering lives in AuthoringIssuesDrawer; workspaces consume
 * the context through useAuthoringFieldIssues / useAuthoringValidation.
 */
export function AuthoringIssuesProvider({
  children,
  editor,
}: AuthoringIssuesProviderProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const committedRun = useDraftCommittedValidationRun();
  const [validationState, setValidationState] = useState<AuthoringValidationState>(() => ({
    observedEditor: editor,
    observedCommittedRun: committedRun,
    value: editor.validation,
  }));
  const newCommittedRun = validationState.observedCommittedRun !== committedRun && committedRun !== null
    ? committedRun
    : null;
  // Adopt whichever source changed last: a refreshed editor read model or the
  // run a validate/submit command just returned (from the page or an agent).
  // Every editor read model that could not verify its evidence withdraws an
  // earlier result, even when its validation stays null; a run a command
  // returned in the same update still counts.
  if (
    validationState.observedEditor.validation !== editor.validation
    || (validationState.observedEditor !== editor && editor.validationUnavailable)
  ) {
    const fromEditor = laterValidation(validationState.value, editor.validation);
    setValidationState({
      observedEditor: editor,
      observedCommittedRun: committedRun,
      value: newCommittedRun && editor.validationUnavailable
        ? laterValidation(fromEditor, newCommittedRun.run)
        : fromEditor,
    });
  } else if (newCommittedRun) {
    setValidationState({
      ...validationState,
      observedEditor: editor,
      observedCommittedRun: committedRun,
      value: laterValidation(validationState.value, newCommittedRun.run),
    });
  }
  const validation = validationState.value;
  const validationUnavailable = validation === null && editor.validationUnavailable;
  const validationRunId = validation?.validationRunId;
  const replaceValidationRun = useCallback((run: WorkshopAuthorValidationRunTransportV1) => {
    setValidationState((current) => ({ ...current, value: run }));
  }, []);
  // Polling is derived behavior of the owned validation view: while the
  // draft's own run is queued or running, keep adopting fresh run states so
  // every consumer (panel, pipeline, issue drawer) transitions live.
  const pollingRunId = isAuthoringValidationRunActive(validation)
    ? validation.validationRunId
    : null;
  const validationPoll = useValidationRunPolling(
    editor.draft.draftId,
    pollingRunId,
    replaceValidationRun,
  );
  const pollFailure = validationPoll.stopped
    ? presentWorkshopAuthoringFailure(
        validationPoll.error,
        translateCopy("authoringissuesprovider.validationStatusCouldNotBeRefreshed"), locale,
      )
    : null;
  const pollFailureDetails = useMemo(() => validationPoll.stopped
    ? workshopAuthoringFailureDetails(validationPoll.error, 'get_validation_run')
    : null, [validationPoll.error, validationPoll.stopped]);
  const findingsState = useSWRInfinite<
    WorkshopAuthoringValidationFindingsPageV1,
    WorkshopDataError,
    ValidationFindingsKeyLoader
  >(
    (
      _pageIndex,
      previous: WorkshopAuthoringValidationFindingsPageV1 | null,
    ) => {
      if (
        !validationRunId
        || validation?.status !== 'completed'
        || validation.summary.errorCount + validation.summary.warningCount + validation.summary.infoCount === 0
        || previous?.nextOffset === null
      ) {
        return null;
      }
      return authoringDataKeys.validationFindings(
        editor.draft.draftId,
        validationRunId,
        previous?.nextOffset ?? 0,
      );
    },
    (key) => runPromise(Effect.gen(function* () {
      const offset = key[5];
      if (typeof offset !== 'number') {
        return yield* Effect.fail(workshopDataMismatch(translate(messages, 'en', "authoringissuesprovider.invalidValidationPaginationCursor"), authoring('get_validation_findings')));
      }
      const page = yield* awaitPort(getValidationFindings(editor.draft.draftId, offset));
      if (page.validationRunId !== validationRunId) {
        return yield* Effect.fail(workshopDataMismatch(
          translate(messages, 'en', "authoringissuesprovider.theValidationReportHasChangedViewTheLatestIssues"),
          authoring('get_validation_findings'),
        ));
      }
      return page;
    })),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      // A completed run owns immutable findings; appending a page need not
      // read and verify the same first page again.
      revalidateFirstPage: false,
    },
  );
  const findingsPages = shouldWithdrawWorkshopData(findingsState.error)
    ? undefined
    : findingsState.data;
  const findings = useMemo(
    () => findingsPages?.flatMap((page) => page.findings) ?? [],
    [findingsPages],
  );
  const lastFindingsPage = findingsPages?.at(-1);
  const nextOffset = lastFindingsPage?.nextOffset ?? null;
  const totalFindings = lastFindingsPage?.total ?? 0;
  const loadingMore = findingsState.isLoading || findingsState.isValidating;
  const setFindingsPageCount = findingsState.setSize;
  const loadError = findingsState.error
    ? presentWorkshopAuthoringFailure(findingsState.error, translateCopy("authoringissuesprovider.validationIssuesCouldNotBeLoaded"), locale)
    : null;
  const loadErrorDetails = useMemo(() => findingsState.error
    ? workshopAuthoringFailureDetails(findingsState.error, 'get_validation_findings')
    : null, [findingsState.error]);
  const mutateFindings = findingsState.mutate;
  // SWR keeps a failed read as `error` and never rejects here.
  const retryFindings = useCallback(() => { void mutateFindings(); }, [mutateFindings]);
  const validationCurrent = isAuthoringValidationCurrent(validation, revision)
    && findingsPages?.every(
      (page) => page.validationRunId === validationRunId,
    ) !== false;
  const issues = useMemo<readonly AuthoringIssue[]>(() => [
    ...findings.map((finding, index) => ({
      id: `validation:${validationRunId ?? 'unknown'}:${finding.ruleId}:${finding.code}:${index}`,
      source: 'validation' as const,
      severity: finding.severity,
      message: validationFindingMessage(finding, locale),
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
    validationCurrent, locale,
  ]);

  const loadMoreFindings = useCallback(() => runPromise(Effect.gen(function* () {
    if (nextOffset === null || loadingMore) return;
    yield* awaitPort(setFindingsPageCount((current) => current + 1));
  })), [loadingMore, nextOffset, setFindingsPageCount]);

  const contextValue = useMemo<AuthoringIssuesContextValue>(() => ({
    issues,
    validation,
    validationUnavailable,
    pollFailure,
    pollFailureDetails,
    retryPoll: validationPoll.retry,
    findings,
    nextOffset,
    totalFindings,
    loadingMore,
    loadError,
    loadErrorDetails,
    loadMoreFindings,
    retryFindings,
  }), [
    findings,
    issues,
    loadError,
    loadErrorDetails,
    loadMoreFindings,
    loadingMore,
    nextOffset,
    pollFailure,
    pollFailureDetails,
    retryFindings,
    totalFindings,
    validation,
    validationPoll.retry,
    validationUnavailable,
  ]);

  return (
    <AuthoringIssuesContext.Provider value={contextValue}>
      {children}
    </AuthoringIssuesContext.Provider>
  );
}
