/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { ScriptReviewAttemptStatus, ScriptReviewFailureDataV1 } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewReportDataV1 } from '@daoyuan/script-review/domain/report';
import type { ScriptReviewReportAvailability } from '@daoyuan/script-review/domain/report-view';
import {
  bypassedScriptReviewReport,
  cleanScriptReviewReport,
  completedScriptReviewReport,
  partialScriptReviewReport,
  precheckFailedScriptReviewReport,
  scriptReviewClassificationFailureFixture,
  scriptReviewReportFixtureIds,
  scriptReviewReportWriteFailureFixture,
} from '@daoyuan/script-review/testing/report-fixtures';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';
import { ScriptReviewReportPanel } from './ReportPanel';

const { attemptId, badgeEntryId } = scriptReviewReportFixtureIds;
const RLO = String.fromCodePoint(0x202e);

afterEach(() => { act(() => setClientLocale('en')); });

function present(report: ScriptReviewReportDataV1): ScriptReviewReportAvailability {
  return { kind: 'present', report };
}

function renderPanel(
  locale: Locale,
  attempt: Readonly<{ status: ScriptReviewAttemptStatus; failure?: ScriptReviewFailureDataV1 }> | null,
  report: ScriptReviewReportAvailability = { kind: 'none' },
) {
  act(() => setClientLocale(locale));
  render(
    <LocaleProvider>
      <ScriptReviewReportPanel input={{
        attempt: attempt === null ? null : { attemptId, status: attempt.status, failure: attempt.failure ?? null },
        report,
        scriptNames: { [badgeEntryId]: 'Round badge' },
      }} />
    </LocaleProvider>,
  );
  const message = (key: ScriptReviewMessageKey, parameters?: MessageParameters) => (
    translate(scriptReviewMessages, locale, key, parameters)
  );
  const panel = screen.getByRole('region', { name: message('panel.title') });
  const section = (name: string) => within(panel).getByRole('region', { name });
  return { panel, section, message };
}

describe.each(['en', 'zh'] as const)('ScriptReviewReportPanel in %s', (locale) => {
  it('says when no analysis is recorded', () => {
    const { panel, message } = renderPanel(locale, null);
    expect(panel).toHaveTextContent(message('state.noAttempt'));
    expect(within(panel).queryByRole('region', { name: message('checks.heading') })).toBeNull();
  });

  it.each([
    ['pending', 'state.pending'],
    ['running', 'state.running'],
  ] as const)('shows a %s attempt without a report', (status, key) => {
    const { panel, message } = renderPanel(locale, { status }, present(completedScriptReviewReport()));
    expect(within(panel).getByRole('status')).toHaveTextContent(message(key));
    expect(panel).toHaveTextContent(attemptId);
    expect(within(panel).queryByRole('article')).toBeNull();
  });

  it('presents a complete review with the Agent overview and ordered comments', () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(completedScriptReviewReport()));
    expect(panel).toHaveTextContent(message('completion.complete'));
    const agent = section(message('stage.agent_review'));
    expect(agent).toHaveTextContent(message('agent.ran'));
    expect(agent).toHaveTextContent(message('routing.scoreWithinThreshold', { score: '0.25', threshold: '1' }));
    expect(section(message('agent.overallReview'))).toHaveTextContent('Evaluates a downloaded payload.');

    const comments = section(message('comments.heading', { count: 5 }));
    const titles = [
      'Dynamic code evaluation',
      'Payload fetched before evaluation',
      'Encoded literal',
      'URL literal https://cdn.example.test/loader.js',
      'Upload of chat history',
    ];
    expect(within(comments).getAllByRole('article'))
      .toEqual(titles.map((name) => within(comments).getByRole('article', { name })));
    expect(within(comments).getByRole('region', { name: `Round badge ${badgeEntryId}` })).toBeInTheDocument();

    const evaluation = within(comments).getByRole('article', { name: 'Dynamic code evaluation' });
    expect(evaluation).toHaveTextContent(message('risk.high'));
    expect(evaluation).toHaveTextContent(message('view.original'));
    expect(evaluation).toHaveTextContent(message('comment.location', { startLine: 4, startColumn: 3, endLine: 4, endColumn: 17 }));
    expect(evaluation).toHaveTextContent(message('comment.reportedBy', { source: 'JS-X-Ray' }));
    expect(evaluation).toHaveTextContent(message('comment.demonstrated'));
    expect(within(evaluation).getByRole('group', { name: message('comment.snippet') })).toHaveTextContent('eval(payload);');
    expect(within(comments).getByRole('article', { name: 'Payload fetched before evaluation' }))
      .toHaveTextContent(message('comment.reportedBy', { source: 'Agent' }));
    expect(within(comments).getByRole('article', { name: 'Encoded literal' }))
      .toHaveTextContent(message('view.derived', { id: 'webcrack' }));
    expect(within(comments).getByRole('article', { name: 'Upload of chat history' }))
      .toHaveTextContent(message('comment.hypothesis'));
  });

  it('distinguishes a complete review with no reported findings', () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(cleanScriptReviewReport()));
    expect(panel).toHaveTextContent(message('completion.complete'));
    expect(section(message('comments.heading', { count: 0 }))).toHaveTextContent(message('comments.none'));
    expect(within(section(message('checks.heading'))).getByText('webcrack output has the same syntax as the original source'))
      .toHaveAttribute('lang', 'en');
  });

  it('never presents a bypass as an Agent review', () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(bypassedScriptReviewReport()));
    expect(panel).toHaveTextContent(message('completion.agentBypassed'));
    const agent = section(message('stage.agent_review'));
    expect(agent).toHaveTextContent(message('agent.bypassed'));
    expect(agent).toHaveTextContent(message('agent.bypassScore', { score: '0.95', threshold: '0.9' }));
    expect(within(agent).getByText('The bypass score exceeded the threshold')).toHaveAttribute('lang', 'en');
    expect(agent).not.toHaveTextContent(message('agent.ran'));
    expect(within(panel).queryByRole('region', { name: message('agent.overallReview') })).toBeNull();
  });

  it('shows a failed attempt with partial evidence as incomplete, never as no findings', () => {
    const { panel, section, message } = renderPanel(
      locale,
      { status: 'failed', failure: scriptReviewClassificationFailureFixture },
      present(partialScriptReviewReport()),
    );
    const failure = within(panel).getByRole('alert');
    expect(failure).toHaveTextContent(message('failure.title', { stage: message('stage.classification') }));
    expect(failure).toHaveTextContent('SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE');
    expect(failure).toHaveTextContent(message('failure.retryable'));
    expect(within(failure).getByText('The risk classifier was unavailable')).toHaveAttribute('lang', 'en');
    expect(panel).toHaveTextContent(message('completion.incomplete'));
    expect(section(message('comments.heading', { count: 0 }))).toHaveTextContent(message('comments.noneIncomplete'));
    expect(panel).not.toHaveTextContent(message('comments.none'));
    expect(panel).not.toHaveTextContent(message('completion.complete'));
    expect(section(message('stage.agent_review'))).toHaveTextContent(message('routing.unclassified'));
    expect(section(message('stage.classification'))).toHaveTextContent(message('classification.none'));
  });

  it('shows that the Agent did not run after a failed precheck', () => {
    const { section, message } = renderPanel(
      locale,
      { status: 'failed', failure: { ...scriptReviewClassificationFailureFixture, code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE', stage: 'precheck' } },
      present(precheckFailedScriptReviewReport()),
    );
    const agent = section(message('stage.agent_review'));
    expect(agent).toHaveTextContent(message('agent.notRun'));
    expect(agent).toHaveTextContent(message('routing.none'));
    expect(section(message('checks.heading'))).toHaveTextContent(message('outcome.not_attempted'));
  });

  it('shows a failed attempt that saved no report', () => {
    const { panel, message } = renderPanel(locale, { status: 'failed', failure: scriptReviewReportWriteFailureFixture });
    expect(within(panel).getByRole('alert')).toHaveTextContent(message('failure.title', { stage: message('stage.report') }));
    expect(panel).toHaveTextContent(message('state.failedWithoutReport'));
    expect(within(panel).queryByRole('region', { name: message('checks.heading') })).toBeNull();
  });

  it('shows that a recorded report could not be loaded', () => {
    const { panel, message } = renderPanel(
      locale,
      { status: 'failed', failure: scriptReviewClassificationFailureFixture },
      { kind: 'unavailable' },
    );
    expect(panel).toHaveTextContent(message('state.unavailable'));
    expect(within(panel).getByRole('alert')).toHaveTextContent('SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE');
    expect(within(panel).queryByRole('region', { name: message('checks.heading') })).toBeNull();
  });

  it('never shows a completed attempt as clean without its report', () => {
    const { panel, message } = renderPanel(locale, { status: 'completed' });
    expect(panel).toHaveTextContent(message('state.unavailable'));
    expect(panel).not.toHaveTextContent(message('completion.complete'));
    expect(within(panel).queryByRole('alert')).toBeNull();
  });

  it('marks hidden characters in a snippet and flags the comment', () => {
    const report = completedScriptReviewReport();
    const marked = {
      ...report,
      comments: report.comments.map((comment) => (
        comment.title === 'Dynamic code evaluation' ? { ...comment, snippet: `eval(payload${RLO});` } : comment
      )),
    };
    const { panel, message } = renderPanel(locale, { status: 'completed' }, present(marked));
    const evaluation = within(panel).getByRole('article', { name: 'Dynamic code evaluation' });
    expect(evaluation).toHaveTextContent(message('comment.hidden'));
    expect(within(evaluation).getByText('⟨U+202E⟩')).toBeInTheDocument();
    expect(evaluation.textContent).not.toContain(RLO);
  });
});

describe('ScriptReviewReportPanel prose', () => {
  it('renders model prose without raw HTML, images or links outside the report', () => {
    const report = completedScriptReviewReport();
    const { section } = renderPanel('en', { status: 'completed' }, present({
      ...report,
      overallReview: 'Overview <script>alert(1)</script> ![tracker](https://evil.example/x.png) [approve](#approve)',
    }));
    const overview = section('Overall review');
    expect(within(overview).queryByRole('img')).toBeNull();
    // Raw HTML is dropped, so no script element exists to run.
    expect(overview.querySelector('script')).toBeNull();
    expect(within(overview).getByRole('link', { name: 'approve' }))
      .toHaveAttribute('href', `#script-review-${attemptId}-overall-approve`);
  });
});
