// @vitest-environment jsdom

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiagnosticsUploadOutcome } from './diagnostics-upload';
import { RouteErrorScreen, type RouteFailureReporting } from './route-error';

const diagnostics = 'Diagnostic ID: e34c4d4a-44fe-4396-b124-946c000d6f26\nOperation: render_root';

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((settle, fail) => { resolve = settle; reject = fail; });
  return { promise, resolve, reject };
}

function renderScreen(reporting: RouteFailureReporting, error = new Error('private route failure')) {
  const retry = vi.fn();
  const view = render(
    <RouteErrorScreen
      title="Workshop could not be opened"
      description="Try again later."
      actionLabel="Reload"
      retry={retry}
      error={error}
      reporting={reporting}
    />,
  );
  return { ...view, retry, error };
}

async function openDiagnostics(): Promise<void> {
  fireEvent.click(await screen.findByText(diagnosticsMessages.en.diagnostics, { selector: 'summary' }));
}

beforeEach(() => {
  writeErrorReportingPreference(false);
});

afterEach(() => {
  cleanup();
  writeErrorReportingPreference(false);
  vi.restoreAllMocks();
});

describe('route error screen', () => {
  it('announces the failure and retries from its action', async () => {
    const { retry } = renderScreen({ report: async () => diagnostics });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Workshop could not be opened');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Diagnostic ID/u)).toBeTruthy();
  });

  it('reports each error once and shows its diagnostics when the report resolves', async () => {
    const pending = deferred<string>();
    const report = vi.fn(() => pending.promise);
    const reporting: RouteFailureReporting = { initialDiagnostics: 'Operation: render_root', report };
    const { error, rerender } = renderScreen(reporting);

    await openDiagnostics();
    expect(screen.getByText('Operation: render_root')).toBeTruthy();
    await act(async () => { pending.resolve(diagnostics); });
    expect(screen.getByText(/Diagnostic ID: e34c4d4a/u)).toBeTruthy();

    rerender(
      <RouteErrorScreen
        title="Workshop could not be opened"
        description="Try again later."
        actionLabel="Reload"
        retry={vi.fn()}
        error={error}
        reporting={reporting}
      />,
    );
    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(document.body.textContent).not.toContain('private route failure');
  });

  it('shows no diagnostics until a report resolves and keeps working when reporting fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pending = deferred<string>();
    const reportFailure = new Error('reporter unavailable');
    renderScreen({ report: () => pending.promise });

    expect(screen.queryByText(diagnosticsMessages.en.diagnostics)).toBeNull();
    await act(async () => { pending.reject(reportFailure); });
    expect(screen.queryByText(diagnosticsMessages.en.diagnostics)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    // The failed report is not swallowed: the console keeps its cause.
    expect(warn).toHaveBeenCalledWith(expect.any(String), reportFailure);
  });

  it('offers the upload switch only when the deployment can send diagnostics', async () => {
    renderScreen({ report: async () => diagnostics });

    await openDiagnostics();
    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it.each<[DiagnosticsUploadOutcome, string]>([
    ['unavailable', diagnosticsUploadMessages.en.unavailable],
    ['unconfirmed', diagnosticsUploadMessages.en.unconfirmed],
  ])('sends the failure in view when the user turns reporting on (%s)', async (outcome, message) => {
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => outcome);
    const { error } = renderScreen({ report: async () => diagnostics, upload });

    await openDiagnostics();
    const toggle = await screen.findByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically });
    expect(upload).not.toHaveBeenCalled();
    fireEvent.click(toggle);

    expect(await screen.findByText(message)).toBeTruthy();
    expect(upload).toHaveBeenCalledExactlyOnceWith(error);
  });
});
