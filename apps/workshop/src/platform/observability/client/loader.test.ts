/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const observability = vi.hoisted(() => ({ initialize: vi.fn(() => true) }));

vi.mock('./bootstrap', () => ({
  initializeWorkshopBrowserObservability: observability.initialize,
}));

async function createFixture() {
  vi.resetModules();
  const preference = await import('./error-reporting-preference');
  const { loadWorkshopBrowserObservability } = await import('./loader');
  return { ...preference, loadWorkshopBrowserObservability };
}

describe('Workshop browser observability loader', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('does not load the SDK without deployment permission or user consent', async () => {
    const fixture = await createFixture();
    fixture.loadWorkshopBrowserObservability('false', 'https://public@sentry.example/42');
    fixture.writeWorkshopErrorReportingPreference(true);
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(observability.initialize).not.toHaveBeenCalled();

    fixture.writeWorkshopErrorReportingPreference(false);
    fixture.loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42');
    await new Promise<void>(resolve => queueMicrotask(resolve));
    expect(observability.initialize).not.toHaveBeenCalled();

    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.waitFor(() => expect(observability.initialize).toHaveBeenCalledOnce());
  });

  it('initializes once after opt-in and rechecks consent before finishing an in-flight load', async () => {
    const fixture = await createFixture();
    fixture.loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42');

    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.writeWorkshopErrorReportingPreference(false);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(observability.initialize).not.toHaveBeenCalled();

    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.waitFor(() => expect(observability.initialize).toHaveBeenCalledOnce());
    fixture.writeWorkshopErrorReportingPreference(false);
    fixture.writeWorkshopErrorReportingPreference(true);
    expect(observability.initialize).toHaveBeenCalledOnce();
  });

  it('contains optional initialization failures and can retry later', async () => {
    const fixture = await createFixture();
    observability.initialize.mockImplementationOnce(() => {
      throw new Error('initialization failed');
    });
    fixture.loadWorkshopBrowserObservability('true', 'https://public@sentry.example/42');

    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.waitFor(() => expect(observability.initialize).toHaveBeenCalledOnce());
    fixture.writeWorkshopErrorReportingPreference(false);
    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.waitFor(() => expect(observability.initialize).toHaveBeenCalledTimes(2));
  });
});
