// @vitest-environment jsdom

import {
  readErrorReportingPreference,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DiagnosticsDisclosure } from './diagnostics';
import { DiagnosticsUploadSwitch, type DiagnosticsUploadOutcome } from './diagnostics-upload';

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
  fireEvent.click(screen.getByText('Diagnostics'));
  return screen.getByRole('switch', { name: 'Send diagnostics automatically' });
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
    expect(describedBy(toggle)).toMatch(/sends this error now.*may contain private content/u);
    expect(upload).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(readErrorReportingPreference().enabled).toBe(true);
    expect(screen.getByText('Sending this error…')).toBeTruthy();

    await act(async () => { pending.resolve('sent'); });
    expect(upload).toHaveBeenCalledOnce();
    expect(screen.getByText(/this error was sent/iu)).toBeTruthy();
  });

  it('sends on arrival when reporting is already on', async () => {
    writeErrorReportingPreference(true);
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => 'recorded');
    const toggle = renderSwitch(upload);

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByText(/server already recorded this error/iu)).toBeTruthy();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('reports a failed send and retries when reporting is turned on again', async () => {
    const upload = vi.fn<() => Promise<DiagnosticsUploadOutcome>>()
      .mockRejectedValueOnce(new Error('private reporter failure'))
      .mockResolvedValueOnce('sent');
    const toggle = renderSwitch(upload);

    fireEvent.click(toggle);
    expect(await screen.findByText(/could not be sent.*copy the diagnostics/iu)).toBeTruthy();
    expect(document.body.textContent).not.toContain('private reporter failure');

    fireEvent.click(toggle);
    expect(readErrorReportingPreference().enabled).toBe(false);
    expect(screen.queryByText(/could not be sent/iu)).toBeNull();
    fireEvent.click(toggle);
    expect(await screen.findByText(/this error was sent/iu)).toBeTruthy();
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('discards a pending send result after reporting is turned off', async () => {
    const pending = deferred();
    const toggle = renderSwitch(() => pending.promise);

    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await act(async () => { pending.resolve('sent'); });

    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(/this error was sent/iu)).toBeNull();
  });

  it('keeps reporting off and explains why when the setting cannot be saved', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const upload = vi.fn(async (): Promise<DiagnosticsUploadOutcome> => 'sent');
    const toggle = renderSwitch(upload);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/could not be saved/iu)).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();
  });
});
