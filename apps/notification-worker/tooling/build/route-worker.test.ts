import { parseRouteWorkerInput, routeWorkerConfig } from '@daoyuan/workers-builds/route-worker';
import { describe, expect, it, vi } from 'vitest';

import { notificationRouteWorker } from './route-worker';

const input = {
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 3).toString('base64'),
};

it('uses the same private Preview origin for the notification route and session verification', () => {
  vi.stubEnv('DAOYUAN_PREVIEW_ORIGIN', 'https://acceptance.example.org');
  try {
    const worker = routeWorkerConfig(notificationRouteWorker, 'preview');
    expect(worker.env?.preview?.routes).toEqual([{ pattern: 'acceptance.example.org/api/notifications*', zone_name: 'mayuworld.com' }]);
    expect(worker.env?.preview?.vars?.DAOYUAN_AUTH_ORIGIN).toBe('https://acceptance.example.org');
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('the session secret of a deployment input', () => {
  it('accepts the secret the running Worker accepts', () => {
    expect(parseRouteWorkerInput(notificationRouteWorker, 'preview', input).variables)
      .toEqual({ DAOYUAN_AUTH_SESSION_SECRET: input.DAOYUAN_AUTH_SESSION_SECRET });
  });

  it.each([
    ['a short secret', Buffer.alloc(16, 3).toString('base64')],
    // Decodes to 32 bytes, but the last character has nonzero spare bits.
    ['a non-canonical secret', `${'A'.repeat(42)}B=`],
  ])('names %s without quoting it', (_case, secret) => {
    const parse = () => parseRouteWorkerInput(notificationRouteWorker, 'preview', { ...input, DAOYUAN_AUTH_SESSION_SECRET: secret });
    expect(parse).toThrow('- DAOYUAN_AUTH_SESSION_SECRET');
    expect(parse).not.toThrow(secret);
  });
});
