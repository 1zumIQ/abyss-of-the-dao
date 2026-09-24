/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  consumerDirectoryPageCodec,
  packageListQueryCodec,
  type ConsumerDirectoryPageV1,
} from '@/modules/registry/domain';

import { useDirectoryCollection } from './use-directory-collection';

const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  context: { value: {} as Record<string, unknown> },
}));

vi.mock(
  '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.context.value,
  }),
);

function directoryPage(
  packageIds: readonly string[],
  nextCursor: string | null,
): ConsumerDirectoryPageV1 {
  return {
    items: packageIds.map((packageId) => ({
      packageId,
      type: 'dlc' as const,
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version: '1.0.0',
        displayName: packageId,
        summary: `${packageId} summary`,
        tags: [],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: ['1.0.0'],
    })),
    nextCursor,
  };
}

/** 每个用例用不同的 tag 取一个独立查询范围:续读缓存按会话共享,范围即隔离。 */
function directoryQuery(tag: 'story' | 'character' | 'gameplay' | null) {
  return {
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ cursor: null, type: 'all', tag, query: null, limit: 60 }),
  };
}

const firstPage = directoryPage(['dlc:daoyuan.alpha', 'dlc:daoyuan.beta'], 'page-2');
const secondPage = directoryPage(['dlc:daoyuan.gamma'], null);

/** 一个用例内的 registry 客户端保持同一身份:完成态记忆按会话共享。 */
let client: { query: typeof mockedRegistry.query };

function useStatus(status: 'loading' | 'ready' | 'failed' | 'expired') {
  mockedRegistry.context.value = {
    consumerRegistry: client,
    status,
    registrySnapshotSource: status === 'ready' || status === 'expired' ? 'current' : null,
  };
}

describe('directory collection walk', () => {
  beforeEach(() => {
    mockedRegistry.query.mockReset();
    client = { query: mockedRegistry.query };
    useStatus('ready');
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => (
      Promise.resolve({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          input.query.data.cursor === 'page-2' ? secondPage : firstPage,
        ),
      })
    ));
  });

  it('remembers a completed walk so a remount starts from the complete collection', async () => {
    const query = directoryQuery(null);
    const view = renderHook(() => useDirectoryCollection(firstPage, query));
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma',
    ]);
    expect(mockedRegistry.query).toHaveBeenCalledTimes(1);

    // 路由返回后的重挂载:首帧就是完整集合,既不闪骨架也不重走本地游标链。
    view.unmount();
    const remounted = renderHook(() => useDirectoryCollection(firstPage, query));
    expect(remounted.result.current.loading).toBe(false);
    expect(remounted.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma',
    ]);
    expect(mockedRegistry.query).toHaveBeenCalledTimes(1);
  });

  it('never serves a collection that belongs to a different first page', async () => {
    const query = directoryQuery('gameplay');
    const shellFirstPage: ConsumerDirectoryPageV1 = { ...firstPage, nextCursor: 'page-2' };
    const registryFirstPage = directoryPage(
      ['dlc:daoyuan.alpha', 'dlc:daoyuan.fresh'],
      'page-2-fresh',
    );
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => (
      Promise.resolve({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          input.query.data.cursor === 'page-2' ? secondPage
            : input.query.data.cursor === 'page-2-fresh' ? directoryPage(['dlc:daoyuan.delta'], null)
              : shellFirstPage,
        ),
      })
    ));
    const view = renderHook(
      ({ page }: { page: ConsumerDirectoryPageV1 }) => useDirectoryCollection(page, query),
      { initialProps: { page: shellFirstPage } },
    );
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.beta', 'dlc:daoyuan.gamma',
    ]);

    // 壳陈旧时快照的第一页是内容权威:同一范围换了起始页就必须重走,而不是沿用旧集合。
    view.rerender({ page: registryFirstPage });
    await waitFor(() => expect(view.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.fresh', 'dlc:daoyuan.delta',
    ]));
    expect(mockedRegistry.query).toHaveBeenCalledTimes(2);

    // 新起始页自己重复出现(重挂载)时才命中:游标相同。
    view.unmount();
    const remounted = renderHook(() => useDirectoryCollection(registryFirstPage, query));
    expect(remounted.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.fresh', 'dlc:daoyuan.delta',
    ]);
    expect(mockedRegistry.query).toHaveBeenCalledTimes(2);
  });

  it('re-walks after the snapshot session leaves ready', async () => {
    const query = directoryQuery('story');
    const view = renderHook(() => useDirectoryCollection(firstPage, query));
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    view.unmount();

    // 快照过期重试:快照将被替换,完成的续读不再代表当前快照。
    useStatus('loading');
    const expired = renderHook(() => useDirectoryCollection(firstPage, query));
    expect(expired.result.current.loading).toBe(true);
    useStatus('ready');
    expired.rerender();
    await waitFor(() => expect(expired.result.current.loading).toBe(false));
    expect(expired.result.current.items).toHaveLength(3);
    expect(mockedRegistry.query).toHaveBeenCalledTimes(2);
  });

  it.each(['failed', 'expired'] as const)(
    'keeps the first page readable when the Registry is %s',
    (status) => {
      useStatus(status);
      const view = renderHook(() => useDirectoryCollection(firstPage, directoryQuery('story')));

      expect(view.result.current.items).toEqual(firstPage.items);
      expect(view.result.current.loading).toBe(false);
      expect(view.result.current.failed).toBe(false);
      expect(view.result.current.unavailable).toBe(true);
      expect(mockedRegistry.query).not.toHaveBeenCalled();
    },
  );

  it('does not remember a failed walk and retries it for real', async () => {
    const query = directoryQuery('character');
    mockedRegistry.query.mockRejectedValue(new Error('continuation unavailable'));
    const view = renderHook(() => useDirectoryCollection(firstPage, query));
    await waitFor(() => expect(view.result.current.failed).toBe(true));
    expect(view.result.current.items.map((item) => item.packageId)).toEqual([
      'dlc:daoyuan.alpha', 'dlc:daoyuan.beta',
    ]);
    view.unmount();

    // 失败不被记忆:重挂载必须真的重走(游标链被读第二次),而不是复用失败结果。
    const remounted = renderHook(() => useDirectoryCollection(firstPage, query));
    await waitFor(() => expect(remounted.result.current.failed).toBe(true));
    expect(mockedRegistry.query).toHaveBeenCalledTimes(2);

    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => (
      Promise.resolve({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          input.query.data.cursor === 'page-2' ? secondPage : firstPage,
        ),
      })
    ));
    act(() => remounted.result.current.retry());
    await waitFor(() => expect(remounted.result.current.loading).toBe(false));
    expect(remounted.result.current.failed).toBe(false);
    expect(remounted.result.current.items).toHaveLength(3);
  });
});
