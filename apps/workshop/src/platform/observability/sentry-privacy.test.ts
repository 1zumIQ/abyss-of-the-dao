import type { ErrorEvent } from '@sentry/core';
import { describe, expect, it } from 'vitest';

import { sanitizeWorkshopSentryEvent } from './sentry-privacy';

describe('Workshop Sentry privacy gate', () => {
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
