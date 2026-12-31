// @vitest-environment jsdom

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import {
  readErrorReportingPreference,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DiagnosticsDisclosure } from './diagnostics';
import { DiagnosticsUploadAvailability } from './diagnostics-upload-availability';
import {
  DiagnosticsUploadSwitch,
  FailureUploadSwitch,
  type DiagnosticsUploadOutcome,
} from './diagnostics-upload';

const report = 'Diagnostic ID: e34c4d4a-44fe-4396-b124-946c000d6f26\nOperation: render_root';

function deferred() {
  let resolve!: (outcome: DiagnosticsUploadOutcome) => void;
  const promise = new Promise<DiagnosticsUploadOutcome>((settle) => { resolve = settle; });
  return { promise, resolve };
}

function describedBy(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '').split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

function renderSwitch(upload: () => Promise<DiagnosticsUploadOutcome>) {
  render(<DiagnosticsDisclosure report={report}><DiagnosticsUploadSwitch upload={upload} /></DiagnosticsDisclosure>);
  fireEvent.click(screen.getByText(diagnosticsMessages.en.diagnostics, { selector: 'summary' }));
  return screen.getByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically });
}

beforeEach(() => {
  writeErrorReportingPreference(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  writeErrorReportingPreference(false);
});

describe('diagnostics upload switch', () => {
  it('turns on origin-wide reporting and sends the failure in view', async () => {
    const pending = deferred();
    const upload = vi.fn(() => pending.promise);
    const toggle = renderSwitch(upload);

    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(describedBy(toggle)).toMatch(/Sends this error now.*may be private/u);
    expect(upload).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(readErrorReportingPreference().enabled).toBe(true);
    expect(screen.getByText(diagnosticsUploadMessages.en.sending)).toBeTruthy();

    await act(async () => { pending.resolve('sent'); });
    expect(upload).toHaveBeenCalledOnce();
    expect(screen.getByText(diagnosticsUploadMessages.en.sent)).toBeTruthy();
  });

  it('sends on arrival when reporting is already on', async () => {
    writeErrorReportingPreference(true);
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => 'recorded');
    const toggle = renderSwitch(upload);

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByText(diagnosticsUploadMessages.en.recorded)).toBeTruthy();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('reports a failed send and retries when reporting is turned on again', async () => {
    const upload = vi.fn<() => Promise<DiagnosticsUploadOutcome>>()
      .mockRejectedValueOnce(new Error('private reporter failure'))
      .mockResolvedValueOnce('sent');
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const toggle = renderSwitch(upload);

    fireEvent.click(toggle);
    expect(await screen.findByText(diagnosticsUploadMessages.en.failed)).toBeTruthy();
    expect(document.body.textContent).not.toContain('private reporter failure');
    expect(warned).toHaveBeenCalledOnce();
    expect(JSON.stringify(warned.mock.calls)).not.toContain('private reporter failure');

    fireEvent.click(toggle);
    expect(readErrorReportingPreference().enabled).toBe(false);
    expect(screen.queryByText(/couldn’t send/iu)).toBeNull();
    fireEvent.click(toggle);
    expect(await screen.findByText(diagnosticsUploadMessages.en.sent)).toBeTruthy();
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('discards a pending send result after reporting is turned off', async () => {
    const pending = deferred();
    const toggle = renderSwitch(() => pending.promise);

    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await act(async () => { pending.resolve('sent'); });

    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(diagnosticsUploadMessages.en.sent)).toBeNull();
  });

  it('keeps reporting off and explains why when the setting cannot be saved', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => 'sent');
    const toggle = renderSwitch(upload);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(diagnosticsUploadMessages.en.notSaved)).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('failure upload switch', () => {
  it.each([
    ['the deployment cannot send diagnostics', false, async (): Promise<DiagnosticsUploadOutcome> => 'sent'],
    ['the failure has no upload', true, undefined],
  ])('offers no switch when %s', (_case, available, upload) => {
    render(<DiagnosticsUploadAvailability available={available}><FailureUploadSwitch upload={upload} /></DiagnosticsUploadAvailability>);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('offers the switch and sends the failure in view when the deployment can send', async () => {
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => 'sent');
    render(<DiagnosticsUploadAvailability available><FailureUploadSwitch upload={upload} /></DiagnosticsUploadAvailability>);
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically })); });
    expect(upload).toHaveBeenCalledOnce();
    expect(readErrorReportingPreference().enabled).toBe(true);
  });
});
