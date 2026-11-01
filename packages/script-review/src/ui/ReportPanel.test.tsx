/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { ScriptReviewAttemptStatus, ScriptReviewFailureDataV1 } from '@daoyuan/script-review/domain/attempt';
import { scriptReviewReportDataSchemaV1, type ScriptReviewReportDataV1 } from '@daoyuan/script-review/domain/report';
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
  scriptReviewScriptSourceFixtures,
} from '@daoyuan/script-review/testing/report-fixtures';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';
import { ScriptReviewReportPanel } from './ReportPanel';
import { ScriptSourceProvider } from './ScriptSource';

const highlight = vi.hoisted(() => ({ tokens: vi.fn() }));
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightJavaScriptTokens: highlight.tokens }));

const { attemptId, badgeEntryId } = scriptReviewReportFixtureIds;
const RLO = String.fromCodePoint(0x202e);

// Colors arrive only where a test supplies them.
beforeEach(() => { highlight.tokens.mockReturnValue(new Promise(() => undefined)); });
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => setClientLocale('en'));
});

/** The code block a comment sits in. */
function codeBlockOf(comment: HTMLElement): HTMLElement {
  return comment.closest<HTMLElement>('[data-slot="code-block"]')!;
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
    expect(panel).not.toHaveTextContent(message('completion.incomplete'));
    expect(within(panel).queryByRole('region', { name: message('stage.agent_review') })).toBeNull();
    const overall = section(message('agent.overallReview'));
    expect(overall).toHaveTextContent('Evaluates a downloaded payload.');
    expect(within(overall).getByRole('heading', { name: 'Round badge' })).toBeInTheDocument();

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
    expect(evaluation).toHaveTextContent('JS-X-Ray');
    expect(evaluation).toHaveTextContent(message('comment.demonstrated'));
    expect(within(original).getByRole('group', { name: message('comment.snippet') })).toHaveTextContent('eval(payload);');
    expect(within(comments).getByRole('article', { name: 'Payload fetched before evaluation' }))
      .toHaveTextContent('Agent');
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
    expect(failure).toHaveTextContent(locale === 'zh' ? '风险分类暂时不可用' : 'Risk classification is unavailable');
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
    const code = codeBlockOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    expect(code).toHaveTextContent(message('comment.hidden'));
    expect(within(code).getByText('⟨U+202E⟩')).toBeInTheDocument();
    expect(code.textContent).not.toContain(RLO);
  });
});

describe('ScriptReviewReportPanel system failures', () => {
  it('uses a localized fallback for a new code and changes it with the active locale', () => {
    const diagnostic = 'Private English infrastructure diagnostic';
    const { panel } = renderPanel('zh', { status: 'failed', failure: {
      code: 'SCRIPT_REVIEW_FUTURE_FAILURE', stage: 'dispatch', retryable: true, safeMessage: diagnostic,
    } });
    const notice = within(panel).getByRole('alert');
    expect(notice).toHaveTextContent('此分析步骤未完成');
    expect(notice).not.toHaveTextContent(diagnostic);
    act(() => { setClientLocale('en'); });
    expect(notice).toHaveTextContent('This analysis step did not complete');
    expect(notice).not.toHaveTextContent(diagnostic);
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

describe('ScriptReviewReportPanel code blocks', () => {
  it('shows a multi-line snippet from its own lines, without an extra last line', () => {
    const { panel } = renderPanel('en', { status: 'completed' }, present(withSnippet('first();\n\nthird();\n')));
    const evaluation = within(panel).getByRole('article', { name: 'Dynamic code evaluation' });
    const lines = [...evaluation.previousElementSibling!.querySelectorAll('[aria-current="location"]')];
    expect(lines.map(({ textContent }) => textContent)).toEqual(['first();', '\n', 'third();']);
  });

  it('colors code without changing its text or its hidden-character markers', async () => {
    highlight.tokens.mockImplementation(async (code: string) => code.split('\n').map((line) => (
      line === 'eval(⟨U+202E⟩);'
        ? [
            { content: 'eval', style: { '--shiki-light': '#111' } },
            { content: '(⟨U+', style: { '--shiki-light': '#222' } },
            { content: '202E⟩);', style: { '--shiki-light': '#333' } },
          ]
        : [{ content: line, style: {} }]
    )));
    const { panel } = renderPanel('en', { status: 'completed' }, present(withSnippet(`eval(${RLO});`)));
    const code = codeBlockOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    await waitFor(() => expect(within(code).getByText('eval')).toHaveStyle({ '--shiki-light': '#111' }));
    const marker = within(code).getByText('⟨U+202E⟩');
    expect(marker.tagName).toBe('MARK');
    expect(marker.closest('[data-slot="code-block-line"]')!.textContent).toBe('eval(⟨U+202E⟩);');
  });

  it('copies a hidden character as its visible marker, never the character itself', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { panel } = renderPanel('en', { status: 'completed' }, present(withSnippet(`eval(payload${RLO});`)));
    const code = codeBlockOf(within(panel).getByRole('article', { name: 'Dynamic code evaluation' }));
    fireEvent.click(within(code).getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('eval(payload⟨U+202E⟩);'));
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining(RLO));
    expect(await within(code).findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });
});

describe('ScriptReviewReportPanel code context', () => {
  const source = ['// one', '// two', 'const payload = load();', '  eval(payload);', 'done();'].join('\n');

  function renderReport(read: (entryId: string) => Promise<string | null>, report: ScriptReviewReportDataV1) {
    render(
      <LocaleProvider>
        <ScriptSourceProvider read={read} submissionId={crypto.randomUUID()}>
          <ScriptReviewReportPanel input={{ attempt: { attemptId, status: 'completed', failure: null }, report: present(report) }} />
        </ScriptSourceProvider>
      </LocaleProvider>,
    );
  }

  function renderWithSource(read: (entryId: string) => Promise<string | null>) {
    renderReport(read, withSnippet('eval(payload);'));
    return codeBlockOf(screen.getByRole('article', { name: 'Dynamic code evaluation' }));
  }

  it('shows the cited line among its surrounding lines', async () => {
    const article = renderWithSource(async () => source);
    const snippet = within(article).getByRole('group', { name: 'Code snippet' });
    await waitFor(() => expect(snippet).toHaveTextContent('const payload = load();'));
    expect(snippet).toHaveTextContent('done();');
    expect([...snippet.querySelectorAll('[aria-current="location"]')].map(({ textContent }) => textContent)).toContain('  eval(payload);');
  });

  it('sets every original comment of a report in its code, under the lines it cites', async () => {
    renderReport(async (entryId) => scriptReviewScriptSourceFixtures[entryId] ?? null, completedScriptReviewReport());
    const original = codeBlockOf(screen.getByRole('article', { name: 'Dynamic code evaluation' }));
    await waitFor(() => expect(original).toHaveTextContent('let rounds = 0;'));
    expect(original).not.toHaveTextContent('Only the cited excerpt is available');
    expect(within(original).getAllByRole('article')).toHaveLength(3);
    const evaluation = within(original).getByRole('article', { name: 'Dynamic code evaluation' });
    expect(evaluation.previousElementSibling).toHaveTextContent('eval(payload);');
    expect(evaluation.nextElementSibling).toHaveTextContent('let rounds = 0;');

    const upload = codeBlockOf(screen.getByRole('article', { name: 'Upload of chat history' }));
    await waitFor(() => expect(upload).toHaveTextContent('collectChat());'));
    expect(codeBlockOf(screen.getByRole('article', { name: 'Encoded literal' })))
      .toHaveTextContent('Only the cited excerpt is available');
  });

  it('never shows text that does not match the stored snippet as its context', async () => {
    const read = vi.fn(async () => source.replace('eval(payload)', 'safe(payload)'));
    const article = renderWithSource(read);
    await waitFor(() => expect(article).toHaveTextContent('Only the cited excerpt is available'));
    const snippet = within(article).getByRole('group', { name: 'Code snippet' });
    expect(snippet).toHaveTextContent('eval(payload);');
    expect(snippet).not.toHaveTextContent('safe(payload)');
  });

  it('falls back to the excerpt when the text cannot be read', async () => {
    const article = renderWithSource(async () => { throw new Error('unavailable'); });
    await waitFor(() => expect(article).toHaveTextContent('Only the cited excerpt is available'));
    expect(within(article).getByRole('group', { name: 'Code snippet' })).toHaveTextContent('eval(payload);');
  });

  it('marks hidden characters in surrounding lines too', async () => {
    const article = renderWithSource(async () => source.replace('// two', `// ${RLO}two`));
    await waitFor(() => expect(within(article).getByText('⟨U+202E⟩')).toBeInTheDocument());
    expect(article.textContent).not.toContain(RLO);
    expect(article).toHaveTextContent('Contains hidden or bidirectional characters');
  });
});

describe('ScriptReviewReportPanel cards', () => {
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
    expect(within(strongest!).getAllByRole('cell').map(({ textContent }) => textContent)).toEqual(['0.750.75', '–', '0.250.25']);
    expect(within(next!).getAllByRole('cell').map(({ textContent }) => textContent)).toEqual(['–', '0.500.5', '–']);
    expect(strongest!.querySelector('[data-strongest]')).toHaveTextContent('0.75');
  });

  it('keeps the attempt and question set in the details', () => {
    const { panel } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    const details = panel.querySelector('details')!;
    expect(details).toHaveTextContent(attemptId);
    expect(details).toHaveTextContent('script-review-risk-v1');
  });

  it('names each model in the details without its provider, effort or role', () => {
    const { panel, message } = renderPanel('en', { status: 'completed' }, present(completedScriptReviewReport()));
    const models = within(panel.querySelector('details')!).getByText(message('details.models')).closest('div')!;
    expect(within(models).getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual(['gpt-6-luna', 'review-model']);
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
    const bypass = within(section(message('checks.heading'))).getByText(message('flow.bypass')).closest('li')!;
    expect(bypass).toHaveTextContent(message(bypassStatus));
  });

  it('does not count a stage that does not apply as finished or missing', () => {
    const { section, message } = renderPanel('en', { status: 'completed' }, present(bypassedScriptReviewReport()));
    const checks = section(message('checks.heading'));
    expect(checks).toHaveTextContent(message('outcome.not_applicable'));
    expect(checks).toHaveTextContent(message('checks.summary', { finished: 3, total: 3 }));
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
