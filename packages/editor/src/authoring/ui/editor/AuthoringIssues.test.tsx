// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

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

import {
  AuthoringIssuesProvider,
  useAuthoringValidation,
} from './AuthoringIssues';
import { DraftEditorProvider, useDraftEditorLifecycle } from '../state';
import { LoadMoreFindingsButton } from './LoadMoreFindingsButton';

const api = vi.hoisted(() => ({
  getDraftDiff: vi.fn(),
  getValidationRun: vi.fn(),
  getValidationFindings: vi.fn(),
}));

vi.mock('../api/validation-findings', () => api);
vi.mock('../api/release', () => api);

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const firstRunId = '01890d57-02d8-7cc1-98a1-123456789a01';
const secondRunId = '01890d57-02d8-7cc1-98a1-123456789a02';

function validation(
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
    status: 'completed',
    summary: {
      errorCount: 0,
      warningCount: 0,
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
      ? validation(firstRunId)
      : validationOverride,
    rejection: null,
  } as WorkshopAuthoringEditorReadModelV1;
}

function FindingsProbe() {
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

function ValidationProbe() {
  const state = useAuthoringValidation();
  return (
    <>
      <output data-testid="validation-status">
        {state.validation === null
          ? 'none'
          : `${state.validation.status}:${state.validation.canSubmit}`}
      </output>
      <output data-testid="poll-failure">{state.pollFailure ?? ''}</output>
    </>
  );
}

describe('Authoring validation findings', () => {
  it('keeps pages within one run and drops them when the run identity changes', async () => {
    let currentRunId = firstRunId;
    let finishSecondPage!: () => void;
    const secondPage = new Promise<void>((resolve) => { finishSecondPage = resolve; });
    api.getValidationFindings.mockImplementation(
      async (_draftId: string, offset: number) => {
        if (currentRunId === firstRunId && offset === 1) await secondPage;
        const page: WorkshopAuthoringValidationFindingsPageV1 =
          currentRunId === firstRunId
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
      },
    );

    const renderRun = (currentEditor: WorkshopAuthoringEditorReadModelV1) => (
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} revision={7}>
          <AuthoringIssuesProvider editor={currentEditor}>
            <FindingsProbe />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>
    );
    const view = render(renderRun(editor()));

    expect(await screen.findByText('first page')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Load more issues/ }));
    const pending = await screen.findByRole('button', { name: /^Loading more issues/ });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(api.getValidationFindings.mock.calls).toEqual([[draftId, 0], [draftId, 1]]);
    await act(async () => { finishSecondPage(); });
    expect(await screen.findByText('second page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Load more issues/ })).not.toBeInTheDocument();

    currentRunId = secondRunId;
    view.rerender(renderRun(editor(validation(secondRunId))));
    expect(await screen.findByText('new run')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('first page')).not.toBeInTheDocument();
      expect(screen.queryByText('second page')).not.toBeInTheDocument();
    });
    expect(api.getValidationFindings).toHaveBeenLastCalledWith(draftId, 0);
  });
});

describe('Authoring validation run polling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderQueuedRun() {
    return render(
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} revision={7}>
          <AuthoringIssuesProvider editor={editor(queuedValidation(firstRunId))}>
            <ValidationProbe />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>,
    );
  }

  it('transitions the owned validation view to the completed run without any command', async () => {
    api.getValidationRun
      .mockResolvedValueOnce({ ...queuedValidation(firstRunId), status: 'running' })
      .mockResolvedValue(validation(firstRunId));
    renderQueuedRun();

    expect(screen.getByTestId('validation-status')).toHaveTextContent('queued:false');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('running:false');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_250);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('completed:true');
    expect(screen.getByTestId('poll-failure')).toBeEmptyDOMElement();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
  });

  it('adopts and polls the run a release command reported to the editor', async () => {
    api.getValidationRun.mockResolvedValue(validation(secondRunId));
    const currentEditor = editor(validation(firstRunId));
    function ReleaseCommandProbe() {
      const { applyReleaseCommand } = useDraftEditorLifecycle();
      return (
        <button
          onClick={() => applyReleaseCommand({
            command: 'validate_draft',
            run: queuedValidation(secondRunId),
          })}
          type="button"
        >
          report run
        </button>
      );
    }
    render(
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} editor={currentEditor} revision={7}>
          <AuthoringIssuesProvider editor={currentEditor}>
            <ValidationProbe />
            <ReleaseCommandProbe />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>,
    );
    expect(screen.getByTestId('validation-status')).toHaveTextContent('completed:true');

    fireEvent.click(screen.getByRole('button', { name: 'report run' }));
    expect(screen.getByTestId('validation-status')).toHaveTextContent('queued:false');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(api.getValidationRun).toHaveBeenCalledWith(secondRunId);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('completed:true');
  });

  it('recovers polling when a retry timer fires while the tab is hidden', async () => {
    api.getValidationRun
      .mockRejectedValueOnce(new WorkshopDataError('network', 'offline'))
      .mockResolvedValue(validation(firstRunId));
    renderQueuedRun();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('poll-failure')).toBeEmptyDOMElement();

    // SWR schedules the first retry 2.25s after the failure (retryCount
    // starts at 1). Keep the tab hidden through it: a dropped retry would
    // stall polling forever (SWR's interval skips while the cache holds an
    // error), so the retry must be rescheduled instead.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_250);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('validation-status')).toHaveTextContent('completed:true');
    expect(screen.getByTestId('poll-failure')).toBeEmptyDOMElement();
  });
});
