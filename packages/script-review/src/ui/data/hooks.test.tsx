/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import {
  scriptReviewAnalysisViewDataSchemaV1,
  type ScriptReviewAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAnalysisApiPath } from '@daoyuan/script-review/domain/transport';
import {
  availableAnalysisViewFixture,
  scriptReviewReportFixtureIds,
  scriptReviewViewTokenFixture as viewToken,
} from '@daoyuan/script-review/testing/report-fixtures';

import {
  SCRIPT_REVIEW_ADMISSION_READS,
  scriptReviewAnalysisRefreshInterval,
  useScriptReviewAnalysis,
} from './hooks';

const { attemptId, submissionId } = scriptReviewReportFixtureIds;

function view(status: 'pending' | 'running' | 'completed' | null): ScriptReviewAnalysisView {
  return scriptReviewAnalysisViewDataSchemaV1.parse(status === 'completed'
    ? availableAnalysisViewFixture()
    : availableAnalysisViewFixture({
        attempt: status === null ? null : { attemptId, status, failure: null, origin: { reason: 'initial' } },
        report: { kind: 'none' },
      }));
}

function envelope(data: unknown): Response {
  return Response.json({ schemaVersion: 1, data });
}

function failure(status: number, code: string): Response {
  return Response.json({ schemaVersion: 1, data: { code, message: code } }, { status });
}

let test: TestRunner;

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <EffectRunnerProvider runner={test.runner}>
      <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map(), shouldRetryOnError: false }}>
        {children}
      </SWRConfig>
    </EffectRunnerProvider>
  );
}

/** Lets `intervals` polling intervals pass, rendering after each as a page would. */
async function pollFor(intervals: number): Promise<void> {
  for (let interval = 0; interval < intervals; interval += 1) {
    await act(() => test.advance('5 seconds'));
  }
}

beforeEach(() => {
  test = makeTestRunner();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await test.dispose();
});

describe('Script Review analysis polling', () => {
  it.each(['pending', 'running'] as const)('polls a %s attempt every five seconds', (status) => {
    expect(scriptReviewAnalysisRefreshInterval(view(status))).toBe(5_000);
  });

  it('polls a script submission without an attempt only while admission may still record one', () => {
    expect(scriptReviewAnalysisRefreshInterval(view(null), SCRIPT_REVIEW_ADMISSION_READS - 1)).toBe(5_000);
    expect(scriptReviewAnalysisRefreshInterval(view(null), SCRIPT_REVIEW_ADMISSION_READS)).toBe(0);
  });

  it.each([
    ['a completed attempt', view('completed')],
    ['a scriptless submission', { state: 'not_applicable' } as const],
    ['unreadable attempts', { state: 'unavailable', viewToken, decisionRecord: null } as const],
    ['no loaded view', undefined],
  ])('stops for %s', (_label, current) => {
    expect(scriptReviewAnalysisRefreshInterval(current)).toBe(0);
  });

  it('reloads a running attempt until it settles', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(envelope(view('running')))
      .mockResolvedValueOnce(envelope(view('completed')));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).toEqual(view('running')));

    await act(() => test.advance('5 seconds'));
    expect(result.current.view).toEqual(view('completed'));
    await act(() => test.advance('15 seconds'));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('shows the first attempt once admission queues it after the review opened', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(envelope(view(null)))
      .mockResolvedValueOnce(envelope(view('pending')));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).toEqual(view(null)));

    await act(() => test.advance('5 seconds'));

    expect(result.current.view).toEqual(view('pending'));
  });

  it('stops looking for a first attempt after the admission window', async () => {
    const fetch = vi.fn(async () => envelope(view(null)));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).toEqual(view(null)));

    await pollFor(SCRIPT_REVIEW_ADMISSION_READS + 5);

    expect(fetch).toHaveBeenCalledTimes(SCRIPT_REVIEW_ADMISSION_READS);
  });

  it('looks for a first attempt again after a reload past the admission window', async () => {
    const fetch = vi.fn(async () => envelope(view(null)));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).toEqual(view(null)));
    await pollFor(SCRIPT_REVIEW_ADMISSION_READS + 5);

    await act(() => result.current.reload());
    fetch.mockImplementation(async () => envelope(view('pending')));
    await act(() => test.advance('5 seconds'));

    expect(result.current.view).toEqual(view('pending'));
  });

  it('starts polling when a reload shows a newly queued attempt', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(envelope(view('completed')))
      .mockResolvedValueOnce(envelope(view('pending')))
      .mockResolvedValueOnce(envelope(view('completed')));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).toEqual(view('completed')));
    await act(() => test.advance('10 seconds'));
    expect(fetch).toHaveBeenCalledOnce();

    await act(() => result.current.reload());
    expect(result.current.view).toEqual(view('pending'));
    await act(() => test.advance('5 seconds'));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.current.view).toEqual(view('completed'));
  });

  it.each([
    ['hidden', { isVisible: () => false }],
    ['offline', { isOnline: () => false }],
  ])('reads nothing while the page is %s', async (_label, inactive) => {
    const fetch = vi.fn(async () => envelope(view('running')));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), {
      wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
        <EffectRunnerProvider runner={test.runner}>
          <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map(), shouldRetryOnError: false, ...inactive }}>
            {children}
          </SWRConfig>
        </EffectRunnerProvider>
      ),
    });
    await waitFor(() => expect(result.current.view).toEqual(view('running')));

    await pollFor(3);

    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('useScriptReviewAnalysis', () => {
  it('loads the decoded view from the private Review API', async () => {
    const fetch = vi.fn().mockResolvedValue(envelope(view('completed')));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    expect(result.current).toMatchObject({ view: null, error: null });

    await waitFor(() => expect(result.current.view).toEqual(view('completed')));
    expect(result.current.error).toBeNull();
    expect(fetch).toHaveBeenCalledWith(scriptReviewAnalysisApiPath(submissionId), expect.objectContaining({ cache: 'no-store' }));
  });

  it('reports a view it cannot decode', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(envelope({ state: 'available', viewToken: 'forged' })));
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });

    await waitFor(() => expect(result.current.error).toMatchObject({ reason: 'response-incompatible' }));
    expect(result.current.view).toBeNull();
  });

  it('withdraws a loaded view when access is lost and keeps it beside other failures', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(envelope(view('completed')))
      .mockResolvedValueOnce(failure(503, 'SERVICE_UNAVAILABLE'))
      .mockResolvedValueOnce(failure(403, 'FORBIDDEN'));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useScriptReviewAnalysis(submissionId), { wrapper });
    await waitFor(() => expect(result.current.view).not.toBeNull());

    await act(() => result.current.reload());
    expect(result.current.error).toMatchObject({ status: 503 });
    expect(result.current.view).toEqual(view('completed'));

    await act(() => result.current.reload());
    expect(result.current.error).toMatchObject({ status: 403 });
    expect(result.current.view).toBeNull();
  });
});
