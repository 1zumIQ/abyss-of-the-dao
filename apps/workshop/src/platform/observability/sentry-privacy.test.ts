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
  it('keeps a declared warning level and bounded counters', () => {
    const event = sanitizeWorkshopSentryEvent({
      contexts: { workshop: watermarkFailure },
      environment: 'preview',
      level: 'error',
      exception: { values: [{ type: 'Error', value: 'private' }] },
    } as never, {});
    expect(event?.level).toBe('warning');
    expect(event?.environment).toBe('production');
    expect(event?.contexts?.workshop).toEqual(watermarkFailure);
    expect(event?.tags?.['workshop.code']).toBe('client-profile-watermark');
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
      .toEqual(event);
  });
});
