'use client';

import Link from 'next/link';
import { WorkshopHeaderLeading } from '@/modules/shell/ui/WorkshopHeaderActions';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { MouseEvent, ReactNode } from 'react';

import {
  sessionHistoryMarker,
} from '@/platform/browser/session-history';

export interface ConsumerBackLinkProps {
  /** 会话内没有前序条目时的兜底目标(例如直接打开详情页)。 */
  fallbackHref: Route;
  children: ReactNode;
}

/**
 * 公开区返回链接。会话内已有浏览历史时执行 router.back():
 * 恢复目录的滚动位置与筛选状态,且不重新请求;直接落地访问时
 * 退化为常规 client-side Link 导航(pinned 会话缓存即时提供内容)。
 * 历史 marker 由 Workshop 布局层安装的 history tracker 提供;
 * tracker 缺失或不可读时同样退化为 Link 导航。
 */
export function ConsumerBackLink({
  fallbackHref,
  children,
}: ConsumerBackLinkProps) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) return;
    const marker = sessionHistoryMarker(window.history.state);
    if (marker === null || marker.position <= 0) return;
    event.preventDefault();
    router.back();
  };
  return (
    <WorkshopHeaderLeading><Link className="c-pub-back" href={fallbackHref} onClick={onClick}>
      <span aria-hidden="true" className="c-pub-back__icon">←</span>
      {children}
    </Link></WorkshopHeaderLeading>
  );
}
