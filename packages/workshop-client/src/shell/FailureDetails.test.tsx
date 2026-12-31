// @vitest-environment jsdom
import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FailureDetails } from './FailureDetails';
import { messages } from './messages';
import { StaleData } from './StaleData';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const diagnosticsCopy = {
  summary: diagnosticsMessages.en.diagnostics,
  sendAutomatically: diagnosticsUploadMessages.en.sendAutomatically,
  copy: diagnosticsMessages.en.copyDiagnostics,
  copied: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }),
} as const;

const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

describe('Workshop failure details', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function stubClipboard() {
    const clipboard = { text: '' };
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { clipboard.text = text; } } });
    return clipboard;
  }

  function renderTimedOutSubmit() {
    return render(<FailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" operation="submit_draft" stage="bridge-response" field="worldbook-bindings" providerStatus={503} reason="timeout" durationMs={60_001} budgetMs={60_000} />);
  }

  async function copyDiagnostics() {
    fireEvent.click(screen.getByRole('button', { name: diagnosticsCopy.copy }));
    return screen.findByRole('button', { name: diagnosticsCopy.copied });
  }

  it('shows the failure ID with its code in the expanded report', () => {
    renderTimedOutSubmit();

    fireEvent.click(screen.getByText(diagnosticsCopy.summary));

    expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent('SOURCE_BINDING_INVALID');
  });

  it('copies every validated failure field', async () => {
    const clipboard = stubClipboard();
    renderTimedOutSubmit();
    fireEvent.click(screen.getByText(diagnosticsCopy.summary));

    expect(await copyDiagnostics()).toBeEnabled();

    for (const value of [failureId, 'SOURCE_BINDING_INVALID', 'bridge-response', 'timeout', 'worldbook-bindings', '503', '60001', '60000']) {
      expect(clipboard.text).toContain(value);
    }
  });

  it('resets the copy feedback and copies the new report after the failure changes', async () => {
    const clipboard = stubClipboard();
    const view = renderTimedOutSubmit();
    fireEvent.click(screen.getByText(diagnosticsCopy.summary));
    await copyDiagnostics();

    view.rerender(<FailureDetails failureId={failureId} code="CARD_INVALID" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByText(new RegExp(failureId, 'u'))).toBeVisible();
    await copyDiagnostics();

    expect(clipboard.text).toContain('CARD_INVALID');
    expect(clipboard.text).not.toContain('SOURCE_BINDING_INVALID');
  });

  it('does not display unvalidated private strings or a fabricated reference', () => {
    render(<FailureDetails failureId="private-token" code="https://private.example/token" stage="Cookie: private" reason="https://private.example/token" field="private worldbook name" providerStatus={999} durationMs={NaN} budgetMs={-1} />);
    expect(screen.queryByText(diagnosticsCopy.summary)).not.toBeInTheDocument();
  });

  it('leaves the report out of server markup, so a browser reference cannot break hydration', () => {
    const markup = renderToString(<FailureDetails failureId={failureId} code="SOURCE_BINDING_INVALID" occurredAt={0} />);

    expect(markup).not.toContain(failureId);
  });

  describe('per-failure send', () => {
    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
    });

    it('sends the failure in view when the user turns diagnostics on', async () => {
      const upload = vi.fn(async () => 'sent' as const);
      render(<DiagnosticsUploadAvailability available>
        <FailureDetails failureId={failureId} code="STALE_DECISION" upload={upload} />
      </DiagnosticsUploadAvailability>);
      fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));

      await act(async () => { fireEvent.click(screen.getByRole('switch', { name: diagnosticsCopy.sendAutomatically })); });
      await act(async () => { await Promise.resolve(); });

      expect(upload).toHaveBeenCalledOnce();
    });

    it.each([
      ['the deployment cannot report', false, async () => 'sent' as const],
      ['the failure cannot be sent', true, undefined],
    ])('offers no switch when %s', (_case, available, upload) => {
      render(<DiagnosticsUploadAvailability available={available}>
        <FailureDetails failureId={failureId} code="STALE_DECISION" upload={upload} />
      </DiagnosticsUploadAvailability>);
      fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));

      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: diagnosticsCopy.copy })).toBeEnabled();
    });
  });

  describe('stale data', () => {
    const retry = vi.fn();
    /** The note itself; the copy action after it announces its own outcome. */
    const staleNote = () => screen.getAllByRole('status')[0]!;
    const form = <><label>Draft name<input defaultValue="原名称" /></label><button>Save draft</button></>;

    function failRefreshAfterEditing() {
      const view = render(<StaleData error={undefined} onRetry={retry}>{form}</StaleData>);
      fireEvent.change(screen.getByRole('textbox', { name: 'Draft name' }), { target: { value: '尚未保存的名称' } });
      view.rerender(<StaleData error={new Error('refresh unavailable')} onRetry={retry}>{form}</StaleData>);
      return view;
    }

    it('pauses mutations and keeps unsaved input when a refresh fails', () => {
      failRefreshAfterEditing();

      expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
      expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    });

    it('retries from the stale note', () => {
      failRefreshAfterEditing();

      fireEvent.click(screen.getByRole('button', { name: t('stalenote.retry') }));

      expect(retry).toHaveBeenCalledOnce();
    });

    it('resumes mutations with the unsaved input once the refresh succeeds', () => {
      const view = failRefreshAfterEditing();

      view.rerender(<StaleData error={undefined} onRetry={retry}>{form}</StaleData>);

      expect(screen.getByRole('textbox', { name: 'Draft name' })).toHaveValue('尚未保存的名称');
      expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    });

    it('says how old the paused content is and what the failed refresh pauses', () => {
      const error = new WorkshopDataError('http-status', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
      const content = <button>Unlist</button>;
      const description = 'Refreshing failed, so unlisting is paused until it works.';
      const view = render(<StaleData error={undefined} onRetry={() => undefined} subject="list">{content}</StaleData>);
      expect(staleNote()).toBeEmptyDOMElement();

      view.rerender(
        <StaleData description={description} error={error} onRetry={() => undefined} subject="list">{content}</StaleData>,
      );

      // Wording is the behaviour: the note interpolates the subject and the time it was last loaded.
      const age = escapeRegExp(t('stalenote.showingFrom', { subject: 'list', time: 'TIME' }))
        .replace('TIME', String.raw`\d{1,2}:\d{2}\s?[AP]M`);
      expect(screen.getByRole('button', { name: 'Unlist' })).toBeDisabled();
      expect(staleNote())
        .toHaveTextContent(new RegExp(`^${age} ${escapeRegExp(description)}$`, 'u'));
    });

    it('copies the failed read with its server reference', async () => {
      const clipboard = stubClipboard();
      const error = new WorkshopDataError('http-status', 'Unavailable', 503, 'SERVICE_UNAVAILABLE', null, failureId);
      render(<StaleData error={error} onRetry={() => undefined}><button>Unlist</button></StaleData>);
      fireEvent.click(screen.getByText(t('failuredetails.line')));

      await copyDiagnostics();

      expect(clipboard.text).toContain(failureId);
      expect(clipboard.text).toContain('SERVICE_UNAVAILABLE');
    });

    it('names the data by default when it says how old the paused content is', () => {
      // The review queue's StaleData passes no subject, so its note relies on the default one.
      const view = render(<StaleData error={undefined} onRetry={() => undefined}><button>Unlist</button></StaleData>);

      view.rerender(<StaleData error={new Error('refresh unavailable')} onRetry={() => undefined}><button>Unlist</button></StaleData>);

      const age = escapeRegExp(t('stalenote.showingFrom', { subject: t('stalenote.data'), time: 'TIME' }))
        .replace('TIME', String.raw`\d{1,2}:\d{2}\s?[AP]M`);
      expect(staleNote()).toHaveTextContent(
        new RegExp(`^${age} ${escapeRegExp(t('stalenote.refreshingFailed'))}$`, 'u'),
      );
    });

    it('leaves out an age it does not know', () => {
      render(<StaleData error={new Error('refresh unavailable')} onRetry={() => undefined}><button>Unlist</button></StaleData>);

      expect(staleNote()).toHaveTextContent(
        new RegExp(`^${escapeRegExp(t('stalenote.refreshingFailed'))}$`, 'u'),
      );
    });
  });
});
