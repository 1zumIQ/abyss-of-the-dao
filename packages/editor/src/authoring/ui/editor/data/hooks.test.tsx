// @vitest-environment jsdom

import {
  act,
  renderHook,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { WorkshopDataError, WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import type {
  WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';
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

function renderPoll() {
  const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
    <WorkshopDataProvider>{children}</WorkshopDataProvider>
  );
  return renderHook(() => useValidationRunPolling('draft-1', validationRunId), { wrapper });
}

async function advance(milliseconds: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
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
  it('waits 1.5 seconds before the first poll', async () => {
    api.getValidationRun.mockResolvedValue(run('queued'));
    const { result } = renderPoll();

    await advance(1_499);
    expect(api.getValidationRun).not.toHaveBeenCalled();
    await advance(1);
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);
    expect(result.current.data?.status).toBe('queued');
  });

  it('backs off to 2.25 seconds and adopts the next run state', async () => {
    api.getValidationRun
      .mockResolvedValueOnce(run('queued'))
      .mockResolvedValueOnce(completedRun());
    const { result } = renderPoll();
    await advance(1_500);

    await advance(2_250);
    expect(api.getValidationRun).toHaveBeenCalledTimes(2);
    expect(result.current.data?.status).toBe('completed');
  });

  it('stops polling on a terminal run', async () => {
    api.getValidationRun.mockResolvedValue(completedRun());
    const { result } = renderPoll();
    await advance(1_500);
    expect(result.current.data?.status).toBe('completed');

    await advance(30_000);
    expect(api.getValidationRun).toHaveBeenCalledTimes(1);
  });

  it('stops after three consecutive errors', async () => {
    api.getValidationRun.mockRejectedValue(new WorkshopDataError('network', 'offline'));
    const { result } = renderPoll();

    for (const delay of [1_500, 2_250, 3_375]) await advance(delay);
    expect(api.getValidationRun).toHaveBeenCalledTimes(3);
    expect(result.current.stopped).toBe(true);
    expect(result.current.error).toBeInstanceOf(WorkshopDataError);

    await advance(30_000);
    expect(api.getValidationRun).toHaveBeenCalledTimes(3);
  });

  it('resumes a stopped poll only on explicit retry', async () => {
    api.getValidationRun.mockRejectedValue(new WorkshopDataError('network', 'offline'));
    const { result } = renderPoll();
    for (const delay of [1_500, 2_250, 3_375]) await advance(delay);

    api.getValidationRun.mockResolvedValueOnce(completedRun());
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });

    expect(result.current.data?.status).toBe('completed');
    expect(result.current.stopped).toBe(false);
  });

  it('cancels hidden-tab retries when the polling owner unmounts', async () => {
    api.getValidationRun.mockRejectedValue(new WorkshopDataError('network', 'offline'));
    const view = renderPoll();
    await advance(1_500);
    expect(api.getValidationRun).toHaveBeenCalledOnce();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await advance(2_250);

    view.unmount();
    await advance(30_000);

    expect(api.getValidationRun).toHaveBeenCalledOnce();
    // After SWR's bounded cleanup timers settle, no recurring retry remains.
    expect(vi.getTimerCount()).toBe(0);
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

  it.each([
    { name: 'clean', state: snapshot('clean'), safe: true },
    { name: 'dirty', state: snapshot('dirty', 2, 1), safe: false },
    { name: 'saving', state: snapshot('saving'), safe: false },
    { name: 'reconciling', state: snapshot('reconciling'), safe: false },
    { name: 'conflict', state: snapshot('conflict'), safe: false },
  ])('treats a $name section as projection-safe: $safe', ({ state, safe }) => {
    expect(isDraftProjectionSafe(state)).toBe(safe);
  });

  it.each([
    { name: 'clean', state: snapshot('clean'), revision: 7 },
    { name: 'dirty', state: snapshot('dirty', 2, 1), revision: null },
  ])('pins projections of a $name draft to revision $revision', ({ state, revision }) => {
    expect(draftProjectionRevision(state)).toBe(revision);
  });
});
