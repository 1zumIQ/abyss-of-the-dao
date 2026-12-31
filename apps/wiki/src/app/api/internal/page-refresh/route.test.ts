// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  revalidateTag: vi.fn(async (_tags: string[], _durations: unknown) => undefined),
  plan: vi.fn(),
}));

vi.mock('vinext/shims/cache', () => ({
  getDataCacheHandler: () => ({ revalidateTag: mocks.revalidateTag }),
}));
vi.mock('@/platform/catalog', () => ({ requireWikiDatasetReader: () => ({}) }));
vi.mock('@/platform/catalog/page-refresh', () => ({ planWikiPageRefresh: mocks.plan }));

import { GET, POST } from './route';
import { WIKI_PAGE_REFRESH_TOKEN_HEADER, wikiPageRefreshToken } from '@/platform/catalog/page-refresh-target';

const post = (body: unknown, token: string | null = wikiPageRefreshToken()) => POST(new Request(
  'https://wiki.internal/api/internal/page-refresh',
  {
    method: 'POST',
    headers: token === null ? {} : { [WIKI_PAGE_REFRESH_TOKEN_HEADER]: token },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  },
));

const transition = { previous: 'a'.repeat(64), current: 'b'.repeat(64) };

beforeEach(() => {
  mocks.revalidateTag.mockClear();
  mocks.plan.mockReset();
});

describe('internal page refresh route', () => {
  it('purges each locale of the planned pages and the planned routes in one awaited call', async () => {
    mocks.plan.mockResolvedValue({
      kind: 'scoped',
      pages: ['/vws/lore'],
      routes: ['/sitemap.xml'],
    });

    const response = await post({ kind: 'transitions', transitions: [transition] });

    expect(response.status).toBe(204);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.plan).toHaveBeenCalledWith({}, { kind: 'transitions', transitions: [transition] }, expect.any(Function));
    expect(mocks.revalidateTag).toHaveBeenCalledTimes(1);
    expect(mocks.revalidateTag.mock.calls[0]![0].sort()).toEqual(['/en/vws/lore', '/sitemap.xml', '/zh/vws/lore']);
    expect(mocks.revalidateTag.mock.calls[0]![1]).toEqual({ expire: 0 });
  });

  it('purges every stored response for a full refresh', async () => {
    mocks.plan.mockResolvedValue({ kind: 'all' });

    expect((await post({ kind: 'all' })).status).toBe(204);
    expect(mocks.revalidateTag).toHaveBeenCalledWith(['_N_T_/layout'], { expire: 0 });
  });

  it('fails the refresh when the purge is rejected, so the pointer retries it', async () => {
    mocks.plan.mockResolvedValue({ kind: 'all' });
    mocks.revalidateTag.mockRejectedValueOnce(new Error('Cloudflare cache purge failed'));

    await expect(post({ kind: 'all' })).rejects.toThrow('purge failed');
  });

  it('answers a request without this isolate\'s refresh token as missing, without purging', async () => {
    expect((await post({ kind: 'all' }, null)).status).toBe(404);
    expect((await post({ kind: 'all' }, 'guessed')).status).toBe(404);
    expect(mocks.plan).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it('rejects a malformed target without purging', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await post('not json')).status).toBe(400);
    expect((await post({ kind: 'transitions', transitions: [] })).status).toBe(400);
    expect(errors).toHaveBeenCalledTimes(2);
    expect(GET().status).toBe(405);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });
});
