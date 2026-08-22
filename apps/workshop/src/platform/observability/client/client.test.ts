import { beforeEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  scope: {
    setContext: vi.fn(),
    setFingerprint: vi.fn(),
    setTag: vi.fn(),
  },
}));

vi.mock('@sentry/nextjs', () => ({
  captureException: sentry.captureException,
  withScope(callback: (scope: typeof sentry.scope) => void) {
    callback(sentry.scope);
  },
}));

import { reportWorkshopClientFailure } from './index';

describe('Workshop client failure capture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('captures one sanitized event for a client render failure', () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const error = Object.assign(new Error('private browser state'), {
      name: 'WorkshopImageError',
      code: 'SOURCE_DECODE_FAILED',
    });

    reportWorkshopClientFailure(error, {
      subsystem: 'assets',
      operation: 'render_asset_editor',
    });
    reportWorkshopClientFailure(error, {
      subsystem: 'assets',
      operation: 'render_asset_editor',
    });

    expect(sentry.captureException).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), error);
    expect(sentry.scope.setContext).toHaveBeenCalledWith(
      'workshop',
      expect.objectContaining({
        runtime: 'browser',
        boundary: 'react',
        subsystem: 'assets',
        operation: 'render_asset_editor',
        error: {
          kind: 'UnknownFailure',
        },
      }),
    );
    expect(JSON.stringify(sentry.scope.setContext.mock.calls)).not.toContain(
      'private browser state',
    );
  });

  it('leaves server-render failures to the server request boundary', () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const error = Object.assign(new Error('private server render state'), {
      digest: 'server-owned-digest',
    });

    reportWorkshopClientFailure(error, {
      subsystem: 'observability',
      operation: 'render_root',
    });

    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), error);
  });

  it('fingerprints a projected safe reason ahead of a generic error code', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private Registry verifier detail');

    reportWorkshopClientFailure(error, {
      subsystem: 'registry',
      operation: 'local_preview_start',
      errorProjection: {
        kind: 'WorkshopPreviewFailure',
        code: 'REGISTRY_LOAD_FAILED',
        reason: 'INDEX_INTEGRITY_INVALID',
        classification: 'registry',
        phase: 'registry-load',
        retryable: true,
      },
    });

    expect(sentry.scope.setFingerprint).toHaveBeenCalledWith([
      'workshop',
      'registry',
      'local_preview_start',
      'INDEX_INTEGRITY_INVALID',
    ]);
  });

  it('reports a non-Error thrown value locally without inventing a remote error', () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    reportWorkshopClientFailure(undefined, {
      subsystem: 'session',
      operation: 'tavern_capture_snapshot',
    });

    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('tavern_capture_snapshot'),
      undefined,
    );
    expect(sentry.captureException).not.toHaveBeenCalled();
  });
});
