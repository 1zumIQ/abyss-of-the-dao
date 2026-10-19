import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
  workshopMutationErrorSchema,
} from './client-http';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workshop shell mutation HTTP errors', () => {
  it('presents shared transport failures without exposing server detail', () => {
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 401),
      'The action did not complete',
    )).toBe("Your session has expired. Sign in again and retry.");
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 403),
      'The action did not complete',
    )).toBe("This account does not have permission to perform this action.");
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 403, 'WORKSHOP_ACCESS_DENIED'),
      'The action did not complete',
    )).toMatch(/temporarily unavailable.*Try again/i);
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 429),
      'The action did not complete',
    )).toBe("Too many requests. Try again later.");
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('safe client uncertainty', null, null, true),
      'The action did not complete',
    )).toBe('safe client uncertainty');
    expect(presentWorkshopMutationFailure(new Error('private'), 'The action did not complete'))
      .toBe('The action did not complete');
  });

  it('strips same-version additions and fails closed on future schemas', () => {
    expect(workshopMutationErrorSchema.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        internalDetail: 'private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    });
    expect(workshopMutationErrorSchema.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });

  it('reports refresh failure without reclassifying a committed command', async () => {
    expect(await refreshWorkshopProjection()).toBe(true);
    expect(await refreshWorkshopProjection(vi.fn().mockResolvedValue(undefined)))
      .toBe(true);
    expect(await refreshWorkshopProjection(vi.fn().mockRejectedValue(
      new Error('private refresh detail'),
    ))).toBe(false);
  });

  it('preserves a command identity for an explicit unknown server outcome', async () => {
    vi.stubGlobal('window', {
      location: {
        origin: 'https://daoyuan.example',
        href: 'https://daoyuan.example/workshop/review',
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'private server detail',
        outcomeUnknown: true,
      },
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(sendWorkshopMutation({
      pathname: '/workshop/api/review/publications/example/attempts',
      body: {},
      responseSchema: z.unknown(),
    })).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      outcomeUnknown: true,
      message: expect.stringContaining('outcome is unconfirmed'),
    });
  });

  it.each([
    { kind: 'structured admission rejection', body: JSON.stringify({
      schemaVersion: 1,
      data: { code: 'WORKSHOP_ACCESS_UNAVAILABLE', message: 'Access could not be checked.' },
    }), contentType: 'application/json', outcomeUnknown: false },
    { kind: 'non-JSON failure', body: 'unavailable', contentType: 'text/plain', outcomeUnknown: true },
  ])('preserves outcome certainty for a 503 $kind', async ({ body, contentType, outcomeUnknown }) => {
    vi.stubGlobal('window', {
      location: {
        origin: 'https://daoyuan.example',
        href: 'https://daoyuan.example/workshop/review',
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {
      status: 503,
      headers: { 'Content-Type': contentType },
    })));

    await expect(sendWorkshopMutation({
      pathname: '/workshop/api/review/publications/example/attempts',
      body: {},
      responseSchema: z.unknown(),
    })).rejects.toMatchObject({ status: 503, outcomeUnknown });
  });
});
