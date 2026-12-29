/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { ScriptReviewAttemptStatus, ScriptReviewFailureDataV1 } from '@daoyuan/script-review/domain/attempt';
import { scriptReviewReportDataSchemaV1, type ScriptReviewReportDataV1 } from '@daoyuan/script-review/domain/report';
import type { ScriptReviewPresentationInput } from '@daoyuan/script-review/domain/report-view';
import {
  bypassedScriptReviewReport,
  cleanScriptReviewReport,
  completedScriptReviewReport,
  partialScriptReviewReport,
  precheckFailedScriptReviewReport,
  scriptReviewClassificationFailureFixture,
  scriptReviewReportFixtureIds,
  scriptReviewReportWriteFailureFixture,
  scriptReviewScriptSourceFixtures,
} from '@daoyuan/script-review/testing/report-fixtures';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';
import { ScriptReviewAnalysisReport } from './Panel';
import { ScriptSourceProvider, type ScriptReviewSourceProps } from './ScriptSource';
import { uiMessages } from '@daoyuan/ui/messages';

const { attemptId, badgeEntryId } = scriptReviewReportFixtureIds;
const RLO = String.fromCodePoint(0x202e);
const en = (key: ScriptReviewMessageKey, parameters?: MessageParameters) => (
  translate(scriptReviewMessages, 'en', key, parameters)
);
const copyName = (key: 'copy' | 'copied') => translate(uiMessages, 'en', key);
/** Any "Show N hidden lines" / "Hide N lines" toggle. */
const contextToggle = new RegExp(
  `^(${[en('comment.expand', { count: 0 }), en('comment.collapse', { count: 0 })].map((name) => name.replace('0', '\\d+')).join('|')})$`,
  'u',
);

afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => {
    await vi.dynamicImportSettled();
    setClientLocale('en');
  });
});

/** The innermost labelled source view containing a comment. */
function codeViewOf(comment: HTMLElement): HTMLElement {
  return screen.getAllByRole('region').reverse().find((region) => region.contains(comment))!;
}

/** The completed report with the evaluation comment's snippet replaced. */
function withSnippet(snippet: string): ScriptReviewReportDataV1 {
  const report = completedScriptReviewReport();
  return {
    ...report,
    comments: report.comments.map((comment) => (
      comment.title === 'Dynamic code evaluation' ? { ...comment, snippet } : comment
    )),
  };
}

/** The value listed under a report fact's term. */
function factOf(container: HTMLElement, term: string): HTMLElement {
  const index = within(container).getAllByRole('term').findIndex((element) => element.textContent === term);
  return within(container).getAllByRole('definition')[index]!;
}

function present(report: ScriptReviewReportDataV1): ScriptReviewPresentationInput['report'] {
  return { kind: 'present', report };
}

function renderPanel(
  locale: Locale,
  attempt: Readonly<{ status: ScriptReviewAttemptStatus; failure?: ScriptReviewFailureDataV1 }> | null,
  report: ScriptReviewPresentationInput['report'] = { kind: 'none' },
) {
  act(() => setClientLocale(locale));
  render(
    <LocaleProvider>
      <ScriptReviewAnalysisReport input={{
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

describe.each(['en', 'zh'] as const)('Script Review report panel in %s', (locale) => {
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

  it('presents a complete review with the Agent overview and ordered comments', async () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(completedScriptReviewReport()));
    expect(panel).not.toHaveTextContent(message('completion.incomplete'));
    expect(within(panel).queryByRole('region', { name: message('stage.agent_review') })).toBeNull();
    const overall = section(message('agent.overallReview'));
    expect(await within(overall).findByRole('heading', { name: 'Round badge' })).toBeInTheDocument();
    expect(overall).toHaveTextContent('Evaluates a downloaded payload.');

    const comments = section(message('comments.heading', { count: 5 }));
    const titles = [
      'URL literal https://cdn.example.test/loader.js',
      'Payload fetched before evaluation',
      'Dynamic code evaluation',
      'Encoded literal',
      'Upload of chat history',
    ];
    expect(within(comments).getAllByRole('article'))
      .toEqual(titles.map((name) => within(comments).getByRole('article', { name })));
    const original = within(comments).getByRole('region', { name: `Round badge ${badgeEntryId} · ${message('view.original')}` });
    const derived = within(comments).getByRole('region', { name: `Round badge ${badgeEntryId} · ${message('view.derived', { id: 'webcrack' })}` });

    const evaluation = within(original).getByRole('article', { name: 'Dynamic code evaluation' });
    expect(evaluation).toHaveTextContent(message('risk.high'));
    expect(evaluation).toHaveTextContent(message('comment.location', { startLine: 4, startColumn: 3, endLine: 4, endColumn: 17 }));
    expect(evaluation).toHaveTextContent(message('comment.source.js-x-ray'));
    expect(evaluation).toHaveTextContent(message('comment.demonstrated'));
    expect(within(original).getByRole('group', { name: message('comment.snippet') })).toHaveTextContent('eval(payload);');
    expect(within(comments).getByRole('article', { name: 'Payload fetched before evaluation' }))
      .toHaveTextContent(message('comment.source.agent'));
    expect(within(derived).getByRole('article', { name: 'Encoded literal' })).toBeInTheDocument();
    expect(within(comments).getByRole('article', { name: 'Upload of chat history' }))
      .toHaveTextContent(message('comment.hypothesis'));
  });

  it('distinguishes a complete review with no reported findings', () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(cleanScriptReviewReport()));
    expect(panel).not.toHaveTextContent(message('completion.incomplete'));
    expect(section(message('comments.heading', { count: 0 }))).toHaveTextContent(message('comments.none'));
    expect(section(message('checks.heading'))).not.toHaveTextContent('webcrack output has the same syntax as the original source');
  });

  it('never presents a bypass as an Agent review', () => {
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(bypassedScriptReviewReport()));
    const agent = section(message('stage.agent_review'));
    expect(agent).toHaveTextContent(message('agent.bypassed'));
    expect(agent).toHaveTextContent(message('agent.bypassScore', { score: '0.95', threshold: '0.9' }));
    expect(agent).not.toHaveTextContent('The bypass score exceeded the threshold');
    expect(within(panel).queryByRole('region', { name: message('agent.overallReview') })).toBeNull();
  });

  it('explains classification delegated to the Agent without marking the report incomplete', async () => {
    const report = cleanScriptReviewReport();
    const detail = 'Private classification capacity diagnostic';
    const delegated = scriptReviewReportDataSchemaV1.parse({
      ...report,
      classification: null,
      stages: { ...report.stages, classification: { outcome: 'not_applicable', detail } },
    });
    const { panel, section, message } = renderPanel(locale, { status: 'completed' }, present(delegated));
    const classification = section(message('stage.classification'));
    expect(classification).toHaveTextContent(message('classification.delegated'));
    expect(classification).not.toHaveTextContent(message('classification.none'));
    expect(within(classification).queryByRole('meter')).toBeNull();
    expect(panel).not.toHaveTextContent(message('completion.incomplete'));
    expect(section(message('agent.overallReview'))).toBeVisible();
    expect(panel).not.toHaveTextContent(detail);

    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fireEvent.click(within(panel).getByText(message('details.heading')));
    fireEvent.click(within(panel).getByRole('button', { name: message('details.copyDiagnostics') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(detail)));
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
    expect(failure).not.toHaveTextContent(scriptReviewClassificationFailureFixture.safeMessage);
    expect(panel).toHaveTextContent(message('completion.incomplete'));
    expect(section(message('comments.heading', { count: 0 }))).toHaveTextContent(message('comments.noneIncomplete'));
    expect(panel).not.toHaveTextContent(message('comments.none'));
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

  it.each([
    ['routing.unclassified', partialScriptReviewReport],
    ['routing.scoreWithinThreshold', completedScriptReviewReport],
  ] as const)('explains with %s why the Agent was expected when it did not run', (key, build) => {
    const { section, message } = renderPanel(locale, { status: 'completed' }, present({
      ...build(),
      agent: { kind: 'not_run', reason: 'The Agent was unavailable' },
      overallReview: null,
    }));
    expect(section(message('stage.agent_review'))).toHaveTextContent(message(key, { score: '0.25', threshold: '1' }));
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
    expect(within(panel).queryByRole('alert')).toBeNull();
  });

  it('marks hidden characters in a snippet and flags its code block', () => {
    const { panel, message } = renderPanel(locale, { status: 'completed' }, present(withSnippet(`eval(payload${RLO});`)));
    const code = codeViewOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    expect(code).toHaveTextContent(message('comment.hidden'));
    expect(within(code).getByText('⟨U+202E⟩')).toBeInTheDocument();
    expect(code.textContent).not.toContain(RLO);
  });
});

describe('Script Review report panel system failures', () => {
  it('uses a localized fallback for a new code and changes it with the active locale', () => {
    const diagnostic = 'Private English infrastructure diagnostic';
    const { panel } = renderPanel('zh', { status: 'failed', failure: {
      code: 'SCRIPT_REVIEW_FUTURE_FAILURE', stage: 'dispatch', retryable: true, safeMessage: diagnostic,
    } });
    const notice = within(panel).getByRole('alert');
    expect(notice).toHaveTextContent('此步骤未完成');
    expect(notice).not.toHaveTextContent(diagnostic);
    act(() => { setClientLocale('en'); });
    expect(notice).toHaveTextContent('This step did not complete');
    expect(notice).not.toHaveTextContent(diagnostic);
  });

  it('copies a recorded failure as the canonical report followed by its stage diagnostic', async () => {
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { panel, message } = renderPanel('en', { status: 'failed', failure: scriptReviewClassificationFailureFixture });

    fireEvent.click(within(within(panel).getByRole('alert')).getByRole('button', { name: message('details.copyDiagnostics') }));

    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const lines = writeText.mock.calls[0]![0].split('\n');
    expect(lines).toEqual(expect.arrayContaining([
      'Stage: classification',
      'Code: SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE',
      'Reason: retryable',
    ]));
    expect(lines.at(-1)).toBe(`Diagnostic: ${scriptReviewClassificationFailureFixture.safeMessage}`);
  });

  it('keeps recorded English stage diagnostics in the support copy, not the Chinese checks UI', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { panel, message } = renderPanel('zh', { status: 'completed' }, present(cleanScriptReviewReport()));
    expect(panel).not.toHaveTextContent('webcrack output has the same syntax as the original source');
    fireEvent.click(within(panel).getByText(message('details.heading')));
    fireEvent.click(within(panel).getByRole('button', { name: message('details.copyDiagnostics') }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('webcrack output has the same syntax as the original source'));
    expect(await within(panel).findByRole('button', { name: /已复制/u })).toBeInTheDocument();
  });
});

describe('Script Review report panel code blocks', () => {
  it('shows a multi-line snippet from its own lines, without an extra last line', () => {
    const report = withSnippet('first();\n\nthird();\n');
    const { panel, message } = renderPanel('en', { status: 'completed' }, present({
      ...report,
      comments: report.comments.filter(({ title }) => title === 'Dynamic code evaluation'),
    }));
    const evaluation = within(panel).getByRole('article', { name: 'Dynamic code evaluation' });
    const snippet = within(codeViewOf(evaluation)).getByRole('group', { name: message('comment.snippet') });
    const lines = [...snippet.querySelectorAll('[aria-current="location"]')];
    expect(lines.map(({ textContent }) => textContent)).toEqual(['first();', '\n', 'third();']);
  });

  it('preserves source and hidden-character markers after syntax highlighting', async () => {
    const { panel } = renderPanel('en', { status: 'completed' }, present(withSnippet(`eval(${RLO});`)));
    const code = codeViewOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    // The highlighted identifier appears separately only after the real tokenizer settles.
    await within(code).findByText('eval', { exact: true });
    expect(within(code).getByRole('mark')).toHaveTextContent('⟨U+202E⟩');
    expect(within(code).getByRole('group', { name: en('comment.snippet') })).toHaveTextContent('eval(⟨U+202E⟩);');
    expect(code.textContent).not.toContain(RLO);
  });

  it('copies a hidden character as its visible marker, never the character itself', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { panel } = renderPanel('en', { status: 'completed' }, present(withSnippet(`eval(payload${RLO});`)));
    const code = codeViewOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    fireEvent.click(within(code).getByRole('button', { name: copyName('copy') }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('eval(payload⟨U+202E⟩);'));
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining(RLO));
    expect(await within(code).findByRole('button', { name: copyName('copied') })).toBeInTheDocument();
  });
});

describe('Script Review report panel code context', () => {
  const source = ['// one', '// two', 'const payload = load();', '  eval(payload);', 'done();'].join('\n');

  function sourceReview(lineCount = 50, commentLines = [10, 35]) {
    const lines = Array.from({ length: lineCount }, (_, index) => `source_${index + 1}();`);
    const report = completedScriptReviewReport();
    const template = report.comments.find(({ title }) => title === 'Dynamic code evaluation')!;
    return {
      source: lines.join('\n'),
      report: {
        ...report,
        comments: commentLines.map((line) => ({
          ...template,
          title: `Source finding ${line}`,
          snippet: lines[line - 1]!,
          location: { startLine: line, startColumn: 1, endLine: line, endColumn: lines[line - 1]!.length + 1 },
        })),
      },
    };
  }

  function renderReport(read: (entryId: string) => string | null, report: ScriptReviewReportDataV1) {
    render(
      <LocaleProvider>
        <ScriptSourceProvider source={({ entryId, children }) => children(read(entryId))} submissionId={crypto.randomUUID()}>
          <ScriptReviewAnalysisReport input={{ attempt: { attemptId, status: 'completed', failure: null }, report: present(report) }} />
        </ScriptSourceProvider>
      </LocaleProvider>,
    );
  }

  function renderWithSource(read: (entryId: string) => string | null) {
    renderReport(read, withSnippet('eval(payload);'));
    return codeViewOf(screen.getByRole('article', { name: 'Dynamic code evaluation' }));
  }

  it('shows the cited line among its surrounding lines', async () => {
    const article = renderWithSource(() => source);
    const snippet = within(article).getByRole('group', { name: en('comment.snippet') });
    await waitFor(() => expect(snippet).toHaveTextContent('const payload = load();'));
    expect(snippet).toHaveTextContent('done();');
    expect([...snippet.querySelectorAll('[aria-current="location"]')].map(({ textContent }) => textContent)).toContain('  eval(payload);');
  });

  it('sets every original comment of a report in its code, under the lines it cites', async () => {
    renderReport((entryId) => scriptReviewScriptSourceFixtures[entryId] ?? null, completedScriptReviewReport());
    const original = codeViewOf(screen.getByRole('article', { name: 'Dynamic code evaluation' }));
    await waitFor(() => expect(original).toHaveTextContent('let rounds = 0;'));
    expect(original).not.toHaveTextContent(en('comment.excerptOnly'));
    expect(within(original).getAllByRole('article')).toHaveLength(3);
    expect(within(original).getByRole('group', { name: en('comment.snippet') }).textContent)
      .toMatch(/eval\(payload\);[\s\S]*Dynamic code evaluation[\s\S]*let rounds = 0;/u);

    const upload = codeViewOf(screen.getByRole('article', { name: 'Upload of chat history' }));
    await waitFor(() => expect(upload).toHaveTextContent('collectChat());'));
    expect(codeViewOf(screen.getByRole('article', { name: 'Encoded literal' })))
      .toHaveTextContent(en('comment.excerptOnly'));
  });

  it('never shows text that does not match the stored snippet as its context', async () => {
    const article = renderWithSource(() => source.replace('eval(payload)', 'safe(payload)'));
    await waitFor(() => expect(article).toHaveTextContent(en('comment.excerptOnly')));
    const snippet = within(article).getByRole('group', { name: en('comment.snippet') });
    expect(snippet).toHaveTextContent('eval(payload);');
    expect(snippet).not.toHaveTextContent('safe(payload)');
    expect(within(article).queryByRole('button', { name: contextToggle })).toBeNull();
  });

  it('falls back to the excerpt when the text cannot be read', async () => {
    const article = renderWithSource(() => null);
    await waitFor(() => expect(article).toHaveTextContent(en('comment.excerptOnly')));
    expect(within(article).getByRole('group', { name: en('comment.snippet') })).toHaveTextContent('eval(payload);');
    expect(within(article).queryByRole('button', { name: contextToggle })).toBeNull();
  });

  it('marks hidden characters in surrounding lines too', async () => {
    const article = renderWithSource(() => source.replace('// two', `// ${RLO}two`));
    await waitFor(() => expect(within(article).getByText('⟨U+202E⟩')).toBeInTheDocument());
    expect(article.textContent).not.toContain(RLO);
    expect(article).toHaveTextContent(en('comment.hidden'));
  });

  it.each(['en', 'zh'] as const)('expands and collapses leading, middle and trailing source gaps in %s', async (locale) => {
    act(() => setClientLocale(locale));
    const review = sourceReview();
    renderReport(() => review.source, review.report);
    const code = codeViewOf(screen.getByRole('article', { name: 'Source finding 10' }));
    const message = (key: 'comment.expand' | 'comment.collapse', count: number) => translate(scriptReviewMessages, locale, key, { count });
    await within(code).findByRole('button', { name: message('comment.expand', 4) });
    for (const { count, first, last } of [
      { count: 4, first: 1, last: 4 },
      { count: 14, first: 16, last: 29 },
      { count: 10, first: 41, last: 50 },
    ]) {
      const toggle = within(code).getByRole('button', { name: message('comment.expand', count) });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(code).not.toHaveTextContent(`source_${first}();`);
      fireEvent.click(toggle);
      expect(within(code).getByRole('button', { name: message('comment.collapse', count) }))
        .toHaveAttribute('aria-expanded', 'true');
      expect(code).toHaveTextContent(`source_${first}();`);
      expect(code).toHaveTextContent(`source_${last}();`);
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(code).not.toHaveTextContent(`source_${first}();`);
      expect(code).not.toHaveTextContent(`source_${last}();`);
      expect(within(code).getAllByRole('article')).toHaveLength(2);
    }
  });

  it('shows single omitted lines directly at the start, between hunks and at the end', async () => {
    const review = sourceReview(25, [7, 19]);
    renderReport(() => review.source, review.report);
    const code = codeViewOf(screen.getByRole('article', { name: 'Source finding 7' }));
    await waitFor(() => expect(code).toHaveTextContent('source_2();'));
    for (const number of [1, 13, 25]) expect(code).toHaveTextContent(`source_${number}();`);
    expect(within(code).queryByRole('button', { name: contextToggle })).toBeNull();
  });

  it('copies only visible source and marks hidden characters revealed by expansion', async () => {
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      const review = sourceReview();
      renderReport(() => review.source.replace('source_16();', `source_16(${RLO});`), review.report);
      const code = codeViewOf(screen.getByRole('article', { name: 'Source finding 10' }));
      const toggle = await within(code).findByRole('button', { name: 'Show 14 hidden lines' });
      const copy = within(code).getByRole('button', { name: copyName('copy') });
      await act(async () => { fireEvent.click(copy); });
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('source_10();'));
      expect(writeText).toHaveBeenLastCalledWith(expect.not.stringContaining('source_16'));
      fireEvent.click(toggle);
      expect(within(code).getByRole('mark')).toHaveTextContent('⟨U+202E⟩');
      await act(async () => { fireEvent.click(copy); });
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('source_16(⟨U+202E⟩);'));
      expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining(RLO));
      fireEvent.click(toggle);
      await act(async () => { fireEvent.click(copy); });
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('source_10();'));
      expect(writeText).toHaveBeenLastCalledWith(expect.not.stringContaining('source_16'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts with collapsed gaps when a newer analysis attempt replaces the report', async () => {
    const review = sourceReview();
    const submissionId = crypto.randomUUID();
    const Source = ({ children }: ScriptReviewSourceProps) => children(review.source);
    const content = (id: string) => (
      <LocaleProvider>
        <ScriptSourceProvider source={Source} submissionId={submissionId}>
          <ScriptReviewAnalysisReport input={{
            attempt: { attemptId: id, status: 'completed', failure: null },
            report: present({ ...review.report, attemptId: id }),
          }} />
        </ScriptSourceProvider>
      </LocaleProvider>
    );
    const { rerender } = render(content(attemptId));
    fireEvent.click(await screen.findByRole('button', { name: 'Show 14 hidden lines' }));
    expect(screen.getByRole('button', { name: 'Hide 14 lines' })).toHaveAttribute('aria-expanded', 'true');
    rerender(content(scriptReviewReportFixtureIds.laterAttemptId));
    expect(await screen.findByRole('button', { name: 'Show 14 hidden lines' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Hide 14 lines' })).toBeNull();
  });
});

describe('Script Review report panel cards', () => {
  it('separates risk classification and checks from the comments', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    const comments = section(message('comments.heading', { count: 5 }));
    for (const heading of [message('stage.classification'), message('checks.heading')]) {
      expect(within(comments).queryByRole('region', { name: heading })).toBeNull();
    }
  });

  it('shows the strongest routing score as a meter, without a percentage', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    const classification = section(message('stage.classification'));
    const strongest = within(classification).getByRole('meter', { name: message('classification.strongest') });
    expect(strongest).toHaveAttribute('aria-valuenow', '0.75');
    expect(classification).not.toHaveTextContent('%');
  });

  it('compares every script against every question in one table', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    const table = within(section(message('stage.classification'))).getByRole('table');
    const names = (['remote_code', 'data_exfiltration', 'hidden_behavior'] as const).map((question) => message(`question.${question}`));
    expect(within(table).getAllByRole('columnheader')).toHaveLength(names.length + 1);
    expect(within(table).getAllByRole('button').map((button) => button.getAttribute('aria-label')))
      .toEqual(names.map((name) => `View help for ${name}`));
    const [, strongest, next] = within(table).getAllByRole('row');
    expect(within(strongest!).getByRole('rowheader')).toHaveTextContent('Round badge');
    for (const [row, scores] of [
      [strongest!, ['0.75', '–', '0.25']],
      [next!, ['–', '0.5', '–']],
    ] as const) {
      const cells = within(row).getAllByRole('cell');
      scores.forEach((score, index) => { expect(cells[index]).toHaveAccessibleName(score); });
    }
  });

  it('keeps the attempt and question set in the details', () => {
    const { panel, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    expect(factOf(panel, message('panel.attempt'))).toHaveTextContent(attemptId);
    expect(factOf(panel, message('details.questionSet'))).toHaveTextContent('script-review-risk-v1');
  });

  it('names each model in the details without its provider, effort or role', () => {
    const { panel, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    expect(within(factOf(panel, message('details.models'))).getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual(['gpt-6-luna', 'review-model']);
  });

  it('names the upstream models a relay alias resolved to', () => {
    const report = completedScriptReviewReport();
    const models = report.configuration.models.map((model) => (
      model.role === 'agent' ? { ...model, resolvedIds: ['deepseek-v4.1-flash'] } : model
    ));
    const { panel, message } = renderPanel('en', { status: 'completed' }, present({ ...report, configuration: { ...report.configuration, models } }));
    expect(within(factOf(panel, message('details.models'))).getAllByRole('listitem').map(({ textContent }) => textContent))
      .toEqual(['gpt-6-luna', 'review-model → deepseek-v4.1-flash']);
  });

  it('lists every check in dependency order with its outcome', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(partialScriptReviewReport()));
    const checks = section(message('checks.heading'));
    const nodes = within(within(checks).getAllByRole('list')[0]!).getAllByRole('listitem');
    expect(nodes[0]).toHaveTextContent(message('stage.precheck'));
    expect(nodes.at(-1)).toHaveTextContent(message('flow.report'));
    expect(checks).toHaveTextContent(message('stage.agent_review'));
    expect(checks).toHaveTextContent(message('outcome.failed'));
  });

  it.each([
    ['takes the Agent path after an Agent review', completedScriptReviewReport, 'flow.notTaken'],
    ['takes the bypass path after a bypass', bypassedScriptReviewReport, 'flow.taken'],
  ] as const)('%s', (_name, build, bypassStatus) => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(build()));
    const bypass = within(section(message('checks.heading'))).getAllByRole('listitem')
      .find((node) => within(node).queryByText(message('flow.bypass')) !== null);
    expect(bypass).toHaveTextContent(message(bypassStatus));
  });

  it('does not count a stage that does not apply as finished or missing', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(bypassedScriptReviewReport()));
    const checks = section(message('checks.heading'));
    expect(checks).toHaveTextContent(message('outcome.not_applicable'));
    expect(checks).toHaveTextContent(message('checks.summary', { finished: 3, total: 3 }));
  });
});

describe('Script Review report panel prose', () => {
  it('renders model prose without raw HTML, images or links outside the report', async () => {
    const report = completedScriptReviewReport();
    const { section, message } = renderPanel('en', { status: 'completed' }, present({
      ...report,
      overallReview: 'Overview <script>alert(1)</script> ![tracker](https://evil.example/x.png) [approve](#approve)',
    }));
    const overview = section(message('agent.overallReview'));
    const approve = await within(overview).findByRole('link', { name: 'approve' });
    expect(within(overview).queryByRole('img')).toBeNull();
    // Raw HTML is dropped, so no script element exists to run.
    expect(overview.querySelector('script')).toBeNull();
    expect(approve)
      .toHaveAttribute('href', `#script-review-${attemptId}-overall-approve`);
  });
});
