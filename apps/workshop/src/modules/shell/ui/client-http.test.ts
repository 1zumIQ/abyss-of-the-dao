import { describe, expect, it, vi } from 'vitest';

import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  WorkshopMutationError,
  workshopMutationErrorSchema,
} from './client-http';

describe('Workshop shell mutation HTTP errors', () => {
  it('presents shared transport failures without exposing server detail', () => {
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 401),
      '操作未完成',
    )).toBe('登录状态已失效，请重新登录后再试。');
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 403),
      '操作未完成',
    )).toBe('当前账号没有执行这项操作的权限。');
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('private server detail', 429),
      '操作未完成',
    )).toBe('请求过于频繁，请稍后再试。');
    expect(presentWorkshopMutationFailure(
      new WorkshopMutationError('safe client uncertainty', null, null, true),
      '操作未完成',
    )).toBe('safe client uncertainty');
    expect(presentWorkshopMutationFailure(new Error('private'), '操作未完成'))
      .toBe('操作未完成');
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
});
