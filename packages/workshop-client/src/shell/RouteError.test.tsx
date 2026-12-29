/** @vitest-environment jsdom */

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';

import { RouteError } from './RouteError';

// The error a production Flight client gives a route boundary for a Server
// Components failure: a generic message and the digest the server recorded.
const renderDigest = '3985550598';

function serverRenderedError(): Error {
  return Object.assign(new Error('An error occurred in the Server Components render.'), { digest: renderDigest });
}

// The error a route boundary receives when vinext renders the error page
// itself for an error that stopped the HTML shell: React's production Flight
// server sends an Error prop without its digest.
function digestlessServerError(): Error {
  return new Error('An error occurred in the Server Components render.');
}

function renderRouteError(error: Error) {
  return render(
    <RouteError
      title="Workshop could not be opened"
      description="Try again later."
      actionLabel="Reload"
      retry={vi.fn()}
      error={error}
      subsystem="session"
      operation="render_workshop"
      reportingAvailable
    />,
  );
}

async function openDiagnostics(): Promise<void> {
  fireEvent.click(await screen.findByText(diagnosticsMessages.en.diagnostics, { selector: 'summary' }));
}

beforeEach(() => {
  writeErrorReportingPreference(false);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  writeErrorReportingPreference(false);
  vi.restoreAllMocks();
});

describe('Workshop route error reporting', () => {
  it('shows the render digest of a server-rendered failure instead of a browser ID', async () => {
    renderRouteError(serverRenderedError());

    await openDiagnostics();
    expect(await screen.findByText(new RegExp(`Render digest: ${renderDigest}`, 'u'))).toBeTruthy();
    expect(screen.queryByText(/Diagnostic ID/u)).toBeNull();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`render digest ${renderDigest}`), expect.any(Error));
  });

  it('keeps a browser diagnostic ID for a failure the browser raised', async () => {
    renderRouteError(new Error('client render failed'));

    await openDiagnostics();
    expect(await screen.findByText(/Diagnostic ID: [0-9a-f-]{36}/u)).toBeTruthy();
    expect(screen.queryByText(/Render digest/u)).toBeNull();
  });

  it('sends no browser event for a server-rendered failure and says it is recorded', async () => {
    const reporter = vi.fn(async () => 'accepted' as const);
    setWorkshopClientRemoteReporter(reporter);
    renderRouteError(serverRenderedError());

    await openDiagnostics();
    fireEvent.click(await screen.findByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically }));

    expect(await screen.findByText(/already recorded/iu)).toBeTruthy();
    expect(reporter).not.toHaveBeenCalled();
  });

  it('reports a server failure that arrives without its digest under a browser ID', async () => {
    const reporter = vi.fn(async () => 'accepted' as const);
    setWorkshopClientRemoteReporter(reporter);
    renderRouteError(digestlessServerError());

    await openDiagnostics();
    expect(await screen.findByText(/Diagnostic ID: [0-9a-f-]{36}/u)).toBeTruthy();
    fireEvent.click(await screen.findByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically }));

    await vi.waitFor(() => expect(reporter).toHaveBeenCalledTimes(1));
  });
});
