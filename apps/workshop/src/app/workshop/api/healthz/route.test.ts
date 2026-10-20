import { afterEach, describe, expect, it, vi } from 'vitest';

import { dynamic, GET, runtime } from './route';

const ENABLE_VARIABLE = 'DAOYUAN_WORKSHOP_ZONE_ENABLED';

afterEach(() => vi.unstubAllEnvs());

function expectHealthzHeaders(response: Response): void {
  expect([...response.headers]).toEqual([
    ['cache-control', 'no-store'],
    ['cloudflare-cdn-cache-control', 'no-store'],
    ['referrer-policy', 'no-referrer'],
    ['x-content-type-options', 'nosniff'],
    ['x-daoyuan-monitor-component', 'workshop-runtime'],
    ['x-daoyuan-zone', 'workshop'],
    ['x-robots-tag', 'noindex, nofollow, noarchive'],
  ]);
}

describe('Workshop healthz route', () => {
  it('reports process liveness only when the Workshop flag is exactly true', async () => {
    vi.stubEnv(ENABLE_VARIABLE, 'true');

    const response = GET();

    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(response.status).toBe(204);
    expectHealthzHeaders(response);
    expect(response.body).toBeNull();
    await expect(response.text()).resolves.toBe('');
  });

  it.each(['false', 'TRUE', ' true', '1', ''])(
    'fails closed for the non-canonical flag value %j',
    async (value) => {
      vi.stubEnv(ENABLE_VARIABLE, value);

      const response = GET();

      expect(response.status).toBe(404);
      expectHealthzHeaders(response);
      expect(response.body).toBeNull();
      await expect(response.text()).resolves.toBe('');
    },
  );

  it('fails closed when the Workshop flag is absent', () => {
    vi.stubEnv(ENABLE_VARIABLE, undefined);

    const response = GET();

    expect(response.status).toBe(404);
    expectHealthzHeaders(response);
  });

});
