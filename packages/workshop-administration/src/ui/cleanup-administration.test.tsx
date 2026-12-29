/** @vitest-environment jsdom */

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';

import {
  workshopPrivateObjectCleanupReprocessResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopScriptReviewReportCleanupReprocessResponseCodec,
  workshopUploadCleanupReprocessResponseCodec,
  type WorkshopScriptReviewReportCleanupItemV2,
} from '@daoyuan/workshop-administration/domain';

import {
  CleanupLaneSummary,
  PrivateObjectCleanupSection,
  PublicationCleanupSection,
  ScriptReviewReportCleanupSection,
  UploadCleanupSection,
} from './cleanup-administration';
import { messages } from './cleanup-messages';
import { messages as sharedMessages } from './shared-messages';

const tIn = (locale: Locale) => (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, locale, key, parameters);
const t = tIn('en');
const tZh = tIn('zh');
const RETRY = t('cleanupreprocessaction.reprocess');
const CONFIRM_RETRY = t('cleanupreprocessaction.confirmReprocessing');
const SCHEDULED = t('cleanupreprocessaction.registered');
const REPORT_LANE = t('scriptreviewreportcleanupsection.scriptAnalysisReportCleanup');
const diagnosticsCopy = {
  summary: diagnosticsMessages.en.diagnostics,
  sendAutomatically: diagnosticsUploadMessages.en.sendAutomatically,
  copy: { en: diagnosticsMessages.en.copyDiagnostics, zh: diagnosticsMessages.zh.copyDiagnostics },
} as const;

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

async function retry() {
  fireEvent.click(screen.getByRole('button', { name: RETRY }));
  fireEvent.click(screen.getByRole('button', { name: CONFIRM_RETRY }));
}

/** The client request ID the `index`th reprocess request carried. */
function requestIdOf(index: number): string {
  const body = JSON.parse(String(fetchMutation.mock.calls[index]?.[1]?.body)) as { data: { clientRequestId: string } };
  return body.data.clientRequestId;
}

beforeEach(() => {
  fetchMutation.mockClear();
  vi.stubGlobal('fetch', fetchMutation);
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => { setClientLocale('en'); });
});

describe('ScriptReviewReportCleanupSection', () => {
  it('heads a stalled lane with its title and columns', () => {
    render(<ScriptReviewReportCleanupSection items={[item]} />);

    const section = screen.getByRole('region', { name: REPORT_LANE });
    expect(within(section).getByRole('heading', { name: REPORT_LANE })).toBeInTheDocument();
    expect(within(section).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      t('cleanuprow.item'),
      t('cleanuprow.status'),
      t('cleanuprow.scheduled'),
      t('cleanuprow.delayed'),
      t('cleanuprow.pendingReports'),
      t('cleanuprow.latestFailure'),
      t('cleanuprow.actions'),
    ]);
  });

  it('presents a deleted package issue in its row', () => {
    render(<ScriptReviewReportCleanupSection items={[item]} />);

    const [, row] = within(screen.getByRole('region', { name: REPORT_LANE })).getAllByRole('row');
    const [identity, state, , overdue, reports, failure] = within(row!).getAllByRole('cell');
    expect(within(identity!).getByText(t('scriptreviewreportcleanupsection.analysisReportsOfADeletedPackage')))
      .toBeInTheDocument();
    expect(within(identity!).getByText(t('cleanuprow.noLinkedWork'))).toBeInTheDocument();
    expect(state).toHaveTextContent(t('scriptreviewreportstatelabels.awaitingDeletion'));
    // The delay is worded from the hours overdue.
    expect(overdue).toHaveTextContent(t('formatdelay.hours', { value1: '3' }));
    expect(reports).toHaveTextContent('3');
    expect(within(failure!).getByText('REPORT_DELETE_FAILED')).toBeInTheDocument();
  });

  it('retries a deleted package issue through its own route', async () => {
    render(<ScriptReviewReportCleanupSection items={[item]} />);

    await retry();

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

    expect(screen.getByText(t('cleanupreprocessaction.scheduling'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: RETRY })).toBeNull();
    expect(screen.queryByRole('button', { name: t('cleanupreprocessaction.scheduling') })).toBeNull();
  });

  describe('when the retry conflicts', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    const onReadModelChanged = vi.fn(async () => undefined);

    /** `canReport`: whether the deployment can send diagnostics, as the Workshop shell declares it. */
    async function conflictedRetry(canReport = false) {
      fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify({
        schemaVersion: 1,
        data: { code: 'CLEANUP_STATE_CONFLICT', message: 'Private cleanup diagnostic' },
      }), { status: 409, headers: { 'X-Workshop-Failure-Id': failureId } }));
      render(<LocaleProvider initialLocale="en"><DiagnosticsUploadAvailability available={canReport}>
        <ScriptReviewReportCleanupSection items={[item]} onReadModelChanged={onReadModelChanged} />
      </DiagnosticsUploadAvailability></LocaleProvider>);
      await retry();
      await screen.findByText(translate(sharedMessages, 'en', 'conflictmessages.cleanupStateChangedRefreshAndRetry'));
    }

    beforeEach(() => onReadModelChanged.mockClear());

    it('says the task changed, refreshes the lane and offers the retry again', async () => {
      await conflictedRetry();

      expect(onReadModelChanged).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', { name: RETRY })).toBeEnabled();
      expect(fetchMutation).toHaveBeenCalledOnce();
    });

    it('keeps the failure ID and code in the diagnostics, never the server message', async () => {
      await conflictedRetry();

      fireEvent.click(screen.getByText(diagnosticsCopy.summary));
      expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent('CLEANUP_STATE_CONFLICT');
      expect(screen.getByRole('button', { name: diagnosticsCopy.copy.en })).toBeVisible();
      expect(screen.queryByText('Private cleanup diagnostic')).not.toBeInTheDocument();
    });

    describe('diagnostics sending', () => {
      afterEach(() => {
        // Unmount first: the switch follows the stored preference.
        cleanup();
        writeErrorReportingPreference(false);
      });

      it('keeps a conflict the transport does not report copy-only, even with diagnostics on', async () => {
        writeErrorReportingPreference(true);
        await conflictedRetry(true);

        fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));

        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: diagnosticsCopy.copy.en })).toBeVisible();
      });

      it('offers no switch when the deployment cannot send diagnostics', async () => {
        await conflictedRetry(false);

        fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));

        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: diagnosticsCopy.copy.en })).toBeVisible();
      });
    });

    it('rewords the notice when the active locale changes', async () => {
      await conflictedRetry();
      fireEvent.click(screen.getByText(diagnosticsCopy.summary));

      act(() => { setClientLocale('zh'); });

      expect(screen.getByText(translate(sharedMessages, 'zh', 'conflictmessages.cleanupStateChangedRefreshAndRetry'))).toBeInTheDocument();
      expect(screen.getByRole('button', { name: diagnosticsCopy.copy.zh })).toBeVisible();
      expect(screen.queryByText('Private cleanup diagnostic')).not.toBeInTheDocument();
      expect(fetchMutation).toHaveBeenCalledOnce();
    });
  });

  describe('when the retry fails on the server', () => {
    const failureId = '6f1d2c3b-4a59-4e68-8d7c-1b2a3c4d5e6f';

    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
    });

    it('sends the failure under the diagnostic ID its report shows when diagnostics are turned on', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify({
        schemaVersion: 1,
        data: { code: 'SERVICE_UNAVAILABLE', message: 'Private cleanup diagnostic' },
      }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } }));
      render(<LocaleProvider initialLocale="en"><DiagnosticsUploadAvailability available>
        <ScriptReviewReportCleanupSection items={[item]} />
      </DiagnosticsUploadAvailability></LocaleProvider>);
      await retry();
      fireEvent.click(await screen.findByText(diagnosticsCopy.summary, { selector: 'summary' }));
      expect(screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'))).toBeInTheDocument();

      fireEvent.click(screen.getByRole('switch', { name: diagnosticsCopy.sendAutomatically }));

      await waitFor(() => expect(reporter.reports).toHaveLength(1));
      expect(reporter.reports[0]?.failure).toMatchObject({ failureId, subsystem: 'administration', operation: 'reprocess_script_review_report_cleanup' });
    });
  });

  it('keeps registration committed when its read-model refresh fails', async () => {
    fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify(
      workshopScriptReviewReportCleanupReprocessResponseCodec.encode({
        result: 'reprocessing_scheduled', view: null,
      }),
    )));
    const onReadModelChanged = vi.fn(async () => { throw workshopDataMismatch('refresh unavailable', { subsystem: 'administration', operation: 'list_packages' }); });
    render(<ScriptReviewReportCleanupSection items={[item]} onReadModelChanged={onReadModelChanged} />);

    await retry();

    expect(await screen.findByText(t('cleanupreprocessaction.theLatestStateCouldNotBeLoadedReloadThe')))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: SCHEDULED })).toBeDisabled();
    expect(screen.getByText(diagnosticsCopy.summary)).toBeInTheDocument();
    expect(fetchMutation).toHaveBeenCalledOnce();
  });

  describe('after a registered retry', () => {
    /** The row once the scheduled job has run and failed again. */
    const failedAgain = { ...item, latestFailureAt: '2026-10-30T04:00:00.000Z' };

    /** Registers a retry, then shows the row as the refreshed read has it while the job is scheduling. */
    async function registerAndSchedule() {
      fetchMutation.mockResolvedValueOnce(new Response(JSON.stringify(
        workshopScriptReviewReportCleanupReprocessResponseCodec.encode({ result: 'reprocessing_scheduled', view: null }),
      ), { status: 201 }));
      const view = render(<ScriptReviewReportCleanupSection items={[item]} />);
      await retry();
      await screen.findByRole('button', { name: SCHEDULED });
      view.rerender(<ScriptReviewReportCleanupSection items={[{ ...item, scheduling: true }]} />);
      return view;
    }

    it('keeps the retry protected while its job is scheduling', async () => {
      const view = await registerAndSchedule();

      view.rerender(<ScriptReviewReportCleanupSection items={[{ ...failedAgain, scheduling: true }]} />);

      expect(screen.queryByRole('button', { name: RETRY })).toBeNull();
    });

    it('offers the retry again once the job records a newer failure', async () => {
      const view = await registerAndSchedule();

      view.rerender(<ScriptReviewReportCleanupSection items={[failedAgain]} />);

      expect(screen.getByRole('button', { name: RETRY })).toBeEnabled();
      expect(screen.queryByText(t('resultmessages.reprocessingScheduled'))).not.toBeInTheDocument();
    });

    it('sends the new retry under a new request ID', async () => {
      const view = await registerAndSchedule();
      view.rerender(<ScriptReviewReportCleanupSection items={[failedAgain]} />);

      await retry();

      await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(2));
      expect(requestIdOf(1)).not.toBe(requestIdOf(0));
    });
  });

  it('replays an unconfirmed retry under its request ID', async () => {
    fetchMutation.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<ScriptReviewReportCleanupSection items={[item]} />);
    await retry();
    await waitFor(() => expect(screen.getByRole('button', { name: RETRY })).toBeEnabled());

    await retry();

    await waitFor(() => expect(fetchMutation).toHaveBeenCalledTimes(2));
    expect(requestIdOf(1)).toBe(requestIdOf(0));
  });

  it('collapses a clear lane to one line', () => {
    render(<ScriptReviewReportCleanupSection items={[]} />);

    const section = screen.getByRole('region', { name: REPORT_LANE });
    expect(within(section).getByText(REPORT_LANE)).toBeInTheDocument();
    expect(within(section).getByText(t('scriptreviewreportcleanupsection.reportCleanupHasCompletedOrIsWaitingOrRetrying')))
      .toBeInTheDocument();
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
  const uploadRow = () => within(screen.getByRole('table')).getAllByRole('row')[1]!;

  it('links the work and its publisher to their pages', () => {
    render(<UploadCleanupSection items={[upload]} />);

    expect(within(uploadRow()).getByRole('link', { name: '雷劫重制' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${workRecordId}`);
    expect(within(uploadRow()).getByRole('link', { name: '雷霆工作室' }))
      .toHaveAttribute('href', `/workshop/admin/publishers/${ownerId}`);
    expect(uploadRow()).not.toHaveTextContent(upload.work.packageId);
  });

  it('names the item and whose it is', () => {
    render(<UploadCleanupSection items={[upload]} />);

    expect(within(uploadRow()).getByText(t('cleanupkind.upload'))).toBeInTheDocument();
    expect(uploadRow()).toHaveTextContent(`${t('cleanuprow.for')} 雷劫重制 · ${t('cleanuprow.by')} 雷霆工作室`);
  });

  it('names an unpublished work without linking to versions it does not have', () => {
    render(<UploadCleanupSection items={[{ ...upload, work: { ...upload.work, title: null }, publisher: null }]} />);

    expect(uploadRow()).toHaveTextContent(`${t('cleanuprow.for')} ${t('cleanuprow.unpublishedWork')}`);
    expect(within(uploadRow()).queryByRole('link')).toBeNull();
  });

  it('names the item in the viewer\'s language', () => {
    render(<LocaleProvider initialLocale="en"><UploadCleanupSection items={[upload]} /></LocaleProvider>);
    act(() => { setClientLocale('zh'); });

    expect(within(uploadRow()).getByText(tZh('cleanupkind.upload'))).toBeInTheDocument();
    expect(uploadRow()).toHaveTextContent(`${tZh('cleanuprow.for')} 雷劫重制 · ${tZh('cleanuprow.by')} 雷霆工作室`);
    expect(uploadRow()).not.toHaveTextContent(t('cleanupkind.upload'));
  });
});

describe('CleanupLaneSummary', () => {
  function renderSummary() {
    render(<CleanupLaneSummary lanes={{
      uploads: undefined,
      privateObjects: { items: [], nextCursor: null },
      publications: { items: [{ ...item, overdueMilliseconds: 26 * 60 * 60 * 1_000 }], nextCursor: { plannedAt: '' } },
      scriptReviewReports: { items: [item], nextCursor: null },
    }} />);
    return within(screen.getByRole('navigation', { name: t('cleanuplanes.label') })).getAllByRole('link');
  }

  it('links to each lane in the page\'s order', () => {
    expect(renderSummary().map((lane) => lane.getAttribute('href'))).toEqual([
      '#cleanup-uploads',
      '#cleanup-publications',
      '#cleanup-private-objects',
      '#cleanup-script-review-reports',
    ]);
  });

  it.each([
    ['a lane still loading with a dash', 0, '—', t('uploadcleanupsection.expiredUploadCleanup'), null],
    ['a lane with more pages with a plus', 1, '1+', t('publicationcleanupsection.publicationAssetCleanup'),
      t('cleanuplanes.failing', { count: '1' })],
    ['a clear lane as nothing stalled', 2, '0', t('privateobjectcleanupsection.privateAssetReclamation'),
      t('cleanuplanes.clear')],
    ['a failing lane by its failures', 3, '1', REPORT_LANE, t('cleanuplanes.failing', { count: '1' })],
  ])('counts %s', (_case, index, count, title, meta) => {
    const lane = renderSummary()[index]!;

    expect(within(lane).getByText(count)).toBeInTheDocument();
    expect(within(lane).getByText(title)).toBeInTheDocument();
    if (meta === null) {
      // A lane not read yet claims no clear state.
      expect(lane).not.toHaveTextContent(t('cleanuplanes.clear'));
    } else {
      expect(within(lane).getByText(meta)).toBeInTheDocument();
    }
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

    await retry();

    expect(await screen.findByText(t('resultmessages.reprocessingScheduled'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SCHEDULED })).toBeDisabled();
  });
});
