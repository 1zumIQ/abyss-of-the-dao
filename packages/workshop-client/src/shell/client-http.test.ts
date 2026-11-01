import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  presentWorkshopMutationFailure,
  presentWorkshopMutationFailureFacts,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
  workshopMutationErrorSchema,
  workshopMutationFailureDetails,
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
    )).toBe("The network connection failed and the outcome is unconfirmed. Retry with the same content.");
    expect(presentWorkshopMutationFailure(new Error('private'), 'The action did not complete'))
      .toBe('The action did not complete');
  });

  it('localizes shared failure copy without dropping the unknown outcome', () => {
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', 401), '未完成', 'zh')).toBe('登录已过期，请重新登录后重试。');
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', null, null, true), '未完成', 'zh'))
      .toBe('网络连接失败，操作结果未确认。请使用相同内容重试。');
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', 200, null, true, null, undefined, 'result'), 'x'))
      .toBe('The server returned incomplete state. Reload the state.');
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', 400), '未完成', 'zh')).toBe('未完成');
  });

  it('presents request facts and mismatched outcomes without diagnostic-message input', () => {
    const facts = {
      status: 200, code: 'MUTATION_OUTCOME_MISMATCH', outcomeUnknown: true,
      failureId: null, stage: 'result' as const,
    };
    expect(presentWorkshopMutationFailureFacts(facts, 'The action failed.', 'en'))
      .toMatch(/differs from the current request.*confirm the outcome/u);
    expect(presentWorkshopMutationFailureFacts(facts, '操作失败。', 'zh'))
      .toMatch(/与当前请求不一致.*确认操作结果/u);
    const mismatch = presentWorkshopMutationFailure(
      new WorkshopMutationError('Private internal English diagnostic', 200, facts.code, true, null, undefined, 'result'),
      '操作失败。', 'zh',
    );
    expect(mismatch).toMatch(/与当前请求不一致.*确认操作结果/u);
    expect(mismatch).not.toContain('Private internal');
    expect(presentWorkshopMutationFailureFacts({ ...facts, status: 400, code: 'FUTURE_CODE', outcomeUnknown: false }, '操作失败。', 'zh'))
      .toBe('操作失败。');
    expect(presentWorkshopMutationFailureFacts(null, '操作失败。', 'zh')).toBe('操作失败。');
  });

  it('keeps the correlation, status and known outcome as copyable facts', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 409, 'STALE', false, failureId), 'op')).toEqual({
      failureId, code: 'STALE', operation: 'op', stage: 'rejected', httpStatus: 409, outcome: 'rejected',
    });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 502, null, true, failureId, undefined, 'response'), 'op'))
      .toMatchObject({ outcome: 'unconfirmed', stage: 'response', httpStatus: 502 });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', null, null, false, null, undefined, 'not-sent'), 'op'))
      .toMatchObject({ outcome: 'not_sent' });
    expect(workshopMutationFailureDetails(new Error('other'), 'op')).toBeNull();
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
