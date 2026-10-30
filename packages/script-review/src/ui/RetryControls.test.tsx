/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import {
  scriptReviewAnalysisViewDataSchemaV1,
  type ScriptReviewAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewRetryApiPath,
  scriptReviewRetryCommandSchemaV1,
} from '@daoyuan/script-review/domain/transport';
import {
  failedAnalysisViewFixture,
  scriptReviewReportFixtureIds,
} from '@daoyuan/script-review/testing/report-fixtures';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ScriptReviewAnalysisSection } from './AnalysisSection';
import { formatScriptReviewStageList } from './format';
import { scriptReviewMessages, type ScriptReviewMessageKey } from './messages';

const { attemptId, submissionId, laterAttemptId: retryAttemptId } = scriptReviewReportFixtureIds;

let fetch: Mock<(input: URL, init: RequestInit) => Promise<Response>>;

beforeEach(() => {
  fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => setClientLocale('en'));
});

function failedView(failedStages: readonly ScriptReviewToolStage[]): ScriptReviewAnalysisView {
  return scriptReviewAnalysisViewDataSchemaV1.parse(failedAnalysisViewFixture({
    retry: { afterAttemptId: attemptId, failedStages: [...failedStages] },
  }));
}

function admitted(bypassedStages: readonly ScriptReviewToolStage[] = []): Response {
  return Response.json({ schemaVersion: 1, data: { attemptId: retryAttemptId, changed: true, bypassedStages } }, { status: 201 });
}

function rejected(status: number, code: string): Response {
  return Response.json({ schemaVersion: 1, data: { code, message: code, outcomeUnknown: false } }, { status });
}

/** The decoded retry commands the page sent, in order. */
function sentCommands() {
  return fetch.mock.calls.map(([url, init]) => {
    expect(String(url)).toBe(new URL(scriptReviewRetryApiPath(submissionId), window.location.origin).href);
    expect(init.method).toBe('POST');
    return scriptReviewRetryCommandSchemaV1.parse(JSON.parse(String(init.body)));
  });
}

function renderRetry(locale: Locale, failedStages: readonly ScriptReviewToolStage[] = []) {
  act(() => setClientLocale(locale));
  const reload = vi.fn(async () => undefined);
  render(
    <LocaleProvider>
      <ScriptReviewAnalysisSection
        analysis={{ view: failedView(failedStages), error: null, reload }}
        submissionId={submissionId}
      />
    </LocaleProvider>,
  );
  const message = (key: ScriptReviewMessageKey, parameters?: MessageParameters) => (
    translate(scriptReviewMessages, locale, key, parameters)
  );
  const controls = screen.getByRole('region', { name: message('retry.heading') });
  const stages = within(controls).getByRole('group', { name: message('retry.bypassLegend') });
  const stage = (name: ScriptReviewToolStage) => within(stages).getByRole('checkbox', { name: message(`stage.${name}`) });
  const retryButton = () => within(controls).getByRole('button', { name: message('retry.action') });
  const bypassButton = () => within(controls).getByRole('button', { name: message('retry.bypassAction') });
  return { reload, message, controls, stage, retryButton, bypassButton };
}

describe.each(['en', 'zh'] as const)('Script analysis retry in %s', (locale) => {
  it('retries the failed attempt without skipping stages and reloads the analysis', async () => {
    fetch.mockResolvedValueOnce(admitted());
    const { reload, message, controls, retryButton } = renderRetry(locale);

    fireEvent.click(retryButton());

    expect(await within(controls).findByRole('status')).toHaveTextContent(message('retry.committed'));
    expect(reload).toHaveBeenCalledOnce();
    const [command] = sentCommands();
    expect(command).toEqual({
      schemaVersion: 1,
      data: { clientRequestId: expect.any(String), afterAttemptId: attemptId, bypassedStages: [] },
    });
    expect(retryButton()).toBeDisabled();
  });

  it('locks every retry action while the retry is being sent', async () => {
    let respond!: (response: Response) => void;
    fetch.mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    const { message, controls, stage, retryButton, bypassButton } = renderRetry(locale, ['original_scan']);

    fireEvent.click(retryButton());

    expect(within(controls).getByRole('button', { name: message('retry.pending') })).toBeDisabled();
    expect(stage('original_scan')).toBeDisabled();
    expect(bypassButton()).toBeDisabled();
    await act(async () => { respond(admitted()); });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('preselects the failed stages and sends the selection in canonical order', async () => {
    fetch.mockResolvedValueOnce(admitted(['original_scan', 'derived_scan']));
    const { reload, message, stage, bypassButton } = renderRetry(locale, ['derived_scan']);
    expect(stage('original_scan')).not.toBeChecked();
    expect(stage('deobfuscation')).not.toBeChecked();
    expect(stage('derived_scan')).toBeChecked();

    fireEvent.click(stage('original_scan'));
    fireEvent.click(stage('deobfuscation'));
    fireEvent.click(stage('deobfuscation'));
    fireEvent.click(bypassButton());

    const dialog = screen.getByRole('dialog', { name: message('retry.confirmTitle') });
    expect(dialog).toHaveTextContent(message('retry.confirmTarget', {
      attemptId,
      stages: formatScriptReviewStageList(locale, ['original_scan', 'derived_scan']),
    }));
    expect(dialog).toHaveTextContent(message('retry.confirmConsequence'));
    expect(dialog).toHaveTextContent(message('retry.confirmIrreversible'));
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: message('retry.confirmLabel') }));

    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(sentCommands().map(({ data }) => data.bypassedStages)).toEqual([['original_scan', 'derived_scan']]);
  });

  it('needs a selected stage to retry with skipped stages', () => {
    const { stage, bypassButton } = renderRetry(locale);
    expect(bypassButton()).toBeDisabled();
    fireEvent.click(stage('deobfuscation'));
    expect(bypassButton()).toBeEnabled();
    fireEvent.click(stage('deobfuscation'));
    expect(bypassButton()).toBeDisabled();
  });

  it('replays the same retry after an unknown outcome', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(admitted());
    const { reload, message, controls, retryButton } = renderRetry(locale);

    fireEvent.click(retryButton());
    expect(await within(controls).findByRole('alert')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(retryButton());

    expect(await within(controls).findByRole('status')).toHaveTextContent(message('retry.committed'));
    const [first, second] = sentCommands();
    expect(second).toEqual(first);
  });

  it('starts a new retry request after a definitive failure', async () => {
    fetch.mockResolvedValueOnce(rejected(403, 'FORBIDDEN')).mockResolvedValueOnce(admitted());
    const { controls, retryButton } = renderRetry(locale);

    fireEvent.click(retryButton());
    expect(await within(controls).findByRole('alert')).toBeInTheDocument();
    fireEvent.click(retryButton());

    await within(controls).findByRole('status');
    const [first, second] = sentCommands();
    expect(second!.data.clientRequestId).not.toBe(first!.data.clientRequestId);
    expect(second!.data.afterAttemptId).toBe(attemptId);
  });

  it('reloads the analysis when another retry started first', async () => {
    fetch.mockResolvedValueOnce(rejected(409, 'SCRIPT_REVIEW_RETRY_CONFLICT'));
    const { reload, message, controls, retryButton } = renderRetry(locale);

    fireEvent.click(retryButton());

    expect(await within(controls).findByRole('alert')).toHaveTextContent(message('retry.conflict'));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(retryButton()).toBeEnabled();
  });
});
