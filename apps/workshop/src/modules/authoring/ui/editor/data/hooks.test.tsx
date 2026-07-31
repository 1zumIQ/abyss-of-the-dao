// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { WorkshopDataError, WorkshopDataProvider } from '@/modules/client-data';
import type {
  WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';
import type { DraftCoordinatorSnapshot } from '../../state';

import {
  draftProjectionRevision,
  isDraftProjectionSafe,
} from './projection-state';
import {
  useValidationRunPolling,
} from './release-data';

const api = vi.hoisted(() => ({
  getDraftDiff: vi.fn(),
  getDraftResolutionPreview: vi.fn(),
  getValidationRun: vi.fn(),
  searchRegistryTargets: vi.fn(),
}));

vi.mock('../../api/release', () => ({
  getDraftDiff: api.getDraftDiff,
  getValidationRun: api.getValidationRun,
}));
vi.mock('../../api/relations', () => ({
  getDraftResolutionPreview: api.getDraftResolutionPreview,
  searchRegistryTargets: api.searchRegistryTargets,
}));

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a01';
const baseRun = {
  purpose: 'draft_gate' as const,
  validationRunId,
  revision: 7,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
  canSubmit: false as const,
};

function run(
  status: 'queued' | 'running',
): WorkshopAuthorValidationRunTransportV1 {
  return { ...baseRun, status };
}

function completedRun(): WorkshopAuthorValidationRunTransportV1 {
  return {
    ...baseRun,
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

function PollProbe() {
  const state = useValidationRunPolling('draft-1', validationRunId);
  return (
    <>
      <output
        data-stopped={String(state.stopped)}
        data-testid="poll-state"
      >
        {state.data?.status ?? (state.error ? 'error' : 'waiting')}
      </output>
      <button onClick={state.retry} type="button">retry</button>
    </>
  );
}

function renderPoll() {
  return render(
    <WorkshopDataProvider>
      <PollProbe />
    </WorkshopDataProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  api.getValidationRun.mockReset();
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

describe('validation run SWR polling', () => {
  it('starts at 1.5 seconds, backs off, and stops on a terminal run', async () => {
    api.getValidationRun
      .mockResolvedValueOnce(run('queued'))
      .mockResolvedValueOnce(completedRun());
    renderPoll();

    expect(api.getValidationRun).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('poll-state')).toHaveTextContent('queued');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_250);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('poll-state')).toHaveTextContent('completed');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
  });

  it('stops after three consecutive errors and resumes only on explicit retry', async () => {
    api.getValidationRun.mockRejectedValue(
      new WorkshopDataError('network', 'offline'),
    );
    renderPoll();

    for (const delay of [1_500, 2_250, 3_375]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay);
      });
    }
    expect(api.getValidationRun).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('poll-state')).toHaveAttribute(
      'data-stopped',
      'true',
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(3);

    api.getValidationRun.mockResolvedValueOnce(completedRun());
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.getValidationRun).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId('poll-state')).toHaveTextContent('completed');
    expect(screen.getByTestId('poll-state')).toHaveAttribute(
      'data-stopped',
      'false',
    );
  });
});

describe('revision-pinned Draft projections', () => {
  function snapshot(
    state: DraftCoordinatorSnapshot['sections'][string]['state'],
    generation = 0,
    savedGeneration = generation,
  ): DraftCoordinatorSnapshot {
    return {
      revision: 7,
      blocked: state === 'conflict',
      activeSection: state === 'saving' || state === 'reconciling'
        ? 'relations'
        : null,
      sections: {
        relations: {
          value: { dependencies: {}, conflicts: {} },
          generation,
          savedGeneration,
          state,
          message: null,
        },
      },
    };
  }

  it('enables projections only when every coordinator-owned value is saved', () => {
    expect(isDraftProjectionSafe(snapshot('clean'))).toBe(true);
    expect(isDraftProjectionSafe(snapshot('dirty', 2, 1))).toBe(false);
    expect(isDraftProjectionSafe(snapshot('saving'))).toBe(false);
    expect(isDraftProjectionSafe(snapshot('reconciling'))).toBe(false);
    expect(isDraftProjectionSafe(snapshot('conflict'))).toBe(false);
    expect(draftProjectionRevision(snapshot('clean'))).toBe(7);
    expect(draftProjectionRevision(snapshot('dirty', 2, 1))).toBeNull();
  });
});
