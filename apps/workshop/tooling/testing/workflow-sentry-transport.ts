import { resetSync } from '@logtape/logtape';
import { parseEnvelope, type ErrorEvent } from '@sentry/core';
import { env } from 'cloudflare:workers';
import { onTestFinished, vi } from 'vitest';

/** Keep the real Workflow SDK and LogTape path, replacing only delivery. */
export function recordWorkflowSentryEvents() {
  const events: ErrorEvent[] = [];
  const configured = Symbol.for('daoyuan.workshop.logtape.configured');
  const scope = globalThis as typeof globalThis & { [configured]?: true };
  const previousEnvironment = { ...env };
  const sentryEnvironment = {
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
    SENTRY_DSN: 'https://public@example.com/42',
  };
  resetSync();
  delete scope[configured];
  Object.assign(env, sentryEnvironment);
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
      if (header.type === 'event') {
        events.push(payload as ErrorEvent);
      }
    }
    return new Response(null, { status: 200 });
  });
  onTestFinished(() => {
    fetch.mockRestore();
    resetSync();
    delete scope[configured];
    for (const key of Object.keys(env)) Reflect.deleteProperty(env, key);
    Object.assign(env, previousEnvironment);
  });
  return { events, environment: sentryEnvironment };
}
