import { beforeEach, describe, expect, it, vi } from 'vitest';

const observability = vi.hoisted(() => ({
  initialize: vi.fn(),
}));

vi.mock('./bootstrap', () => ({
  initializeWorkshopBrowserObservability: observability.initialize,
}));

import { loadWorkshopBrowserObservability } from './loader';

describe('Workshop browser observability loader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not load optional observability unless it is exactly enabled', async () => {
    loadWorkshopBrowserObservability('false', undefined);
    await new Promise<void>(resolve => queueMicrotask(resolve));

    expect(observability.initialize).not.toHaveBeenCalled();
  });

  it('initializes optional observability with the configured public DSN', async () => {
    loadWorkshopBrowserObservability(
      'true',
      'https://public@example.com/42',
    );

    await vi.waitFor(() => {
      expect(observability.initialize).toHaveBeenCalledWith(
        'https://public@example.com/42',
      );
    });
  });

  it('contains optional initialization failures', async () => {
    observability.initialize.mockImplementationOnce(() => {
      throw new Error('initialization failed');
    });

    expect(() => {
      loadWorkshopBrowserObservability('true', undefined);
    }).not.toThrow();

    await new Promise<void>(resolve => queueMicrotask(resolve));
    await new Promise<void>(resolve => queueMicrotask(resolve));
  });
});
