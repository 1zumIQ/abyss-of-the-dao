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

import { captureWorkshopClientFailure } from './index';

describe('Workshop client failure capture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('captures one sanitized event for a client render failure', () => {
    const error = Object.assign(new Error('private browser state'), {
      name: 'WorkshopImageError',
      code: 'SOURCE_DECODE_FAILED',
    });

    captureWorkshopClientFailure(error, {
      subsystem: 'assets',
      operation: 'render_asset_editor',
    });
    captureWorkshopClientFailure(error, {
      subsystem: 'assets',
      operation: 'render_asset_editor',
    });

    expect(sentry.captureException).toHaveBeenCalledOnce();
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
    const error = Object.assign(new Error('private server render state'), {
      digest: 'server-owned-digest',
    });

    captureWorkshopClientFailure(error, {
      subsystem: 'observability',
      operation: 'render_root',
    });

    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('fingerprints a projected safe reason ahead of a generic error code', () => {
    const error = new Error('private Registry verifier detail');

    captureWorkshopClientFailure(error, {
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
});
