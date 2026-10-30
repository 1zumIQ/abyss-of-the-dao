/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopScriptReviewReportCleanupItemV1,
} from '@daoyuan/workshop-governance/administration/domain';

import { ScriptReviewReportCleanupSection } from './cleanup-administration';

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const item: WorkshopScriptReviewReportCleanupItemV1 = {
  packageRecordId,
  title: 'Script analysis reports of deleted content',
  packageLabel: null,
  publisherLabel: null,
  state: 'pending',
  plannedAt: '2026-10-30T01:00:00.000Z',
  overdueMilliseconds: 3 * 60 * 60 * 1_000,
  latestAttemptAt: '2026-10-30T00:30:00.000Z',
  attemptCount: 2,
  failureSummary: 'REPORT_DELETE_FAILED',
  pendingReportCount: 3,
  scheduling: false,
};

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => vi.unstubAllGlobals());

describe('ScriptReviewReportCleanupSection', () => {
  it('presents a deleted package issue and retries it through its own route', async () => {
    render(<ScriptReviewReportCleanupSection items={[item]} />);

    const section = screen.getByRole('region', { name: 'Script analysis report cleanup' });
    expect(within(section).getByRole('heading', {
      name: 'Script analysis reports of deleted content',
    })).toBeInTheDocument();
    expect(within(section).getByText('Reports awaiting deletion')).toBeInTheDocument();
    expect(within(section).getByText('3')).toBeInTheDocument();
    expect(within(section).getByText('REPORT_DELETE_FAILED')).toBeInTheDocument();

    fireEvent.click(within(section).getByRole('button', { name: 'Retry cleanup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm retry' }));

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(1));
    const [url, request] = fetchMutation.mock.calls[0]!;
    expect(new URL(String(url)).pathname)
      .toBe(`/workshop/api/admin/script-review-report-cleanups/${packageRecordId}/reprocess`);
    expect(request?.method).toBe('POST');
    expect(JSON.parse(String(request?.body))).toEqual({
      schemaVersion: 1,
      data: { clientRequestId: expect.any(String) },
    });
  });

  it('disables another recovery while a handoff is pending', () => {
    render(<ScriptReviewReportCleanupSection items={[{ ...item, scheduling: true }]} />);

    expect(screen.getByRole('button', { name: 'Scheduling' })).toBeDisabled();
  });

  it('says when no report cleanup needs attention', () => {
    render(<ScriptReviewReportCleanupSection items={[]} />);

    expect(screen.getByText('No script analysis report cleanup needs attention.'))
      .toBeInTheDocument();
  });
});
