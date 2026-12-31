'use client';

import { useEffect, useState } from 'react';
import {
  observeWindowOffset,
  useWindowVirtualizer,
  type PartialKeys,
  type ReactVirtualizer,
  type ReactVirtualizerOptions,
  type VirtualItem,
  type Virtualizer,
} from '@tanstack/react-virtual';

export type AppRouterWindowVirtualizerOptions<TItemElement extends Element> = Omit<
  PartialKeys<
    ReactVirtualizerOptions<Window, TItemElement>,
    | 'getScrollElement'
    | 'observeElementRect'
    | 'observeElementOffset'
    | 'scrollToFn'
  >,
  'initialOffset' | 'observeElementOffset' | 'scrollToFn'
>;

export type AppRouterWindowVirtualizer<TItemElement extends Element> = Readonly<{
  isActive: boolean;
  virtualItems: readonly VirtualItem[];
  totalSize: number;
  /** The reader is scrolling; false once the position has rested. */
  isScrolling: boolean;
  virtualizer: ReactVirtualizer<Window, TItemElement>;
}>;

function observeCurrentWindowOffset<TItemElement extends Element>(
  instance: Virtualizer<Window, TItemElement>,
  onOffsetChange: (offset: number, isScrolling: boolean) => void,
): void | (() => void) {
  const unsubscribe = observeWindowOffset(instance, onOffsetChange);
  const scrollElement = instance.scrollElement;

  if (scrollElement) {
    onOffsetChange(
      instance.options.horizontal ? scrollElement.scrollX : scrollElement.scrollY,
      false,
    );
  }

  return unsubscribe;
}

function scrollWindowWithoutInheritedBehavior<TItemElement extends Element>(
  offset: number,
  {
    adjustments = 0,
    behavior,
  }: {
    adjustments?: number;
    behavior?: ScrollBehavior;
  },
  instance: Virtualizer<Window, TItemElement>,
): void {
  instance.scrollElement?.scrollTo({
    [instance.options.horizontal ? 'left' : 'top']: offset + adjustments,
    behavior: behavior === 'smooth' ? 'smooth' : 'instant',
  });
}

/**
 * Keeps window virtualization subordinate to the App Router's scroll lifecycle.
 *
 * TanStack reads window.scrollY while constructing its virtualizer. During a
 * client navigation that value can still belong to the previous route. The
 * observer attaches after App Router layout effects have positioned the
 * destination page, then reads the live browser offset before TanStack
 * synchronizes the window. Internal measurement corrections also bypass the
 * document's global smooth-scroll behavior.
 */
export function useAppRouterWindowVirtualizer<TItemElement extends Element>(
  options: AppRouterWindowVirtualizerOptions<TItemElement>,
): AppRouterWindowVirtualizer<TItemElement> {
  const [navigationScrollSettled, setNavigationScrollSettled] = useState(false);
  const requestedEnabled = options.enabled ?? true;

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setNavigationScrollSettled(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const isEnabled = requestedEnabled && navigationScrollSettled;
  const virtualizer = useWindowVirtualizer<TItemElement>({
    ...options,
    enabled: isEnabled,
    observeElementOffset: observeCurrentWindowOffset,
    scrollToFn: scrollWindowWithoutInheritedBehavior,
  });
  // Keep consumers on their static first-screen fallback until TanStack has
  // measured the viewport and can publish at least one visible row. The
  // virtualizer stays enabled so its observers can finish initialization.
  const virtualItems = virtualizer.getVirtualItems();
  const isActive = isEnabled && virtualItems.length > 0;

  // Render from these snapshots; the mutable instance is for measurement and commands.
  return {
    isActive,
    virtualItems,
    totalSize: virtualizer.getTotalSize(),
    isScrolling: virtualizer.isScrolling,
    virtualizer,
  };
}
