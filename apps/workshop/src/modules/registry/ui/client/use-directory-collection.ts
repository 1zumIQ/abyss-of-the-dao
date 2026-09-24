'use client';

import { useEffect, useState } from 'react';
import { packageListQueryCodec, publisherPackageListQueryCodec } from '@/modules/registry/domain/contracts';
import type { WorkshopConsumerRegistryClient, WorkshopConsumerRegistryQueryV1 } from '@/modules/registry/client';
import { consumerDirectoryPageCodec, consumerPublisherPageCodec, type ConsumerDirectoryPageV1 } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

/**
 * 已完成续读按「快照来源 + 起始页游标 + 查询范围」记忆,每个 registry 会话一份
 * (与 pinned 会话同构的 WeakMap:会话被替换即随之释放)。续读是(快照, 起始页,
 * 查询)的纯函数,而快照在文档内一次性加载、仅在过期重试时被替换,所以会话内的
 * 路由重挂载不必重走本地游标链。只记忆成功结果(重试必须真的重走);快照会话离开
 * ready 即整体失效。
 *
 * 游标参与键:ISR 壳的第一页与快照自己的第一页在壳陈旧时内容不同(游标随之不同),
 * 两者的续读结果不得互相套用——registry 是内容的权威,壳只是起点;重挂载复现的
 * 是同一页(同快照、同查询),游标相同,照旧命中。
 *
 * 条目上限是保留量的界,不是范围覆盖的界:一条完整集合持有整份条目数组,16 条与
 * pinned 会话 32 条路由页的保留量同量级;被淘汰的范围只是重走一次本地游标链。
 */
const MAX_COMPLETED_COLLECTIONS = 16;

const completedCollections = new WeakMap<
  WorkshopConsumerRegistryClient,
  Map<string, ConsumerDirectoryPageV1['items']>
>();

function completedCollectionsFor(
  client: WorkshopConsumerRegistryClient,
): Map<string, ConsumerDirectoryPageV1['items']> {
  const existing = completedCollections.get(client);
  if (existing) return existing;
  const created = new Map<string, ConsumerDirectoryPageV1['items']>();
  completedCollections.set(client, created);
  return created;
}

function rememberCompletedCollection(
  client: WorkshopConsumerRegistryClient,
  key: string,
  items: ConsumerDirectoryPageV1['items'],
): void {
  const entries = completedCollectionsFor(client);
  if (!entries.has(key) && entries.size >= MAX_COMPLETED_COLLECTIONS) {
    const oldest = entries.keys().next();
    if (!oldest.done) entries.delete(oldest.value);
  }
  entries.set(key, items);
}

/** The signed registry already lives in the browser. Walk its existing cursor API
 * to build one collection for virtual scrolling and whole-directory sorting. */
export function useDirectoryCollection(firstPage: ConsumerDirectoryPageV1 | null, query: Extract<WorkshopConsumerRegistryQueryV1, { kind: 'directory' | 'publisher' }>) {
  const { consumerRegistry, status, registrySnapshotSource } = useWorkshopConsumerRegistry();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    firstPage: ConsumerDirectoryPageV1;
    scope: string;
    items: ConsumerDirectoryPageV1['items'];
    failed: boolean;
  } | null>(null);
  const scope = JSON.stringify(query);
  const cacheKey = `${String(registrySnapshotSource)}:${firstPage?.nextCursor ?? ''}:${scope}`;

  useEffect(() => {
    // 快照会话离开 ready(过期、重试)意味着文档内的快照将被替换:已完成的续读整体失效。
    if (status !== 'ready') {
      completedCollections.get(consumerRegistry)?.clear();
      return;
    }
    if (!firstPage?.nextCursor || completedCollections.get(consumerRegistry)?.has(cacheKey)) return;
    let cancelled = false;
    const read = async () => {
      let cursor: string | null = firstPage.nextCursor;
      const seen = new Set<string>();
      const items = new Map(firstPage.items.map((item) => [item.packageId, item]));
      while (cursor) {
        if (seen.has(cursor)) throw new Error('Directory cursor did not advance');
        seen.add(cursor);
        const page = await consumerRegistry.query(query.kind === 'directory'
          ? { ...query, query: packageListQueryCodec.encode({ ...query.query.data, cursor }) }
          : { ...query, query: publisherPackageListQueryCodec.encode({ ...query.query.data, cursor }) });
        if (cancelled) return;
        if (page.kind !== query.kind) throw new Error('Directory continuation unavailable');
        const next = page.kind === 'directory' ? consumerDirectoryPageCodec.decode(page.projection).data
          : page.kind === 'publisher' ? consumerPublisherPageCodec.decode(page.projection).data.packages : null;
        if (next === null) throw new Error('Directory continuation unavailable');
        for (const item of next.items) items.set(item.packageId, item);
        cursor = next.nextCursor;
      }
      if (!cancelled) {
        const collected = [...items.values()];
        rememberCompletedCollection(consumerRegistry, cacheKey, collected);
        setResult({ firstPage, scope, items: collected, failed: false });
      }
    };
    void read().catch(() => {
      if (!cancelled) setResult({ firstPage, scope, items: firstPage.items, failed: true });
    });
    return () => { cancelled = true; };
  }, [attempt, cacheKey, consumerRegistry, firstPage, query, scope, status]);

  const current = result?.firstPage === firstPage && result.scope === scope ? result : null;
  // 缓存只在快照就绪时读取:快照替换的过渡帧不得把旧集合当成完整集合展示。
  const cached = status === 'ready'
    ? completedCollections.get(consumerRegistry)?.get(cacheKey) ?? null
    : null;
  const complete = !firstPage?.nextCursor || cached !== null || current?.failed === false;
  // A failed or expired Registry cannot finish the cursor walk. Keep the first
  // page readable while the Registry status handles recovery or refresh.
  const unavailable = !complete && (status === 'failed' || status === 'expired');
  return {
    items: current?.items ?? cached ?? firstPage?.items ?? [],
    loading: !complete && !current && !unavailable,
    failed: !unavailable && (current?.failed ?? false),
    unavailable,
    retry: () => { setResult(null); setAttempt((value) => value + 1); },
  };
}
