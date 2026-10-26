import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';
import { getWorkshopAuthoringFailureDetails } from '../failures';

import {
  presentWorkshopAuthoringFailure,
  requestData,
  WorkshopAuthoringApiError,
} from './request';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Workshop validation admission guidance', () => {
  it.each([
    { method: 'GET', status: 200, name: 'WorkshopDataError', kind: 'decode' },
    { method: 'GET', status: 503, name: 'WorkshopDataError', kind: 'http' },
    { method: 'POST', status: 503, name: 'DraftMutationRequestError', uncertain: true },
  ])('preserves the JSON cause for $method HTTP $status', async ({ method, status, ...failure }) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('upstream unavailable', { status }));

    await expect(requestData('/workshop/api/drafts/draft', z.unknown(), { method }))
      .rejects.toMatchObject({ ...failure, cause: expect.any(SyntaxError) });
  });

  it.each([
    ['VALIDATION_RATE_LIMITED', 429, "Too many validation requests"],
    ['VALIDATION_CAPACITY_EXCEEDED', 429, "queued or running"],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 409, "Not enough validation quota"],
    ['SERVICE_UNAVAILABLE', 429, "Too many requests"],
    ['FUTURE_VALIDATION_LIMIT', 429, "Too many requests"],
    ['FUTURE_VALIDATION_QUOTA', 409, "content has changed"],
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
    const details = formatWorkshopFailureDetails(getWorkshopAuthoringFailureDetails(error));
    expect(details).toContain(failureId);
    expect(details).toContain(code);
    expect(details).not.toContain('private server detail');
  });
});
