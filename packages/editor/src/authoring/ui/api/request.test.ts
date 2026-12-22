import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { isRetryableWorkshopDataError } from '@daoyuan/workshop-client/data';

import {
  authoring,
  presentWorkshopAuthoringFailure,
  requestData,
  WorkshopAuthoringApiError,
} from './request';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('interrupted response bodies', () => {
  const interrupted = () => new Response(new ReadableStream({
    start(controller) { controller.error(new TypeError('connection lost')); },
  }), { status: 200 });

  it('lets a read whose body stopped early be tried again, as the shared client does', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(interrupted());

    const error = await requestData('/workshop/api/drafts/draft/editor', z.unknown(), authoring('get_editor_shell'))
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ name: 'WorkshopDataError', reason: 'response-interrupted', stage: 'response', status: 200 });
    expect(isRetryableWorkshopDataError(error)).toBe(true);
  });

  it('keeps the outcome of a write whose answer stopped early unknown', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(interrupted());

    await expect(requestData('/workshop/api/drafts/draft/basic', z.unknown(), authoring('updateBasic'), { method: 'PUT' }))
      .rejects.toMatchObject({ name: 'DraftMutationRequestError', reason: 'response-interrupted', uncertain: true });
  });
});

describe('Workshop validation admission guidance', () => {
  it.each([
    { method: 'GET', status: 200, name: 'WorkshopDataError', reason: 'response-not-json' },
    { method: 'GET', status: 503, name: 'WorkshopDataError', reason: 'http-status' },
    { method: 'POST', status: 503, name: 'DraftMutationRequestError', uncertain: true },
  ])('preserves the JSON cause for $method HTTP $status', async ({ method, status, ...failure }) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('upstream unavailable', { status }));

    await expect(requestData('/workshop/api/drafts/draft', z.unknown(), authoring('get_editor_shell'), { method }))
      .rejects.toMatchObject({ ...failure, cause: expect.any(SyntaxError) });
  });

  it.each([
    ['VALIDATION_RATE_LIMITED', 429, "Too many validation requests"],
    ['VALIDATION_CAPACITY_EXCEEDED', 429, "already running"],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 409, "Not enough validation quota"],
    ['SERVICE_UNAVAILABLE', 429, "Too many requests"],
    ['FUTURE_VALIDATION_LIMIT', 429, "Too many requests"],
    ['FUTURE_VALIDATION_QUOTA', 409, "state changed"],
  ])('decodes %s with actionable or compatible fallback guidance', async (code, status, guidance) => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      data: { code, message: 'private server detail' },
    }), { status, headers: {
      'X-Workshop-Failure-Id': failureId,
      ...(status === 429 ? { 'Retry-After': '60' } : {}),
    } }));

    const error = await requestData(
      '/workshop/api/drafts/draft/validate',
      z.unknown(),
      { subsystem: 'validation', operation: 'validate_draft' },
      { method: 'POST' },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(WorkshopAuthoringApiError);
    expect(error).toMatchObject({
      code, status, failureId,
      retryAfterMilliseconds: status === 429 ? 60_000 : null,
    });
    const message = presentWorkshopAuthoringFailure(error, "Action did not complete");
    expect(message).toContain(guidance);
    expect(message).not.toContain('private server detail');
  });
});
