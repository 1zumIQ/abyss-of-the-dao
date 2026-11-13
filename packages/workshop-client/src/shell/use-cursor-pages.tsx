'use client';
import type { Route } from 'next';
import { useState, type ReactNode } from 'react';

import { ListPager } from './ListPager';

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

const CURSOR_PAGES_HISTORY_STATE_KEY = '__daoyuanWorkshopCursorPagesV1';

function lanesKey(lanes: CursorPagesLanes): string {
  return JSON.stringify(Object.keys(lanes).sort());
}

function sameCursor(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/**
 * Stacks this history entry recorded for the same lanes, when they still agree with the server's initial
 * cursors: at each tip when the URL carries the cursor, at each base when pagination stays off the URL.
 * Returning to the entry (Back, Forward) then restores the page and Previous instead of a fresh stack.
 */
function savedStacks<Lanes extends CursorPagesLanes>(
  initial: Lanes,
  initialAt: 'tip' | 'base',
): CursorPageStacks<Lanes> | null {
  if (typeof window === 'undefined') return null;
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object') return null;
  const saved = (state as Record<string, unknown>)[CURSOR_PAGES_HISTORY_STATE_KEY];
  if (!saved || typeof saved !== 'object') return null;
  const stacks = (saved as Record<string, unknown>)[lanesKey(initial)];
  if (!stacks || typeof stacks !== 'object') return null;
  for (const lane of Object.keys(initial)) {
    const stack = (stacks as Record<string, unknown>)[lane];
    if (!Array.isArray(stack) || stack.length === 0) return null;
    if (!sameCursor(initialAt === 'tip' ? stack.at(-1) : stack[0], initial[lane])) return null;
  }
  return stacks as CursorPageStacks<Lanes>;
}

function historyStateWithStacks(stacks: CursorPageStacks<CursorPagesLanes>, lanes: string): unknown {
  const state: unknown = window.history.state;
  const base = state && typeof state === 'object' && !Array.isArray(state) ? state as Record<string, unknown> : {};
  const saved = base[CURSOR_PAGES_HISTORY_STATE_KEY];
  return {
    ...base,
    [CURSOR_PAGES_HISTORY_STATE_KEY]: {
      ...(saved && typeof saved === 'object' ? saved : {}),
      [lanes]: stacks,
    },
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
    () => savedStacks(initial, hrefFor ? 'tip' : 'base') ?? initialStacks(initial),
  );
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setStacks(initialStacks(initial));
  }

  function sync(nextStacks: CursorPageStacks<Lanes>): void {
    window.history.replaceState(
      historyStateWithStacks(nextStacks, lanesKey(initial)),
      '',
      hrefFor ? hrefFor(stackTips(nextStacks)) : window.location.href,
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
      <ListPager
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
