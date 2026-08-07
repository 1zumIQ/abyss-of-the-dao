/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { versionPath } from '@daoyuan/catalog/versioning/normalization';

const revalidatePathMock = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

import {
  APPLAUSE_CRON_ROUTE_PATH,
  APPLAUSE_CRON_TOKEN_ENV,
  APPLAUSE_CRON_TOKEN_HEADER,
  APPLAUSE_RANKINGS_BOARD_PATH,
  buildWeeklyCronRequest,
  isAuthorizedCronRequest,
  revalidateWeeklyApplausePages,
} from './cron-revalidate';

describe('weekly applause cron revalidation', () => {
  beforeEach(() => {
    revalidatePathMock.mockClear();
    vi.unstubAllEnvs();
  });

  it('invalidates every published Gallery version page and the rankings board layout', () => {
    const count = revalidateWeeklyApplausePages();

    expect(count).toBe(PUBLISHED_VERSION_KEYS.length + 1);
    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(revalidatePathMock).toHaveBeenCalledWith(versionPath(version), 'page');
    }
    expect(revalidatePathMock).toHaveBeenCalledWith(APPLAUSE_RANKINGS_BOARD_PATH, 'layout');
  });

  it('guards the cron route with the deployment token, failing closed when unconfigured', () => {
    expect(isAuthorizedCronRequest(new Request('https://example.test' + APPLAUSE_CRON_ROUTE_PATH, {
      method: 'POST',
      headers: { [APPLAUSE_CRON_TOKEN_HEADER]: 'secret' },
    }))).toBe(false);

    vi.stubEnv(APPLAUSE_CRON_TOKEN_ENV, 'secret');
    expect(isAuthorizedCronRequest(new Request('https://example.test' + APPLAUSE_CRON_ROUTE_PATH, {
      method: 'POST',
      headers: { [APPLAUSE_CRON_TOKEN_HEADER]: 'wrong' },
    }))).toBe(false);
    expect(isAuthorizedCronRequest(new Request('https://example.test' + APPLAUSE_CRON_ROUTE_PATH, {
      method: 'POST',
      headers: { [APPLAUSE_CRON_TOKEN_HEADER]: 'secret' },
    }))).toBe(true);
  });

  it('builds the internal cron dispatch request', () => {
    const request = buildWeeklyCronRequest('https://daoyuan.mayuworld.com', 'secret');

    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe(APPLAUSE_CRON_ROUTE_PATH);
    expect(request.headers.get(APPLAUSE_CRON_TOKEN_HEADER)).toBe('secret');
  });
});
