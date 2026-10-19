/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const revalidatePathMock = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

import {
  APPLAUSE_CRON_ROUTE_PATH,
  APPLAUSE_CRON_TOKEN_ENV,
  APPLAUSE_CRON_TOKEN_HEADER,
  buildWeeklyCronRequest,
  dispatchWeeklyCronRevalidation,
  isAuthorizedCronRequest,
  revalidateWeeklyApplausePages,
} from './cron-revalidate';

describe('weekly applause cron revalidation', () => {
  beforeEach(() => {
    revalidatePathMock.mockClear();
    vi.unstubAllEnvs();
  });

  it('invalidates the Gallery page pattern and rankings layout subtree', () => {
    const count = revalidateWeeklyApplausePages();

    expect(count).toBe(2);
    expect(revalidatePathMock).toHaveBeenCalledTimes(2);
    expect(revalidatePathMock).toHaveBeenCalledWith('/[locale]/(route-modal)/[version]/(gallery)', 'page');
    expect(revalidatePathMock).toHaveBeenCalledWith('/[locale]/(route-modal)/applause/rankings', 'layout');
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
    expect(request.redirect).toBe('manual');
  });

  it('dispatches one token-carrying request through the provided handler and reports the status', async () => {
    vi.stubEnv(APPLAUSE_CRON_TOKEN_ENV, 'secret');
    const dispatch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('POST');
      expect(new URL(request.url).pathname).toBe(APPLAUSE_CRON_ROUTE_PATH);
      expect(request.headers.get(APPLAUSE_CRON_TOKEN_HEADER)).toBe('secret');
      return new Response(null, { status: 204 });
    });
    const log = vi.fn();

    const result = await dispatchWeeklyCronRevalidation(dispatch, { log });

    expect(result).toEqual({ dispatched: true, status: 204 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'completed', status: 204 }));
  });

  it.each([
    ['a non-204 response', new Response(null, { status: 200 })],
    ['a redirected response', Object.defineProperty(
      new Response(null, { status: 204 }),
      'redirected',
      { value: true },
    )],
  ])('fails the scheduled invocation for %s', async (_label, response) => {
    vi.stubEnv(APPLAUSE_CRON_TOKEN_ENV, 'secret');
    const dispatch = vi.fn(async () => response);
    const log = vi.fn();

    await expect(dispatchWeeklyCronRevalidation(dispatch, { log }))
      .rejects.toThrow();

    expect(dispatch).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: 'completed' }),
    );
  });

  it('skips the dispatch without a deployment token and records the skip', async () => {
    vi.stubEnv(APPLAUSE_CRON_TOKEN_ENV, undefined);
    const dispatch = vi.fn();
    const log = vi.fn();

    const result = await dispatchWeeklyCronRevalidation(dispatch, { log });

    expect(result).toEqual({ dispatched: false });
    expect(dispatch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'skipped' }));
  });
});
