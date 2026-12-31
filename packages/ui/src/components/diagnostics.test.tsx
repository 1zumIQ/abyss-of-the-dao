// @vitest-environment jsdom

import { diagnosticsMessages } from '@daoyuan/ui/messages';
import { translate } from '@daoyuan/i18n/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CopyDiagnosticsButton, DiagnosticsDisclosure } from './diagnostics';

const report = 'Diagnostic ID: e34c4d4a-44fe-4396-b124-946c000d6f26\nOperation: render_root';
const nextReport = 'Diagnostic ID: 725f2d27-bf41-4b29-9e11-dc02b01b9794\nOperation: render_root';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('copy diagnostics button', () => {
  it('copies the current report and clears feedback when the report changes', async () => {
    let copied = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: async (value: string) => { copied = value; } } });
    const view = render(<CopyDiagnosticsButton report={report} />);

    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    expect(await screen.findByRole('button', { name: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }) })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(diagnosticsMessages.en.copiedIncludeWhenReporting);
    expect(copied).toBe(report);

    view.rerender(<CopyDiagnosticsButton report={nextReport} />);
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    await screen.findByRole('button', { name: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }) });
    expect(copied).toBe(nextReport);
  });

  it('shows clipboard failure feedback and lets the same control retry', async () => {
    const writeText = vi.fn()
      .mockRejectedValueOnce(new Error('Private clipboard failure'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<CopyDiagnosticsButton report={report} />);

    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    const retry = await screen.findByRole('button', { name: diagnosticsMessages.en.copyFailedTryAgain });
    expect(document.body.textContent).not.toContain('Private clipboard failure');
    fireEvent.click(retry);

    expect(await screen.findByRole('button', { name: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }) })).toBeTruthy();
    expect(writeText).toHaveBeenLastCalledWith(report);
  });

  it('reveals the complete report for manual copying when a compact copy fails', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) } });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<CopyDiagnosticsButton report={report} />);
    expect(screen.queryByRole('textbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    const manual = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Diagnostic report' });

    expect(manual.value).toBe(report);
    expect(manual.readOnly).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('to copy it');
  });

  it('copies through the legacy command when the Clipboard API is denied', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) } });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => true });
    render(<CopyDiagnosticsButton report={report} />);

    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));

    expect(await screen.findByRole('button', { name: translate(diagnosticsMessages, 'en', 'copiedCopyAgain', { action: diagnosticsMessages.en.copyDiagnostics }) })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('does not announce an outdated report when a pending copy finishes', async () => {
    let finishCopy!: () => void;
    const pendingCopy = new Promise<void>((resolve) => { finishCopy = resolve; });
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pendingCopy } });
    const view = render(<CopyDiagnosticsButton report={report} />);

    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    view.rerender(<CopyDiagnosticsButton report={nextReport} />);
    await act(async () => { finishCopy(); });

    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('renders nothing for an empty report', () => {
    render(<CopyDiagnosticsButton report="" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('diagnostics disclosure', () => {
  it('reveals the report and keeps it selectable when copying is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<DiagnosticsDisclosure report={report} />);

    fireEvent.click(screen.getByText(diagnosticsMessages.en.diagnostics));
    expect(screen.getByText(/render_root/u).textContent).toBe(report);
    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    await screen.findByRole('button', { name: diagnosticsMessages.en.copyFailedTryAgain });
    expect(screen.getByRole('status').textContent).toContain('to copy it');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('renders nothing without a report', () => {
    const { container } = render(<DiagnosticsDisclosure report="" />);
    expect(container.innerHTML).toBe('');
  });
});
