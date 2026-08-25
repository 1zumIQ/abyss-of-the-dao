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
 * 元素滚动的 TanStack 虚拟器(如横向图片画廊)。与
 * useAppRouterWindowVirtualizer 一样,把第三方 API 形状隔离在
 * 独立 hook 内,组件只消费返回的读取函数。
 *
 * react-hooks/incompatible-library 提示的是 React Compiler 记忆化互操作
 * (本仓库未启用 Compiler),在此隔离层统一豁免。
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
