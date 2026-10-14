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

/** Shared cursor stack for administration and review lanes. Next pushes the server cursor; Previous pops it; the top cursor is active. Optional hrefFor uses the route builder and replaceState while preserving history.state and URL contracts. Without hrefFor, pagination stays in memory. Changed initial cursors reset lanes to server state. Browser Back returns to the pre-pagination URL; Previous is the main page-back control. */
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
  previous: (lane: keyof Lanes & string) => void;
  advance: (lane: keyof Lanes & string, nextCursor: unknown) => void;
  /** Lane pager uses the latest nextCursor and loading state. */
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
