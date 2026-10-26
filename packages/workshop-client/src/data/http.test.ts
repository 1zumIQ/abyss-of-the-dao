import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  workshopDataFailureKind,
  isRetryableWorkshopDataError,
  parseRetryAfterMilliseconds,
  requestWorkshopData,
  shouldWithdrawWorkshopData,
  WorkshopDataError,
} from './http';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workshop client data HTTP policy', () => {
  it('preserves a validated support reference from a failed response', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' },
    }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } }));
    await expect(requestWorkshopData('/workshop/api/example', z.unknown()))
      .rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', failureId });
  });
  it('correlates a rejected fetch with its path and page lifecycle', async () => {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
    const rejection = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(rejection)
      .mockImplementationOnce(async () => {
        page.dispatchEvent(new Event('pagehide'));
        throw rejection;
      }));

    for (const pageHidden of [false, true]) {
      const failure = await requestWorkshopData(
        '/workshop/api/registry/downloads/counts?packageId=dlc%3Adaoyuan.alpha',
        z.unknown(),
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(WorkshopDataError);
      expect(failure).toMatchObject({
        kind: 'network',
        cause: rejection,
        request: { endpoint: '/workshop/api/registry/downloads/counts', elapsedMs: expect.any(Number), pageHidden },
      });
    }
  });

  it('keeps private reads uncached and authenticated by default', async () => {
    const fetch = vi.fn(async () => Response.json({ value: 4 }));
    vi.stubGlobal('fetch', fetch);

    await expect(requestWorkshopData(
      '/workshop/api/test',
      z.object({ value: z.number() }),
    )).resolves.toEqual({ value: 4 });
    expect(fetch).toHaveBeenCalledWith('/workshop/api/test', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  });

  it('classifies expected failures without using server messages as presentation', () => {
    expect(workshopDataFailureKind(
      new WorkshopDataError('http', 'private server detail', 401),
    )).toBe('authentication');
    expect(workshopDataFailureKind(
      new WorkshopDataError('http', 'private server detail', 403),
    )).toBe('forbidden');
    expect(workshopDataFailureKind(
      new WorkshopDataError('http', 'private server detail', 404),
    )).toBe('not_found');
    expect(workshopDataFailureKind(
      new WorkshopDataError('http', 'private server detail', 429),
    )).toBe('rate_limited');
    expect(workshopDataFailureKind(
      new WorkshopDataError('http', 'private server detail', 503),
    )).toBe('unavailable');
    expect(workshopDataFailureKind(
      new WorkshopDataError('network', 'private server detail'),
    )).toBe('network');
    expect(workshopDataFailureKind(
      new WorkshopDataError('decode', 'private server detail', 200),
    )).toBe('contract');
    expect(workshopDataFailureKind(new Error('private detail'))).toBe('unexpected');
  });

  it('honors seconds and date Retry-After values', () => {
    expect(parseRetryAfterMilliseconds('3', 1_000)).toBe(3_000);
    expect(parseRetryAfterMilliseconds(
      'Thu, 01 Jan 1970 00:00:05 GMT',
      1_000,
    )).toBe(4_000);
    expect(parseRetryAfterMilliseconds('invalid', 1_000)).toBeNull();
  });

  it('retries only network failures and 503 responses', () => {
    expect(isRetryableWorkshopDataError(
      new WorkshopDataError('network', 'offline'),
    )).toBe(true);
    expect(isRetryableWorkshopDataError(
      new WorkshopDataError('http', 'unavailable', 503),
    )).toBe(true);
    for (const status of [400, 401, 403, 404, 409, 422, 429]) {
      expect(isRetryableWorkshopDataError(
        new WorkshopDataError('http', 'terminal', status),
      )).toBe(false);
    }
    expect(isRetryableWorkshopDataError(
      new WorkshopDataError('decode', 'invalid', 200),
    )).toBe(false);
  });

  it('withdraws cached private data for access failures only', () => {
    for (const status of [401, 403, 404]) {
      expect(shouldWithdrawWorkshopData(
        new WorkshopDataError('http', 'denied', status),
      )).toBe(true);
    }
    expect(shouldWithdrawWorkshopData(
      new WorkshopDataError('http', 'conflict', 409),
    )).toBe(false);
    expect(shouldWithdrawWorkshopData(
      new WorkshopDataError('network', 'offline'),
    )).toBe(false);
  });

  it.each([JSON.stringify({ value: 'wrong' }), '{'])(
    'treats invalid successful response data as a terminal decode error: %s', async (source) => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(
        source,
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )));

      const error = await requestWorkshopData(
        '/workshop/api/test',
        z.object({ value: z.number() }),
      ).catch((failure: unknown) => failure);
      expect(error).toMatchObject({ kind: 'decode', status: 200 });
      expect(isRetryableWorkshopDataError(error)).toBe(false);
    },
  );

  it('keeps an interrupted successful response retryable without losing its status or cause', async () => {
    const cause = new TypeError('connection interrupted while reading');
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      start(controller) { controller.error(cause); },
    }), { status: 200, headers: { 'X-Workshop-Failure-Id': failureId } }));

    const error: unknown = await requestWorkshopData('/workshop/api/test', z.unknown())
      .catch((failure: unknown) => failure);

    expect(error).toMatchObject({ kind: 'network', status: 200, failureId, cause });
    expect(isRetryableWorkshopDataError(error)).toBe(true);
  });

  it('keeps a non-JSON 503 retryable and honors Retry-After', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream unavailable', {
      status: 503,
      headers: { 'Retry-After': '4' },
    })));

    await expect(requestWorkshopData(
      '/workshop/api/test',
      z.object({ value: z.number() }),
    )).rejects.toMatchObject({
      kind: 'http',
      status: 503,
      retryAfterMilliseconds: 4_000,
      cause: expect.any(SyntaxError),
    });
  });

  it('accepts only the current versioned HTTP error envelope', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      schemaVersion: 1,
      data: {
        code: 'PACKAGE_STATE_CONFLICT',
        message: 'The package changed',
      },
    }, { status: 409 })));

    await expect(requestWorkshopData(
      '/workshop/api/test',
      z.object({ value: z.number() }),
    )).rejects.toMatchObject({
      kind: 'http',
      status: 409,
      code: 'PACKAGE_STATE_CONFLICT',
      message: 'The package changed',
    });
  });

  it.each([
    ['missing', { data: { code: 'STALE', message: 'stale error' } }],
    ['future', {
      schemaVersion: 2,
      data: { code: 'STALE', message: 'future error' },
    }],
  ])('fails %s HTTP error envelopes closed', async (_label, body) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status: 409 })));

    await expect(requestWorkshopData(
      '/workshop/api/test',
      z.object({ value: z.number() }),
    )).rejects.toMatchObject({
      kind: 'http',
      status: 409,
      code: null,
      message: "The Workshop service is temporarily unavailable",
    });
  });
});
