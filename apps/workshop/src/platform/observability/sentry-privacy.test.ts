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

  it('removes request, user, extras, breadcrumbs, and unsafe frame data', () => {
    const error = Object.assign(new Error('database://user:secret@example'), {
      name: 'WorkshopDatabaseConfigurationError',
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
      variableName: 'WORKSHOP_DATABASE',
    });
    const event = {
      type: undefined,
      request: { url: 'https://example.test/private?token=secret' },
      user: { email: 'user@example.test' },
      extra: { requestBody: 'private payload' },
      breadcrumbs: [{ message: 'Bearer secret' }],
      release: 'private/release/path',
      environment: 'preview?token=secret',
      debug_meta: {
        images: [{
          type: 'sourcemap',
          code_file: 'https://example.test/_next/static/chunks/app.js?token=secret',
          debug_id: '12345678-1234-1234-1234-123456789abc',
        }],
      },
      exception: {
        values: [{
          type: 'Error',
          value: error.message,
          stacktrace: {
            frames: [{
              filename: 'https://example.test/_next/static/chunks/app.js?token=secret',
              abs_path: '/Users/private/project/app.js',
              function: 'renderPage',
              lineno: 12,
              colno: 8,
              debug_id: '12345678-1234-1234-1234-123456789abc',
              context_line: 'const token = "secret"',
              vars: { token: 'secret' },
            }],
          },
        }],
      },
    } satisfies ErrorEvent;

    const sanitized = sanitizeWorkshopSentryEvent(event, {
      originalException: error,
    });
    const serialized = JSON.stringify(sanitized);

    expect(sanitized?.exception?.values?.[0]).toMatchObject({
      type: 'UnknownFailure',
      value: 'UnknownFailure',
      stacktrace: {
        frames: [{
          filename: '_next/static/chunks/app.js',
          debug_id: '12345678-1234-1234-1234-123456789abc',
        }],
      },
    });
    expect(sanitized?.debug_meta).toEqual({
      images: [{
        type: 'sourcemap',
        code_file: '_next/static/chunks/app.js',
        debug_id: '12345678-1234-1234-1234-123456789abc',
      }],
    });
    expect(serialized).not.toMatch(
      /user@example|private payload|Bearer|token=|context_line|Users\/private/u,
    );
    expect(sanitized).not.toHaveProperty('request');
    expect(sanitized).not.toHaveProperty('user');
    expect(sanitized).not.toHaveProperty('extra');
    expect(sanitized).not.toHaveProperty('breadcrumbs');
    expect(sanitized).not.toHaveProperty('release');
    expect(sanitized).not.toHaveProperty('environment');
  });

  it('drops local absolute paths instead of retaining their trailing segments', () => {
    const event = {
      type: undefined,
      exception: {
        values: [{
          type: 'Error',
          value: 'private',
          stacktrace: {
            frames: [
              { filename: '/Users/alice/secret-project/src/handler.ts' },
              { filename: 'C:\\Users\\alice\\secret-project\\src\\handler.ts' },
            ],
          },
        }],
      },
    } satisfies ErrorEvent;

    const sanitized = sanitizeWorkshopSentryEvent(event, {
      originalException: new Error('private'),
    });

    expect(sanitized?.exception?.values?.[0]?.stacktrace).toBeUndefined();
    expect(JSON.stringify(sanitized)).not.toMatch(/alice|secret-project|Users/u);
  });
});
