import { beforeEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  inboundFiltersIntegration: vi.fn(() => ({ name: 'InboundFilters' })),
  functionToStringIntegration: vi.fn(() => ({ name: 'FunctionToString' })),
  globalHandlersIntegration: vi.fn(() => ({ name: 'GlobalHandlers' })),
  linkedErrorsIntegration: vi.fn(() => ({ name: 'LinkedErrors' })),
  dedupeIntegration: vi.fn(() => ({ name: 'Dedupe' })),
}));
const browser = vi.hoisted(() => ({
  makeFetchTransport: vi.fn(() => ({ send: vi.fn(), flush: vi.fn() })),
}));

vi.mock('@sentry/nextjs', () => sentry);
vi.mock('@sentry/browser', () => browser);

import { initializeWorkshopBrowserObservability } from './bootstrap';

describe('Workshop browser Sentry initialization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requires a valid public DSN and supports uncaught errors with linked causes', () => {
    expect(initializeWorkshopBrowserObservability('invalid')).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();

    expect(initializeWorkshopBrowserObservability('https://public@sentry.example/42')).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      dsn: 'https://public@sentry.example/42',
      sendDefaultPii: false,
      defaultIntegrations: false,
      sendClientReports: false,
      transport: expect.any(Function),
      beforeSend: expect.any(Function),
      beforeSendTransaction: expect.any(Function),
      beforeBreadcrumb: expect.any(Function),
    }));
    expect(sentry.globalHandlersIntegration).toHaveBeenCalledOnce();
    expect(sentry.linkedErrorsIntegration).toHaveBeenCalledOnce();
    const options = sentry.init.mock.calls[0]?.[0];
    expect(options).toBeDefined();
    options.transport({ url: 'https://sentry.example/api/42/envelope/' });
    expect(browser.makeFetchTransport).toHaveBeenCalledOnce();
  });

  it('does not let SDK initialization failure affect Workshop', () => {
    sentry.init.mockImplementationOnce(() => { throw new Error('SDK unavailable'); });
    expect(initializeWorkshopBrowserObservability('https://public@sentry.example/42')).toBe(false);
  });
});
