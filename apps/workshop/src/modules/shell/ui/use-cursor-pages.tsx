'use client';

import type { Route } from 'next';
import { useState, type ReactNode } from 'react';

import { WorkshopListPager } from './WorkshopListPager';

export type CursorPagesLanes = Readonly<Record<string, unknown>>;

type CursorPageStacks<Lanes extends CursorPagesLanes> = Record<
  keyof Lanes,
  readonly unknown[]
>;

function initialStacks<Lanes extends CursorPagesLanes>(
  initial: Lanes,
): CursorPageStacks<Lanes> {
  return Object.fromEntries(
    Object.keys(initial).map((lane) => [lane, [initial[lane]]]),
  ) as unknown as CursorPageStacks<Lanes>;
}

function stackTips<Lanes extends CursorPagesLanes>(
  stacks: CursorPageStacks<Lanes>,
): Lanes {
  return Object.fromEntries(
    (Object.keys(stacks) as (keyof Lanes & string)[]).map((lane) => [
      lane,
      stacks[lane].at(-1) ?? null,
    ]),
  ) as Lanes;
}

/**
 * 管理区与审核工作台共享的游标分页栈:每个列表(泳道)保留访问过的游标序列,
 * 「下一页」压入服务端 nextCursor,「上一页」弹栈回到前一页,当前栈顶即生效
 * 游标。传入 hrefFor 时每次翻页用既有路由 builder 经 replaceState 写回地址栏
 * (保留 history.state、不堆历史栈,沿用 useReviewSectionSelection 的既有模式;
 * URL 参数名与格式不变,深链不失效);省略 hrefFor 则纯内存翻页。initial 变化
 * (筛选 GET 导航、深链进入)时整组重置,与服务端真值重新对齐;浏览器后退回到
 * 翻页前的地址,上一页按钮是主回退入口。
 */
export function useCursorPages<Lanes extends CursorPagesLanes>(
  options: Readonly<{
    /** 各泳道的初始(服务端解析)游标;变化时整组重置。 */
    initial: Lanes;
    /** 用既有路由 builder 生成规范地址;省略则不写地址栏。 */
    hrefFor?: (cursors: Lanes) => Route;
  }>,
): Readonly<{
  cursors: Lanes;
  canPrevious: (lane: keyof Lanes & string) => boolean;
  previous: (lane: keyof Lanes & string) => void;
  advance: (lane: keyof Lanes & string, nextCursor: unknown) => void;
  /** 泳道分页控件:由泳道最新读取结果给出 nextCursor 与读取中状态。 */
  pager: <Lane extends keyof Lanes & string>(lane: Lane, state: Readonly<{
    nextCursor: Lanes[Lane] | null | undefined;
    pending: boolean;
  }>) => ReactNode;
}> {
  const { hrefFor, initial } = options;
  const syncKey = hrefFor ? hrefFor(initial) : JSON.stringify(initial);
  const [stacks, setStacks] = useState<CursorPageStacks<Lanes>>(
    () => initialStacks(initial),
  );
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setStacks(initialStacks(initial));
  }

  function sync(nextStacks: CursorPageStacks<Lanes>): void {
    if (!hrefFor) return;
    window.history.replaceState(
      window.history.state,
      '',
      hrefFor(stackTips(nextStacks)),
    );
  }

  function canPrevious(lane: keyof Lanes & string): boolean {
    return (stacks[lane]?.length ?? 1) > 1;
  }

  function previous(lane: keyof Lanes & string): void {
    const stack = stacks[lane] ?? [];
    if (stack.length <= 1) return;
    const next = { ...stacks, [lane]: stack.slice(0, -1) };
    setStacks(next);
    sync(next);
  }

  function advance(lane: keyof Lanes & string, nextCursor: unknown): void {
    const next = { ...stacks, [lane]: [...(stacks[lane] ?? []), nextCursor] };
    setStacks(next);
    sync(next);
  }

  function pager<Lane extends keyof Lanes & string>(
    lane: Lane,
    laneState: Readonly<{
      nextCursor: Lanes[Lane] | null | undefined;
      pending: boolean;
    }>,
  ): ReactNode {
    return (
      <WorkshopListPager
        nextAvailable={laneState.nextCursor !== null && laneState.nextCursor !== undefined}
        onNext={() => {
          if (laneState.nextCursor !== null && laneState.nextCursor !== undefined) {
            advance(lane, laneState.nextCursor);
          }
        }}
        onPrevious={() => previous(lane)}
        pending={laneState.pending}
        previousAvailable={canPrevious(lane)}
      />
    );
  }

  return { advance, canPrevious, cursors: stackTips(stacks), pager, previous };
}
