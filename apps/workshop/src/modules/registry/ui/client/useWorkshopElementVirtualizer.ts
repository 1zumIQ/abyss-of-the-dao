'use client';

import {
  useVirtualizer,
  type PartialKeys,
  type ReactVirtualizer,
  type ReactVirtualizerOptions,
} from '@tanstack/react-virtual';

type ElementVirtualizerOptions<TScrollElement extends HTMLElement, TItemElement extends Element> = PartialKeys<
  ReactVirtualizerOptions<TScrollElement, TItemElement>,
  'observeElementRect' | 'observeElementOffset' | 'scrollToFn'
>;

/**
 * Isolate TanStack element scrolling behind this hook, as with window virtualization. Components consume only
 * readers. The incompatible-library exemption concerns React Compiler interoperability; this repository does not
 * enable the Compiler.
 */
export function useWorkshopElementVirtualizer<
  TScrollElement extends HTMLElement,
  TItemElement extends Element,
>(
  options: ElementVirtualizerOptions<TScrollElement, TItemElement>,
): ReactVirtualizer<TScrollElement, TItemElement> {
  // eslint-disable-next-line react-hooks/incompatible-library
  return useVirtualizer(options);
}
