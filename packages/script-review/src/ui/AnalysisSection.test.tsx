/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import {
  scriptReviewAnalysisViewDataSchemaV1,
  type ScriptReviewAnalysisView,
  type ScriptReviewAvailableAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import type { ScriptReviewDecisionRecord } from '@daoyuan/script-review/domain/decision-evidence';
import {
  availableAnalysisViewFixture,
  failedAnalysisViewFixture,
  scriptReviewReportFixtureIds,
  scriptReviewSandboxFailureFixture,
  scriptReviewViewTokenFixture as viewToken,
} from '@daoyuan/script-review/testing/report-fixtures';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScriptReviewAnalysisSection } from './AnalysisSection';
import { useScriptReviewAnalysis, type ScriptReviewAnalysis } from './data/hooks';
import { presentScriptReviewFailure } from './failure-presentation';
import { formatScriptReviewStageList, scriptReviewIntlLocale } from './format';
import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';

const { attemptId, submissionId, laterAttemptId } = scriptReviewReportFixtureIds;
const recordedAt = '2026-10-29T08:30:00.000Z';

type AttemptOrigin = NonNullable<ScriptReviewAvailableAnalysisView['attempt']>['origin'];
type Message = (key: ScriptReviewMessageKey, parameters?: MessageParameters) => string;

afterEach(async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
    setClientLocale('en');
  });
  vi.unstubAllGlobals();
});

/** The section as the Review page mounts it, loading its view from the private Review API. */
function ReviewPageAnalysis() {
  const analysis = useScriptReviewAnalysis(submissionId);
  return <ScriptReviewAnalysisSection analysis={analysis} submissionId={submissionId} />;
}

function available(overrides: Partial<ScriptReviewAvailableAnalysisView> = {}): ScriptReviewAnalysisView {
  return scriptReviewAnalysisViewDataSchemaV1.parse(availableAnalysisViewFixture(overrides));
}

function record(overrides: Partial<ScriptReviewDecisionRecord> = {}): ScriptReviewDecisionRecord {
  return {
    shown: { kind: 'attempt', attemptId, status: 'completed', report: 'present' },
    atDecision: { kind: 'attempt', attemptId, status: 'completed' },
    recordedAt,
    ...overrides,
  };
}

function renderSection(locale: Locale, analysis: Partial<ScriptReviewAnalysis>) {
  act(() => setClientLocale(locale));
  const reload = vi.fn(async () => undefined);
  render(
    <LocaleProvider>
      <ScriptReviewAnalysisSection
        analysis={{ view: null, error: null, reload, ...analysis }}
        submissionId={submissionId}
      />
    </LocaleProvider>,
  );
  const message: Message = (key, parameters) => translate(scriptReviewMessages, locale, key, parameters);
  const panel = () => screen.getByRole('region', { name: message('panel.title') });
  const decisionRecord = () => within(panel()).getByRole('region', { name: message('record.heading') });
  return { reload, message, panel, decisionRecord };
}

describe.each(['en', 'zh'] as const)('ScriptReviewAnalysisSection in %s', (locale) => {
  it('shows nothing for a scriptless submission', () => {
    renderSection(locale, { view: { state: 'not_applicable' } });
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('announces the analysis while it loads', () => {
    const { panel, message } = renderSection(locale, {});
    expect(within(panel()).getByRole('status')).toHaveTextContent(message('section.loading'));
  });

  it('offers a reload when the analysis could not be loaded', async () => {
    const { panel, message, reload } = renderSection(locale, {
      error: new WorkshopDataError('request-failed', 'The network connection was interrupted.'),
    });
    expect(within(panel()).getByRole('alert')).toHaveTextContent(message('section.loadFailed'));
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: message('section.reload') }));
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the analysis loaded earlier beside a failed refresh', async () => {
    const { panel, message, reload } = renderSection(locale, {
      view: available(),
      error: new WorkshopDataError('http-status', 'Unavailable', 503),
    });
    expect(within(panel()).getAllByRole('status').some(
      (notice) => notice.textContent?.includes(message('section.stale')),
    )).toBe(true);
    expect(panel()).not.toHaveTextContent(message('completion.incomplete'));
    await act(async () => {
      fireEvent.click(within(panel()).getByRole('button', { name: message('section.reload') }));
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('says when the analysis records could not be read', () => {
    const { panel, message } = renderSection(locale, {
      view: { state: 'unavailable', viewToken, decisionRecord: null },
    });
    expect(panel()).toHaveTextContent(message('section.unavailable'));
    expect(within(panel()).queryByRole('region', { name: message('record.heading') })).toBeNull();
    expect(within(panel()).queryByRole('button')).toBeNull();
  });

  it('still shows the recorded decision evidence when the analysis records could not be read', () => {
    const { panel, message, decisionRecord } = renderSection(locale, {
      view: { state: 'unavailable', viewToken, decisionRecord: record({ shown: { kind: 'unavailable' }, atDecision: { kind: 'unavailable' } }) },
    });
    expect(panel()).toHaveTextContent(message('section.unavailable'));
    expect(decisionRecord()).toHaveTextContent(message('record.shownUnavailable'));
    expect(decisionRecord()).toHaveTextContent(message('record.atDecisionUnavailable'));
  });

  it('shows the recorded decision evidence above the latest analysis', () => {
    const { panel, message, decisionRecord } = renderSection(locale, { view: available({ decisionRecord: record() }) });
    const checks = within(panel()).getByRole('region', { name: message('checks.heading') });
    expect(decisionRecord().compareDocumentPosition(checks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel()).toHaveTextContent(attemptId);
  });

  it.each([
    [
      'a decision that named no view',
      record({ shown: { kind: 'not_shown' }, atDecision: { kind: 'no_attempt' } }),
      ['record.notShown', 'record.noAttempt'],
    ],
    [
      'a view without an attempt',
      record({ shown: { kind: 'no_attempt' }, atDecision: { kind: 'no_attempt' } }),
      ['record.noAttempt'],
    ],
    [
      'a view that could not be verified',
      record({ shown: { kind: 'unavailable' }, atDecision: { kind: 'unavailable' } }),
      ['record.shownUnavailable', 'record.atDecisionUnavailable'],
    ],
    [
      'a shown report',
      record(),
      ['attemptStatus.completed', 'record.report.present'],
    ],
    [
      'a report that could not be loaded',
      record({ shown: { kind: 'attempt', attemptId, status: 'completed', report: 'unavailable' } }),
      ['attemptStatus.completed', 'record.report.unavailable'],
    ],
    [
      'a failed attempt without a report',
      record({
        shown: { kind: 'attempt', attemptId, status: 'failed', report: 'none' },
        atDecision: { kind: 'attempt', attemptId, status: 'failed' },
      }),
      ['attemptStatus.failed', 'record.report.none'],
    ],
  ] as const)('records %s', (_label, evidence, keys) => {
    const { message, decisionRecord } = renderSection(locale, { view: available({ decisionRecord: evidence }) });
    expect(decisionRecord()).toHaveTextContent(message('record.shown'));
    expect(decisionRecord()).toHaveTextContent(message('record.atDecision'));
    for (const key of keys) expect(decisionRecord()).toHaveTextContent(message(key));
  });

  it('names the attempt shown and the latest attempt when the decision committed', () => {
    const { message, decisionRecord } = renderSection(locale, {
      view: available({
        decisionRecord: record({
          shown: { kind: 'attempt', attemptId, status: 'pending', report: 'none' },
          atDecision: { kind: 'attempt', attemptId: laterAttemptId, status: 'running' },
        }),
      }),
    });
    expect(decisionRecord()).toHaveTextContent(`${message('record.attempt')} …${attemptId.slice(-12)} · ${message('attemptStatus.pending')}`);
    expect(decisionRecord()).toHaveTextContent(`${message('record.attempt')} …${laterAttemptId.slice(-12)} · ${message('attemptStatus.running')}`);
  });

  it('formats when the evidence was recorded in the page locale', () => {
    const { decisionRecord } = renderSection(locale, { view: available({ decisionRecord: record() }) });
    const formatted = new Intl.DateTimeFormat(scriptReviewIntlLocale(locale), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(recordedAt));
    expect(within(decisionRecord()).getByText(formatted)).toHaveAttribute('datetime', recordedAt);
  });

  const bypassedStages: ('original_scan' | 'derived_scan')[] = ['original_scan', 'derived_scan'];
  it.each<[string, AttemptOrigin, (message: Message) => Readonly<{ text: string; shown: boolean }>]>([
    ['an initial attempt', { reason: 'initial' }, (message) => ({ text: message('origin.retry'), shown: false })],
    ['a plain retry', { reason: 'retry', bypassedStages: [] }, (message) => ({ text: message('origin.retry'), shown: true })],
    ['a retry skipping stages', { reason: 'retry', bypassedStages }, (message) => ({
      text: message('origin.retryBypassing', { stages: formatScriptReviewStageList(locale, bypassedStages) }),
      shown: true,
    })],
  ])('describes the origin of %s', (_label, origin, expected) => {
    const { panel, message } = renderSection(locale, {
      view: available({
        attempt: { attemptId, status: 'pending', failure: null, origin },
        report: { kind: 'none' },
      }),
    });
    expect(within(panel()).getByRole('status')).toHaveTextContent(message('state.pending'));
    const { text, shown } = expected(message);
    if (shown) expect(panel()).toHaveTextContent(text);
    else expect(panel()).not.toHaveTextContent(text);
  });

  it('says when a script submission has no analysis attempt yet', () => {
    const { panel, message } = renderSection(locale, { view: available({ attempt: null, report: { kind: 'none' } }) });
    expect(panel()).toHaveTextContent(message('state.noAttempt'));
  });

  it('reloads a view without an attempt to show the first attempt once admission queues it', async () => {
    const queued = { attemptId, status: 'pending', failure: null, origin: { reason: 'initial' } } as const;
    const views = [
      available({ attempt: null, report: { kind: 'none' } }),
      available({ attempt: queued, report: { kind: 'none' } }),
    ];
    vi.stubGlobal('fetch', async () => (
      Response.json({ schemaVersion: 1, data: views.length > 1 ? views.shift() : views[0] })
    ));
    act(() => setClientLocale(locale));
    render(
      <LocaleProvider>
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <ReviewPageAnalysis />
        </SWRConfig>
      </LocaleProvider>,
    );
    const message = (key: ScriptReviewMessageKey) => translate(scriptReviewMessages, locale, key);
    const panel = () => screen.getByRole('region', { name: message('panel.title') });
    await screen.findByText(message('state.noAttempt'));

    fireEvent.click(within(panel()).getByRole('button', { name: message('section.reload') }));

    expect(await within(panel()).findByText(message('state.pending'))).toBeInTheDocument();
  });

  it('offers no retry without a retry offer', () => {
    const { panel, message } = renderSection(locale, {
      view: scriptReviewAnalysisViewDataSchemaV1.parse(failedAnalysisViewFixture({ retry: null })),
    });
    const failure = within(panel()).getByRole('alert');
    expect(failure).toHaveTextContent(scriptReviewSandboxFailureFixture.code);
    expect(failure).toHaveTextContent(presentScriptReviewFailure(scriptReviewSandboxFailureFixture.code, locale));
    expect(failure).not.toHaveTextContent(scriptReviewSandboxFailureFixture.safeMessage);
    expect(within(panel()).queryByRole('region', { name: message('retry.heading') })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: message('retry.action') })).toBeNull();
  });
});
