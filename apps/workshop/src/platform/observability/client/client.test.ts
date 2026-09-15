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
import { WorkshopCryptoError } from '@daoyuan/catalog/embed/protocol/workshop-crypto';
import { sanitizeWorkshopSentryEvent } from '../sentry-privacy';

describe('Workshop client failure capture', () => {
  it('returns the same identity that is available in the local and remote report', () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('private state');
    const context = { subsystem: 'session', operation: 'preview_start', failureId: 'e34c4d4a-44fe-4396-b124-946c000d6f26' } as const;
    const failureId = reportWorkshopClientFailure(error, context);
    expect(failureId).toBe(context.failureId);
    expect(output.mock.calls[0]?.[0]).toContain(failureId);
    expect(sentry.scope.setContext.mock.calls[0]?.[1].failureId).toBe(failureId);
    expect(reportWorkshopClientFailure(error, context)).toBe(failureId);
    expect(output).toHaveBeenCalledOnce();
  });
  it.each(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'preserves %s through the outgoing privacy filter without crypto', (reason) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new WorkshopCryptoError(reason, 'SHA-256', 'digest', { cause: new Error('private verifier material') });
      vi.stubGlobal('crypto', undefined);
      try {
        reportWorkshopClientFailure(error, {
          subsystem: 'registry', operation: 'artifact_download',
          errorProjection: { kind: error.name, code: error.code, reason: error.reason },
        });
        const failure = sentry.scope.setContext.mock.calls[0]?.[1];
        const event = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: failure } }, { originalException: error });
        expect(event?.fingerprint).toEqual(['workshop', 'registry', 'artifact_download', reason]);
        expect(JSON.stringify(event)).not.toContain('private verifier material');
        expect(failure.failureId).toBe('00000000-0000-4000-8000-000000000000');
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('keeps failure handling usable when both console and Sentry throw', () => {
    vi.spyOn(console, 'error').mockImplementation(() => { throw new Error('console unavailable'); });
    sentry.captureException.mockImplementationOnce(() => { throw new Error('Sentry unavailable'); });
    const error = new WorkshopCryptoError('CRYPTO_OPERATION_FAILED', 'Ed25519', 'verify');
    expect(() => reportWorkshopClientFailure(error, {
      subsystem: 'registry', operation: 'artifact_download', errorProjection: { kind: error.name, code: error.code, reason: error.reason },
    })).not.toThrow();
    expect(error.reason).toBe('CRYPTO_OPERATION_FAILED');
  });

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
      'registry-load',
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
