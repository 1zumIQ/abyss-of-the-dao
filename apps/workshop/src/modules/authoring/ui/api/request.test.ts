import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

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
    ['VALIDATION_RATE_LIMITED', 429, '校验请求过于频繁'],
    ['VALIDATION_CAPACITY_EXCEEDED', 429, '校验任务正在排队或运行'],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 409, '可编辑草稿的校验快照额度'],
    ['SERVICE_UNAVAILABLE', 429, '请求过于频繁'],
    ['FUTURE_VALIDATION_LIMIT', 429, '请求过于频繁'],
    ['FUTURE_VALIDATION_QUOTA', 409, '服务器状态已经变化'],
  ])('decodes %s with actionable or compatible fallback guidance', async (code, status, guidance) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      data: { code, message: 'private server detail' },
    }), { status }));

    const error = await requestData(
      '/workshop/api/drafts/draft/validate',
      z.unknown(),
      { method: 'POST' },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(WorkshopAuthoringApiError);
    expect(error).toMatchObject({ code, status });
    const message = presentWorkshopAuthoringFailure(error, '操作未完成');
    expect(message).toContain(guidance);
    expect(message).not.toContain('private');
    if (code === 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED') {
      expect(message).not.toMatch(/稍后|等待|频繁/u);
    }
  });
});
