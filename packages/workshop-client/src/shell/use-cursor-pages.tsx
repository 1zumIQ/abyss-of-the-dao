'use client';
import type { Route } from 'next';
import { useState, type ReactNode } from 'react';
import { useLocale } from '@daoyuan/i18n/react';

import { ListPager } from './ListPager';
import { useHistoryEntryState } from './use-history-entry-state';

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

function lanesKey(lanes: CursorPagesLanes): string {
  return JSON.stringify(Object.keys(lanes).sort());
}

function sameCursor(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/**
 * Accepts stacks recorded on this history entry only while they agree with the server's initial cursors:
 * at each tip when the URL carries the cursor, at each base when pagination stays off the URL.
 */
function stacksDecoder<Lanes extends CursorPagesLanes>(initial: Lanes, initialAt: 'tip' | 'base') {
  return (recorded: unknown): CursorPageStacks<Lanes> | null => {
    if (!recorded || typeof recorded !== 'object') return null;
    for (const lane of Object.keys(initial)) {
      const stack = (recorded as Record<string, unknown>)[lane];
      if (!Array.isArray(stack) || stack.length === 0) return null;
      if (!sameCursor(initialAt === 'tip' ? stack.at(-1) : stack[0], initial[lane])) return null;
    }
    return recorded as CursorPageStacks<Lanes>;
  };
}

/** Shared cursor stack for administration and review lanes. Next pushes the server cursor; Previous pops it; the top cursor is active. Optional hrefFor uses the route builder and replaceState while preserving history.state and URL contracts. Without hrefFor, pagination stays in memory. Changed initial cursors reset lanes to server state. Browser Back returns to the pre-pagination URL; Previous is the main page-back control. The stacks are also recorded in the entry's history state, so a page that remounts when the user returns to it keeps its Previous pages. */
export function useCursorPages<Lanes extends CursorPagesLanes>(
  options: Readonly<{
    /** Initial server-parsed cursor for each lane. Changes reset the corresponding stacks. */
    initial: Lanes;
    /** Generate canonical URLs with the existing route builder. Omit to keep pagination off the URL. */
    hrefFor?: (cursors: Lanes) => Route;
  }>,
): Readonly<{
  cursors: Lanes;
  canPrevious: (lane: keyof Lanes & string) => boolean;
  /**
   * The shown page's place in the lane, 0 for the first page; null when the lane opened on a
   * cursor (a shared link to a later page), so the pages before it are unknown.
   */
  pageIndex: (lane: keyof Lanes & string) => number | null;
  previous: (lane: keyof Lanes & string) => void;
  advance: (lane: keyof Lanes & string, nextCursor: unknown) => void;
  /** Lane pager uses the latest nextCursor and loading state; a caption names the lane's order and page size. */
  pager: <Lane extends keyof Lanes & string>(lane: Lane, state: Readonly<{
    nextCursor: Lanes[Lane] | null | undefined;
    pending: boolean;
    caption?: ReactNode;
  }>) => ReactNode;
}> {
  const { hrefFor, initial } = options;
  const { localizeHref } = useLocale();
  const syncKey = hrefFor ? hrefFor(initial) : JSON.stringify(initial);
  const [stacks, recordStacks, resetStacks] = useHistoryEntryState<CursorPageStacks<Lanes>>(
    `cursor-pages:${lanesKey(initial)}`,
    () => initialStacks(initial),
    stacksDecoder(initial, hrefFor ? 'tip' : 'base'),
  );
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    resetStacks(initialStacks(initial));
  }

  function setStacks(nextStacks: CursorPageStacks<Lanes>): void {
    recordStacks(nextStacks, { url: hrefFor && localizeHref(hrefFor(stackTips(nextStacks))) });
  }

  function canPrevious(lane: keyof Lanes & string): boolean {
    return (stacks[lane]?.length ?? 1) > 1;
  }

  function pageIndex(lane: keyof Lanes & string): number | null {
    const stack = stacks[lane] ?? [];
    return stack.length === 0 || (stack[0] ?? null) !== null ? null : stack.length - 1;
  }

  function previous(lane: keyof Lanes & string): void {
    const stack = stacks[lane] ?? [];
    if (stack.length <= 1) return;
    const next = { ...stacks, [lane]: stack.slice(0, -1) };
    setStacks(next);
  }

  function advance(lane: keyof Lanes & string, nextCursor: unknown): void {
    const next = { ...stacks, [lane]: [...(stacks[lane] ?? []), nextCursor] };
    setStacks(next);
  }

  function pager<Lane extends keyof Lanes & string>(
    lane: Lane,
    laneState: Readonly<{
      nextCursor: Lanes[Lane] | null | undefined;
      pending: boolean;
      caption?: ReactNode;
    }>,
  ): ReactNode {
    return (
      <ListPager
        caption={laneState.caption}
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

  return { advance, canPrevious, cursors: stackTips(stacks), pageIndex, pager, previous };
}
