import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDiff: vi.fn(async () => new Response('diff')),
}));

vi.mock('../../../_lib/runtime-handlers', () => ({
  workshopReviewHttpHandlers: {
    getDiff: mocks.getDiff,
  },
}));

import { GET, dynamic, runtime } from './route';

describe('review submission diff route', () => {
  it('owns the dynamic Node GET wiring and forwards exact route parameters', async () => {
    const request = new Request(
      'https://daoyuan.example/workshop/api/review/submissions/submission/diff',
    );
    const params = Promise.resolve({ submissionId: 'submission' });

    const response = await GET(request, { params });

    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(mocks.getDiff).toHaveBeenCalledWith(request, params);
    await expect(response.text()).resolves.toBe('diff');
  });
});
