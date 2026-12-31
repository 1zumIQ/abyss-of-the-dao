// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@daoyuan/editor/authoring/domain';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';
import {
  WorkshopDataError,
  WorkshopDataProvider,
} from '@daoyuan/workshop-client/data';
import type {
  WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';

import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import {
  AuthoringIssuesProvider,
  useAuthoringValidation,
} from './AuthoringIssues';
import { DraftEditorProvider, useDraftEditorLifecycle } from '../state';
import { AuthoringIssuesDrawer } from './AuthoringIssuesDrawer';
import { LoadMoreFindingsButton } from './LoadMoreFindingsButton';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

const api = vi.hoisted(() => ({
  getEditorShell: vi.fn(),
  getDraftDiff: vi.fn(),
  getValidationRun: vi.fn(),
  getValidationFindings: vi.fn(),
}));

vi.mock('../api/validation-findings', () => api);
vi.mock('../api/release', () => api);
vi.mock('../api/editor-shell', () => api);

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const firstRunId = '01890d57-02d8-7cc1-98a1-123456789a01';
const secondRunId = '01890d57-02d8-7cc1-98a1-123456789a02';

function validation(
  validationRunId: string,
  warningCount = 0,
): WorkshopAuthorValidationRunTransportV1 {
  return {
    purpose: 'draft_gate',
    validationRunId,
    revision: 7,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'completed',
    summary: {
      errorCount: 0,
      warningCount,
      infoCount: 0,
      gate: 'passed',
    },
    canSubmit: true,
  };
}

function queuedValidation(
  validationRunId: string,
): WorkshopAuthorValidationRunTransportV1 {
  return {
    purpose: 'draft_gate',
    validationRunId,
    revision: 7,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'queued',
    canSubmit: false,
  };
}

function finding(message: string): ValidationFindingV1 {
  return {
    source: 'validation',
    ruleId: 'test-rule',
    ruleVersion: '1',
    code: 'test_finding',
    severity: 'warning',
    message,
    locator: {
      area: 'package',
      target: { kind: 'package' },
      pointer: '/summary',
    },
    relatedLocators: [],
  };
}

function editor(
  validationOverride?: WorkshopAuthorValidationRunTransportV1 | null,
): WorkshopAuthoringEditorReadModelV1 {
  return {
    draft: { draftId },
    validation: validationOverride === undefined
      ? validation(firstRunId, 2)
      : validationOverride,
    rejection: null,
  } as WorkshopAuthoringEditorReadModelV1;
}

const clock = installEffectTestClock();

beforeEach(() => {
  api.getValidationFindings.mockReset();
  api.getValidationRun.mockReset();
});

function FindingsList() {
  const state = useAuthoringValidation();
  return (
    <>
      <ul>
        {state.findings.map((item) => (
          <li key={item.message}>{item.message}</li>
        ))}
      </ul>
      {state.nextOffset !== null ? (
        <LoadMoreFindingsButton
          displayed={state.findings.length}
          total={state.totalFindings}
          pending={state.loadingMore}
          onLoad={() => { void state.loadMoreFindings(); }}
        />
      ) : null}
    </>
  );
}

function findingsView(currentEditor: WorkshopAuthoringEditorReadModelV1) {
  return (
    <clock.Provider>
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} revision={7}>
          <AuthoringIssuesProvider editor={currentEditor}>
            <FindingsList />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>
    </clock.Provider>
  );
}

function loadMoreName(displayed: number, total: number, pending = false) {
  const progress = t('loadmorefindingsbutton.showingOf', { value1: String(displayed), value2: String(total) });
  return t(pending ? 'loadmorefindingsbutton.loadingMoreIssues' : 'loadmorefindingsbutton.loadMoreIssues', { value1: progress });
}

/** An in-memory findings store: two pages for the first run, one for the second. */
function serveFindings(options: Readonly<{ secondPage?: Promise<void> }> = {}) {
  const server = { runId: firstRunId };
  api.getValidationFindings.mockImplementation(async (_draftId: string, offset: number) => {
    if (server.runId === firstRunId && offset === 1) await options.secondPage;
    const page: WorkshopAuthoringValidationFindingsPageV1 = server.runId === firstRunId
      ? {
          validationRunId: firstRunId,
          findings: [finding(offset === 0 ? 'first page' : 'second page')],
          total: 2,
          nextOffset: offset === 0 ? 1 : null,
        }
      : {
          validationRunId: secondRunId,
          findings: [finding('new run')],
          total: 1,
          nextOffset: null,
        };
    return page;
  });
  return server;
}

describe('Authoring validation findings', () => {
  it('appends the next findings page of the same run', async () => {
    serveFindings();
    render(findingsView(editor()));

    expect(await screen.findByText('first page')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: loadMoreName(1, 2) }));

    expect(await screen.findByText('second page')).toBeInTheDocument();
    expect(screen.getByText('first page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: loadMoreName(2, 2) })).not.toBeInTheDocument();
  });

  it('disables loading more while the next page is in flight', async () => {
    let finishSecondPage!: () => void;
    serveFindings({ secondPage: new Promise<void>((resolve) => { finishSecondPage = resolve; }) });
    render(findingsView(editor()));

    await screen.findByText('first page');
    fireEvent.click(screen.getByRole('button', { name: loadMoreName(1, 2) }));

    expect(await screen.findByRole('button', { name: loadMoreName(1, 2, true) })).toBeDisabled();
    await act(async () => { finishSecondPage(); });
  });

  it('drops pages of an earlier run when the run identity changes', async () => {
    const server = serveFindings();
    const view = render(findingsView(editor()));
    await screen.findByText('first page');
    fireEvent.click(screen.getByRole('button', { name: loadMoreName(1, 2) }));
    await screen.findByText('second page');

    server.runId = secondRunId;
    view.rerender(findingsView(editor(validation(secondRunId, 1))));

    expect(await screen.findByText('new run')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('first page')).not.toBeInTheDocument();
      expect(screen.queryByText('second page')).not.toBeInTheDocument();
    });
  });
});

describe('Unavailable validation evidence', () => {
  const unavailableEditor = {
    ...editor(null),
    validationUnavailable: true,
  } as WorkshopAuthoringEditorReadModelV1;

  it('opens the issue list to say the results could not be loaded', () => {
    render(
      <clock.Provider>
        <WorkshopDataProvider>
          <DraftEditorProvider draftId={draftId} revision={7}>
            <AuthoringIssuesProvider editor={unavailableEditor}>
              <AuthoringIssuesDrawer draftId={draftId} />
            </AuthoringIssuesProvider>
          </DraftEditorProvider>
        </WorkshopDataProvider>
      </clock.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: t('compactissuesindicator.checksUnavailable') }));

    expect(screen.getByRole('status')).toHaveTextContent(
      t('authoringissuesdrawer.validationResultsCouldNotBeLoaded'),
    );
    expect(screen.queryByText(t('authoringissuesdrawer.noValidationIssues'))).toBeNull();
    expect(api.getValidationFindings).not.toHaveBeenCalled();
  });

  it('keeps the list reachable when the findings read fails, and reads them again on request', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    api.getValidationFindings.mockRejectedValueOnce(
      new WorkshopDataError('http-status', 'unavailable', 422, 'FINDINGS_UNAVAILABLE', null, failureId),
    );
    render(
      <clock.Provider>
        <WorkshopDataProvider>
          <DraftEditorProvider draftId={draftId} revision={7}>
            <AuthoringIssuesProvider editor={editor()}>
              <TooltipProvider><AuthoringIssuesDrawer draftId={draftId} /></TooltipProvider>
            </AuthoringIssuesProvider>
          </DraftEditorProvider>
        </WorkshopDataProvider>
      </clock.Provider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: t('compactissuesindicator.checksUnavailable') }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(failureId);
    expect(screen.queryByText(t('authoringissuesdrawer.noValidationIssues'))).toBeNull();

    serveFindings();
    fireEvent.click(within(alert).getByRole('button', { name: t('commonrelationshortcut.retry') }));

    expect(await screen.findByText(t('issuecounts.warningOne', { value1: '1' }))).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Authoring validation run polling', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  /** Serves each run's states in order, repeating the last one. */
  function serveRuns(states: Readonly<Record<string, Array<WorkshopAuthorValidationRunTransportV1 | Error>>>) {
    api.getValidationRun.mockImplementation(async (runId: string) => {
      const queue = states[runId];
      if (!queue) throw new WorkshopDataError('http-status', 'unknown run', 404);
      const next = queue.length > 1 ? queue.shift()! : queue[0]!;
      if (next instanceof Error) throw next;
      return next;
    });
  }

  function renderValidation(
    currentEditor = editor(queuedValidation(firstRunId)),
  ) {
    const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
      <clock.Provider>
        <WorkshopDataProvider>
          <DraftEditorProvider draftId={draftId} editor={currentEditor} revision={7}>
            <AuthoringIssuesProvider editor={currentEditor}>{children}</AuthoringIssuesProvider>
          </DraftEditorProvider>
        </WorkshopDataProvider>
      </clock.Provider>
    );
    return renderHook(() => ({
      validation: useAuthoringValidation(),
      lifecycle: useDraftEditorLifecycle(),
    }), { wrapper });
  }

  const { advance } = clock;

  it('adopts each polled state of a queued run until it completes', async () => {
    serveRuns({ [firstRunId]: [{ ...queuedValidation(firstRunId), status: 'running' } as WorkshopAuthorValidationRunTransportV1, validation(firstRunId)] });
    const { result } = renderValidation();
    expect(result.current.validation.validation).toMatchObject({ status: 'queued', canSubmit: false });

    await advance(1_500);
    expect(result.current.validation.validation).toMatchObject({ status: 'running', canSubmit: false });

    await advance(2_250);
    expect(result.current.validation.validation).toMatchObject({ status: 'completed', canSubmit: true });
    expect(result.current.validation.pollFailure).toBeNull();
    expect(api.getValidationFindings).not.toHaveBeenCalled();
  });

  it('adopts and polls the run a release command reported to the editor', async () => {
    serveRuns({ [secondRunId]: [validation(secondRunId)] });
    const { result } = renderValidation(editor(validation(firstRunId)));
    expect(result.current.validation.validation).toMatchObject({ validationRunId: firstRunId, status: 'completed' });

    act(() => result.current.lifecycle.applyReleaseCommand({
      command: 'validate_draft',
      run: queuedValidation(secondRunId),
    }));
    expect(result.current.validation.validation).toMatchObject({ validationRunId: secondRunId, status: 'queued' });

    await advance(1_500);
    expect(result.current.validation.validation).toMatchObject({
      validationRunId: secondRunId,
      status: 'completed',
      canSubmit: true,
    });
  });

  it('replaces unavailable evidence with the run a release command reported', () => {
    const { result } = renderValidation({
      ...editor(null),
      validationUnavailable: true,
    } as WorkshopAuthoringEditorReadModelV1);
    expect(result.current.validation).toMatchObject({ validation: null, validationUnavailable: true });

    act(() => result.current.lifecycle.applyReleaseCommand({
      command: 'validate_draft',
      run: queuedValidation(secondRunId),
    }));
    expect(result.current.validation).toMatchObject({
      validation: { validationRunId: secondRunId, status: 'queued' },
      validationUnavailable: false,
    });
  });

  it('withdraws a command result when a later editor read cannot verify its evidence', async () => {
    const shell = (overrides: Partial<WorkshopAuthoringEditorReadModelV1>) => ({
      ...editor(null),
      draft: { draftId, revision: 7, frozen: false },
      permissions: { canEdit: true, canValidate: true, canSubmit: true },
      validationUnavailable: false,
      ...overrides,
    } as WorkshopAuthoringEditorReadModelV1);
    // The provider follows the editor lifecycle, as the editor shell wires it.
    function LifecycleIssues({ children }: Readonly<{ children: ReactNode }>) {
      const { editor: current } = useDraftEditorLifecycle();
      return <AuthoringIssuesProvider editor={current}>{children}</AuthoringIssuesProvider>;
    }
    const { result } = renderHook(() => ({
      validation: useAuthoringValidation(),
      lifecycle: useDraftEditorLifecycle(),
    }), {
      wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
        <clock.Provider>
          <WorkshopDataProvider>
            <DraftEditorProvider draftId={draftId} editor={shell({})} revision={7}>
              <LifecycleIssues>{children}</LifecycleIssues>
            </DraftEditorProvider>
          </WorkshopDataProvider>
        </clock.Provider>
      ),
    });
    const validate = (runId: string) => act(() => result.current.lifecycle.applyReleaseCommand({
      command: 'validate_draft',
      run: validation(runId),
    }));
    const refreshUnavailable = () => act(() => {
      result.current.lifecycle.replaceEditor(shell({ validationUnavailable: true }));
    });

    validate(firstRunId);
    expect(result.current.validation).toMatchObject({
      validation: { validationRunId: firstRunId, canSubmit: true },
      validationUnavailable: false,
    });

    refreshUnavailable();
    expect(result.current.validation).toMatchObject({ validation: null, validationUnavailable: true });

    validate(secondRunId);
    expect(result.current.validation).toMatchObject({
      validation: { validationRunId: secondRunId },
      validationUnavailable: false,
    });

    refreshUnavailable();
    expect(result.current.validation).toMatchObject({ validation: null, validationUnavailable: true });

    // Submitting also freezes the editor read model in place; its unverified
    // shell must not withdraw the submission's own evidence. The refresh that
    // follows stays pending here.
    api.getEditorShell.mockReturnValue(new Promise(() => {}));
    await act(async () => result.current.lifecycle.applyReleaseCommand({
      command: 'submit_draft',
      outcome: {
        outcome: 'submitted',
        submission: {
          submissionId: '01890d57-02d8-7cc1-98a1-123456789a03',
          version: '1.0.0',
          workItemStatus: 'awaiting_review',
          submittedAt: '2026-08-29T00:01:00+08:00',
          changed: true,
        },
        validation: { ...validation(secondRunId), purpose: 'submission_evidence', canSubmit: false },
      },
    }));
    expect(result.current.lifecycle.editor.draft.frozen).toBe(true);
    expect(result.current.validation).toMatchObject({
      validation: { validationRunId: secondRunId, purpose: 'submission_evidence' },
      validationUnavailable: false,
    });
  });

  it('recovers polling when a retry timer fires while the tab is hidden', async () => {
    serveRuns({ [firstRunId]: [new WorkshopDataError('request-failed', 'offline'), validation(firstRunId)] });
    const { result } = renderValidation();
    await advance(1_500);
    expect(result.current.validation.pollFailure).toBeNull();

    // The poll retries 2.25 s after the failure. Keep the tab hidden through
    // it: a dropped retry would stall polling for good, so the retry must wait
    // another delay instead.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await advance(3_000);
    expect(result.current.validation.validation).toMatchObject({ status: 'queued' });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await advance(2_250);
    expect(result.current.validation.validation).toMatchObject({ status: 'completed', canSubmit: true });
    expect(result.current.validation.pollFailure).toBeNull();
  });
});
