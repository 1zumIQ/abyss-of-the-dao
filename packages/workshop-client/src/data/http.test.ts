import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  workshopDataFailureKind,
  isRetryableWorkshopDataError,
  requestWorkshopData,
  shouldWithdrawWorkshopData,
  WorkshopDataError,
} from './http';
import { parseRetryAfterMilliseconds } from './request-exchange';

const report = { subsystem: 'review', operation: 'list_queue' } as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workshop client data HTTP policy', () => {
  it('preserves a validated support reference from a failed response', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' },
    }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } }));
    await expect(requestWorkshopData('/workshop/api/example', z.unknown(), report))
      .rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', failureId });
  });
  it('reads the shared failure header and keeps the response Ray ID with the query-free path', async () => {
    const failureId = '9a1c2b3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
    vi.stubGlobal('fetch', async () => new Response('upstream unavailable', {
      status: 502,
      headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': '8f3a1b2c3d4e5f60-NRT' },
    }));
    await expect(requestWorkshopData('/workshop/api/drafts/example?revision=4', z.unknown(), report))
      .rejects.toMatchObject({
        status: 502,
        failureId,
        request: { endpoint: '/workshop/api/drafts/example', requestId: '8f3a1b2c3d4e5f60-NRT' },
      });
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
        report,
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(WorkshopDataError);
      expect(failure).toMatchObject({
        reason: 'request-failed',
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
      report,
    )).resolves.toEqual({ value: 4 });
    expect(fetch).toHaveBeenCalledWith('/workshop/api/test', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  });

  it.each([
    [new WorkshopDataError('http-status', 'private server detail', 401), 'authentication'],
    [new WorkshopDataError('http-status', 'private server detail', 403), 'forbidden'],
    [new WorkshopDataError('http-status', 'private server detail', 404), 'not_found'],
    [new WorkshopDataError('http-status', 'private server detail', 429), 'rate_limited'],
    [new WorkshopDataError('http-status', 'private server detail', 503), 'unavailable'],
    [new WorkshopDataError('request-failed', 'private server detail'), 'network'],
    [new WorkshopDataError('response-incompatible', 'private server detail', 200), 'contract'],
    [new Error('private detail'), 'unexpected'],
  ])('classifies %o as %s without reading its message', (error, kind) => {
    expect(workshopDataFailureKind(error)).toBe(kind);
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
      new WorkshopDataError('request-failed', 'offline'),
    )).toBe(true);
    expect(isRetryableWorkshopDataError(
      new WorkshopDataError('http-status', 'unavailable', 503),
    )).toBe(true);
    for (const status of [400, 401, 403, 404, 409, 422, 429]) {
      expect(isRetryableWorkshopDataError(
        new WorkshopDataError('http-status', 'terminal', status),
      )).toBe(false);
    }
    expect(isRetryableWorkshopDataError(
      new WorkshopDataError('response-incompatible', 'invalid', 200),
    )).toBe(false);
  });

  it('withdraws cached private data for access failures only', () => {
    for (const status of [401, 403, 404]) {
      expect(shouldWithdrawWorkshopData(
        new WorkshopDataError('http-status', 'denied', status),
      )).toBe(true);
    }
    expect(shouldWithdrawWorkshopData(
      new WorkshopDataError('http-status', 'conflict', 409),
    )).toBe(false);
    expect(shouldWithdrawWorkshopData(
      new WorkshopDataError('request-failed', 'offline'),
    )).toBe(false);
  });

  it.each([
    [JSON.stringify({ value: 'wrong' }), 'response-incompatible', 'result'],
    ['{', 'response-not-json', 'response'],
  ])(
    'treats invalid successful response data as terminal: %s', async (source, reason, stage) => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(
        source,
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )));

      const error = await requestWorkshopData(
        '/workshop/api/test',
        z.object({ value: z.number() }),
        report,
      ).catch((failure: unknown) => failure);
      expect(error).toMatchObject({ reason, stage, status: 200 });
      expect(isRetryableWorkshopDataError(error)).toBe(false);
    },
  );

  it('keeps an interrupted successful response retryable without losing its status or cause', async () => {
    const cause = new TypeError('connection interrupted while reading');
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      start(controller) { controller.error(cause); },
    }), { status: 200, headers: { 'X-Workshop-Failure-Id': failureId } }));

    const error: unknown = await requestWorkshopData('/workshop/api/test', z.unknown(), report)
      .catch((failure: unknown) => failure);

    expect(error).toMatchObject({ reason: 'response-interrupted', status: 200, failureId, cause });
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
      report,
    )).rejects.toMatchObject({
      reason: 'http-status',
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
      report,
    )).rejects.toMatchObject({
      reason: 'http-status',
      status: 409,
      code: 'PACKAGE_STATE_CONFLICT',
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

    const error: unknown = await requestWorkshopData(
      '/workshop/api/test',
      z.object({ value: z.number() }),
      report,
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ reason: 'http-status', status: 409, code: null });
    expect(error).not.toMatchObject({ message: body.data.message });
  });
});
