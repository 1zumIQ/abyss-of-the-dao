import type { ErrorEvent } from '@sentry/core';
import { describe, expect, it } from 'vitest';

import { sanitizeWorkshopSentryEvent } from './sentry-privacy';

const watermarkFailure = {
  schemaVersion: 1 as const,
  event: 'workshop.failure' as const,
  failureId: 'e34c4d4a-44fe-4396-b124-946c000d6f26',
  level: 'warning' as const,
  runtime: 'browser' as const,
  environment: 'production' as const,
  boundary: 'react' as const,
  subsystem: 'session' as const,
  operation: 'local_preview_check',
  error: {
    kind: 'client-profile-watermark',
    code: 'client-profile-watermark',
    counters: { releases: 600, entries: 9_000 },
  },
};

describe('Workshop Sentry privacy gate', () => {
  it('distinguishes the known network-loss and render-abort messages on the same server owner', () => {
    const failure = {
      ...watermarkFailure,
      level: 'error' as const, runtime: 'cloudflare-worker' as const,
      subsystem: 'observability' as const, operation: 'handle_next_request',
      error: { kind: 'UnknownFailure' },
    };
    const messages = [
      'Network connection lost.',
      'The render was aborted by the server without a reason.',
      'An arbitrary failure message',
    ];
    const fingerprints = messages.map(value => sanitizeWorkshopSentryEvent({
      type: undefined, contexts: { workshop: failure },
      exception: { values: [{ type: 'Error', value }] },
    }, {})?.fingerprint);
    const base = ['{{ default }}', 'workshop', 'cloudflare-worker', 'observability', 'handle_next_request'];
    expect(fingerprints).toEqual([
      [...base, 'network-connection-lost'], [...base, 'render-aborted'], base,
    ]);
  });

  it('retains underlying exception grouping for generic Workflow failures', () => {
    const failure = {
      ...watermarkFailure,
      level: 'error' as const,
      runtime: 'cloudflare-worker' as const,
      boundary: 'workflow' as const,
      subsystem: 'publication' as const,
      operation: 'recover_expired_workflow',
      error: {
        kind: 'PublicationWorkflowRuntimeError',
        code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
        phase: 'recovery_read',
      },
    };
    const exception = { type: 'TypeError', value: 'Transport rejected the recovery read' };
    const event = sanitizeWorkshopSentryEvent({
      type: undefined,
      contexts: { workshop: failure }, exception: { values: [exception] },
    }, {});
    expect(event?.fingerprint).toEqual([
      '{{ default }}', 'workshop', 'cloudflare-worker', 'publication',
      'recover_expired_workflow', 'recovery_read', 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
    ]);
    expect(event?.exception?.values).toEqual([exception]);
  });

  it('keeps the owner warning and counters ahead of a large LogTape error context', () => {
    const event = sanitizeWorkshopSentryEvent({
      contexts: { Error: { input: Array.from({ length: 50 }, () => Array(50).fill('value')) } },
      extra: { failure: watermarkFailure, diagnosticCount: 3 },
      environment: 'preview',
      level: 'error',
      exception: { values: [{ type: 'Error', value: 'private' }] },
    } as never, {});
    expect(event?.level).toBe('warning');
    expect(event?.environment).toBe('production');
    expect(event?.contexts?.workshop).toEqual(watermarkFailure);
    expect(event?.tags?.['workshop.code']).toBe('client-profile-watermark');
    expect(event?.extra).toEqual({ _diagnosticTruncation: { reason: 'event-node-budget' } });
  });

  it('indexes a known write outcome without changing the grouping', () => {
    const failure = {
      ...watermarkFailure,
      level: 'error' as const,
      runtime: 'cloudflare-worker' as const,
      boundary: 'http' as const,
      subsystem: 'administration' as const,
      operation: 'notifications_create',
      workItemId: '8ca6f7fc-fae0-4469-baf8-59b8fe076d60',
      outcome: 'unknown' as const,
      error: { kind: 'NotificationStorageError', phase: 'notification_rpc' },
    };
    const event = sanitizeWorkshopSentryEvent({ contexts: { workshop: failure } } as never, {});
    expect(event?.tags).toMatchObject({
      'workshop.outcome': 'unknown',
      'workshop.work_item_id': failure.workItemId,
    });
    expect(event?.contexts?.workshop).toEqual(failure);
    expect(event?.fingerprint).toEqual([
      'workshop', 'administration', 'notifications_create',
      'NotificationStorageError', 'notification_rpc',
    ]);
  });

  it('keeps safe Registry reasons distinct in the outgoing fingerprint', () => {
    const reasons = [
      'INDEX_INTEGRITY_INVALID',
      'DESCRIPTOR_SIGNATURE_INVALID',
    ] as const;
    const sanitized = reasons.map(reason => sanitizeWorkshopSentryEvent({
      type: undefined,
      contexts: {
        workshop: {
          schemaVersion: 1,
          event: 'workshop.failure',
          failureId: '00000000-0000-4000-8000-000000000000',
          level: 'error',
          runtime: 'browser',
          environment: 'test',
          boundary: 'react',
          subsystem: 'registry',
          operation: 'local_preview_start',
          retryable: true,
          error: {
            kind: 'WorkshopPreviewFailure',
            code: 'REGISTRY_INVALID',
            reason,
            classification: 'registry',
            phase: 'registry-load',
            retryable: true,
          },
        },
      },
    }, {
      originalException: new Error('private Registry verifier detail'),
    }));

    expect(sanitized.map(event => event?.fingerprint)).toEqual([
      ['workshop', 'registry', 'local_preview_start', reasons[0], 'registry-load'],
      ['workshop', 'registry', 'local_preview_start', reasons[1], 'registry-load'],
    ]);
  });

  it('preserves SDK exception chains, source context, Debug IDs and diagnostic data', () => {
    const event = {
      type: undefined,
      request: { url: 'https://example.test/workshop?configuration=draft' },
      extra: { settings: { preset: 'Custom preset' }, entry: { content: 'Related worldbook text' } },
      contexts: { browser: { name: 'WebView', version: '149.0' } },
      breadcrumbs: [{ category: 'fetch', message: 'Load configuration' }],
      release: 'workshop/2026.10.19',
      exception: { values: [{
        type: 'SyntaxError', value: 'Invalid regular expression: /[/: Unterminated character class',
        mechanism: { type: 'generic', handled: true },
        stacktrace: { frames: [{ filename: '/src/regex.ts', lineno: 12, colno: 8,
          context_line: 'new RegExp(rule.findRegex)', vars: { findRegex: '[' } }] },
      }, { type: 'Error', value: 'Applying the selected rule failed' }] },
      debug_meta: { images: [{ type: 'sourcemap', code_file: '/src/regex.ts',
        debug_id: '12345678-1234-1234-1234-123456789abc' }] },
    } satisfies ErrorEvent;
    expect(sanitizeWorkshopSentryEvent(event, { originalException: new Error('Apply failed') }))
      .toEqual({ ...event, tags: { 'daoyuan.app': 'workshop' } });
  });

  it('exposes correlation and outcome filters without adding them to grouping', () => {
    const failure = {
      ...watermarkFailure,
      boundary: 'http', runtime: 'cloudflare-worker',
      subsystem: 'publication', operation: 'get_publication_status',
      httpStatus: 503, httpCode: 'SERVICE_UNAVAILABLE',
      requestId: '0123456789abcdef', workItemId: 'publication_1',
    };
    const event = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: failure } }, {});
    expect(event?.tags).toMatchObject({
      'daoyuan.app': 'workshop', 'daoyuan.runtime': 'cloudflare-worker',
      'workshop.boundary': 'http', 'workshop.http_status': '503',
      'workshop.http_code': 'SERVICE_UNAVAILABLE',
      'workshop.request_id': failure.requestId, 'workshop.work_item_id': failure.workItemId,
      // The shared pivots every app sets with the same meaning.
      'daoyuan.failure_id': failure.failureId, 'daoyuan.request_id': failure.requestId,
      'daoyuan.work_item_id': failure.workItemId, 'daoyuan.operation': 'get_publication_status',
      // The owner's specific code wins over the public HTTP code.
      'daoyuan.reason': 'client-profile-watermark',
    });
    const another = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: {
      ...failure, workItemId: 'publication_2', requestId: 'fedcba9876543210',
    } } }, {});
    expect(event?.fingerprint).toEqual(another?.fingerprint);
  });
});
