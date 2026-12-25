import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const revalidatePathMock = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

import { GET, HEAD, POST } from './route';
import { APPLAUSE_CRON_TOKEN_HEADER } from '@/platform/applause/cron-revalidate';

const ROUTE_URL = 'https://daoyuan.mayuworld.com/api/cron/applause-revalidate';

describe('applause cron revalidation route', () => {
  beforeEach(() => {
    revalidatePathMock.mockClear();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects every method except the internal POST', async () => {
    expect(GET().status).toBe(405);
    expect(HEAD().status).toBe(405);
    expect((await POST(new Request(ROUTE_URL, { method: 'POST' }))).status).toBe(403);
  });

  it('revalidates the weekly pages only for an authorized POST and returns 204 no-store', async () => {
    vi.stubEnv('APPLAUSE_CRON_TOKEN', 'secret');
    const response = await POST(new Request(ROUTE_URL, {
      method: 'POST',
      headers: { [APPLAUSE_CRON_TOKEN_HEADER]: 'secret' },
    }));

    expect(response.status).toBe(204);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(revalidatePathMock).toHaveBeenCalled();
  });

  it('fails closed without performing work when the token is absent', async () => {
    const response = await POST(new Request(ROUTE_URL, {
      method: 'POST',
      headers: { [APPLAUSE_CRON_TOKEN_HEADER]: 'secret' },
    }));

    expect(response.status).toBe(403);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
