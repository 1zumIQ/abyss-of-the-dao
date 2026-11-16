/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import {
  workshopPrivateObjectCleanupReprocessResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopScriptReviewReportCleanupReprocessResponseCodec,
  workshopUploadCleanupReprocessResponseCodec,
  type WorkshopScriptReviewReportCleanupItemV2,
} from '@daoyuan/workshop-governance/administration/domain';

import {
  CleanupLaneSummary,
  PrivateObjectCleanupSection,
  PublicationCleanupSection,
  ScriptReviewReportCleanupSection,
  UploadCleanupSection,
} from './cleanup-administration';

const fetchMutation = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const item: WorkshopScriptReviewReportCleanupItemV2 = {
  packageRecordId,
  work: null,
  publisher: null,
  state: 'pending',
  plannedAt: '2026-10-30T01:00:00.000Z',
  overdueMilliseconds: 3 * 60 * 60 * 1_000,
  latestFailureAt: '2026-10-30T00:30:00.000Z',

  failureSummary: 'REPORT_DELETE_FAILED',
  pendingReportCount: 3,
  scheduling: false,
};

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => { setClientLocale('en'); });
});

describe('ScriptReviewReportCleanupSection', () => {
  it('presents a deleted package issue and retries it through its own route', async () => {
    render(<ScriptReviewReportCleanupSection items={[item]} />);

    const section = screen.getByRole('region', { name: 'Script analysis report cleanup' });
    expect(within(section).getByRole('heading', { name: 'Script analysis report cleanup' }))
      .toBeInTheDocument();
    expect(within(section).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Item', 'Status', 'Scheduled', 'Overdue', 'Reports awaiting deletion', 'Latest failure', 'Actions',
    ]);
    const [, row] = within(section).getAllByRole('row');
    expect(within(row!).getAllByRole('cell').slice(0, 6).map((cell) => cell.textContent)).toEqual([
      '—Script analysis reports of deleted contentNo linked package',
      'Awaiting deletion',
      expect.any(String),
      '3 hours',
      '3',
      expect.stringMatching(/^REPORT_DELETE_FAILED/u),
    ]);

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

  it('says a task is scheduling instead of offering another recovery', () => {
    render(<ScriptReviewReportCleanupSection items={[{ ...item, scheduling: true }]} />);

    expect(screen.getByText('Scheduling')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retry cleanup|Scheduling/u })).toBeNull();
  });

  it('keeps conflict diagnostics beside a notice that follows the active locale', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify({
      schemaVersion: 1,
      data: { code: 'CLEANUP_STATE_CONFLICT', message: 'Private cleanup diagnostic' },
    }), { status: 409, headers: { 'X-Workshop-Failure-Id': failureId } }));
    const onReadModelChanged = vi.fn(async () => undefined);
    render(<LocaleProvider initialLocale="en"><ScriptReviewReportCleanupSection
      items={[item]} onReadModelChanged={onReadModelChanged}
    /></LocaleProvider>);

    fireEvent.click(screen.getByRole('button', { name: 'Retry cleanup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm retry' }));
    expect(await screen.findByText(/Cleanup task changed/u)).toBeInTheDocument();
    expect(onReadModelChanged).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Retry cleanup' })).toBeEnabled();
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u')))
      .toHaveTextContent('CLEANUP_STATE_CONFLICT');
    expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
    expect(screen.queryByText('Private cleanup diagnostic')).not.toBeInTheDocument();

    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(/清理任务状态已变化/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制诊断信息' })).toBeVisible();
    expect(screen.queryByText('Private cleanup diagnostic')).not.toBeInTheDocument();
    expect(fetchMutation).toHaveBeenCalledOnce();
  });

  it('keeps registration committed when its read-model refresh fails', async () => {
    fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify(
      workshopScriptReviewReportCleanupReprocessResponseCodec.encode({
        result: 'reprocessing_scheduled', view: null,
      }),
    )));
    const onReadModelChanged = vi.fn(async () => { throw new Error('Refresh unavailable'); });
    render(<ScriptReviewReportCleanupSection items={[item]} onReadModelChanged={onReadModelChanged} />);

    fireEvent.click(screen.getByRole('button', { name: 'Retry cleanup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm retry' }));
    expect(await screen.findByText(/Scheduled\. Refresh/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scheduled' })).toBeDisabled();
    expect(screen.queryByText('Diagnostics')).not.toBeInTheDocument();
    expect(fetchMutation).toHaveBeenCalledOnce();
  });

  it('collapses a clear lane to one line', () => {
    render(<ScriptReviewReportCleanupSection items={[]} />);

    const section = screen.getByRole('region', { name: 'Script analysis report cleanup' });
    expect(section).toHaveTextContent('Script analysis report cleanupNo report cleanup needs attention.');
    expect(within(section).queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('cleanup item owners', () => {
  const workRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39d03';
  const ownerId = `pub_v1_${'a'.repeat(32)}`;
  const upload = {
    uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac39d04',
    work: { packageRecordId: workRecordId, packageId: `mod:${ownerId}.thunder`, title: '雷劫重制' },
    publisher: { publisherId: ownerId, displayName: '雷霆工作室', username: 'thunder' },
    state: 'processing',
    plannedAt: '2026-11-11T02:00:00.000Z',
    overdueMilliseconds: 3 * 60 * 60 * 1_000,
    scheduling: false,
  };

  it('names the work and its publisher, linking to their pages', () => {
    render(<UploadCleanupSection items={[upload]} />);

    const [, row] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(row!).getByRole('link', { name: '雷劫重制' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${workRecordId}`);
    expect(within(row!).getByRole('link', { name: '雷霆工作室' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${ownerId}`);
    expect(row).toHaveTextContent('Image uploadfor 雷劫重制 · by 雷霆工作室');
    expect(row).not.toHaveTextContent(upload.work.packageId);
  });

  it('names an unpublished work without linking to versions it does not have', () => {
    render(<UploadCleanupSection items={[{ ...upload, work: { ...upload.work, title: null }, publisher: null }]} />);

    const [, row] = within(screen.getByRole('table')).getAllByRole('row');
    expect(row).toHaveTextContent('for an unpublished work');
    expect(within(row!).queryByRole('link')).toBeNull();
  });

  it('names the item in the viewer\'s language', () => {
    render(<LocaleProvider initialLocale="en"><UploadCleanupSection items={[upload]} /></LocaleProvider>);
    act(() => { setClientLocale('zh'); });

    const [, row] = within(screen.getByRole('table')).getAllByRole('row');
    expect(row).toHaveTextContent('所属作品 雷劫重制 · 发布者 雷霆工作室');
    expect(row).not.toHaveTextContent(/Image upload|for |by /u);
  });
});

describe('CleanupLaneSummary', () => {
  it('counts each lane, links to it, and marks a lane still loading', () => {
    render(<CleanupLaneSummary lanes={{
      uploads: undefined,
      privateObjects: { items: [], nextCursor: null },
      publications: { items: [{ ...item, overdueMilliseconds: 26 * 60 * 60 * 1_000 }], nextCursor: { plannedAt: '' } },
      scriptReviewReports: { items: [item], nextCursor: null },
    }} />);

    const lanes = within(screen.getByRole('navigation', { name: 'Cleanup lanes' })).getAllByRole('link');
    expect(lanes.map((lane) => [lane.textContent, lane.getAttribute('href')])).toEqual([
      ['—Expired upload cleanup', '#cleanup-uploads'],
      ['1+Publication asset cleanup1 failing', '#cleanup-publications'],
      ['0Private asset reclamationNothing stalled', '#cleanup-private-objects'],
      ['1Script analysis report cleanup1 failing', '#cleanup-script-review-reports'],
    ]);
  });
});

describe('cleanup lanes', () => {
  const shared = {
    work: null,
    publisher: null,
    plannedAt: '2026-10-30T01:00:00.000Z',
    overdueMilliseconds: 3 * 60 * 60 * 1_000,
    scheduling: false,
  } as const;
  const failure = { latestFailureAt: null, failureSummary: null } as const;
  const id = '019b1022-8a8e-7a86-96e8-3d458ac39d02';

  // Each lane answers at its own schema version; a success must read as one.
  it.each([
    ['upload', () => <UploadCleanupSection items={[{ ...shared, uploadIntentId: id, state: 'failed' }]} />,
      workshopUploadCleanupReprocessResponseCodec.encode({ result: 'reprocessing_scheduled', view: null })],
    ['private object', () => <PrivateObjectCleanupSection items={[{ ...shared, ...failure, privateObjectId: id, state: 'active' }]} />,
      workshopPrivateObjectCleanupReprocessResponseCodec.encode({ result: 'reprocessing_scheduled', view: null })],
    ['publication', () => <PublicationCleanupSection items={[{ ...shared, ...failure, cleanupBatchId: id, state: 'failed' }]} />,
      workshopPublicationCleanupReprocessResponseCodec.encode({ result: 'reprocessing_scheduled', view: null })],
    ['script review report', () => <ScriptReviewReportCleanupSection items={[item]} />,
      workshopScriptReviewReportCleanupReprocessResponseCodec.encode({ result: 'reprocessing_scheduled', view: null })],
  ])('confirms a %s retry the server accepted', async (_lane, renderLane, body) => {
    fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 201 }));
    render(renderLane());

    fireEvent.click(screen.getByRole('button', { name: 'Retry cleanup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm retry' }));
    expect(await screen.findByText('Retry scheduled.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scheduled' })).toBeDisabled();
  });
});
