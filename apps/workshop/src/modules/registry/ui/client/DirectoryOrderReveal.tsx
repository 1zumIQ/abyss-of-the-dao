'use client';

import { useEffect, useState, type ReactNode } from 'react';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';
import {
  DIRECTORY_ORDER_REVEAL_TIMINGS,
  REVEAL_WINDOW_MS,
} from './directory-order-reveal-timing';

type DirectoryOrderPhase = 'pending' | 'revealing' | 'settled';

/**
 * 随机序初始加载的遮罩层:展示顺序未就绪时网格隐藏(卡片留在 SSR HTML 供
 * 爬虫与 noscript 读者,缩略图照常预加载),骨架替代绘制;顺序就绪后网格转为
 * 可见、骨架淡出,随后卸载回到常规渲染。水合帧始终输出与 SSR 一致的骨架,
 * 因此时间序永远不会出现在任何 painted 帧上。
 *
 * 遮罩由脚本解除:noscript 只覆盖"脚本被禁用",脚本加载或执行失败时骨架会一直
 * 保留。任何 JS 兜底都无法在脚本未执行时生效,这是遮罩换取的已知代价,取舍与
 * 被否方案记录在 spec 的 Out of Scope。
 */
export function DirectoryOrderReveal({
  orderPending,
  children,
}: Readonly<{
  orderPending: boolean;
  children: ReactNode;
}>) {
  // 纯客户端挂载(路由返回)时 seed 已存在,从未展示过骨架,直接 settled。
  const [phase, setPhase] = useState<DirectoryOrderPhase>(
    () => (orderPending ? 'pending' : 'settled'),
  );
  // orderPending 解除发生在水合后的 store flip 渲染里;在渲染期同步跟进,
  // 让网格显示与 --completing 类出现在同一帧,骨架没有先消失再淡出的跳变。
  const [previousPending, setPreviousPending] = useState(orderPending);
  if (previousPending !== orderPending) {
    setPreviousPending(orderPending);
    setPhase((current) => (current === 'pending' ? 'revealing' : current));
  }

  useEffect(() => {
    if (phase !== 'revealing') return undefined;
    const timer = window.setTimeout(() => setPhase('settled'), REVEAL_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <div
      className={`c-directory-order${phase === 'revealing' ? ' c-directory-order--completing' : ''}`}
      style={DIRECTORY_ORDER_REVEAL_TIMINGS}
    >
      <noscript>
        <style>{'.c-directory-order__grid[hidden]{display:block!important}.c-directory-order__skeleton{display:none!important}'}</style>
      </noscript>
      <div className="c-directory-order__grid" hidden={phase === 'pending'}>{children}</div>
      {phase !== 'settled' && <DirectoryOrderSkeleton exiting={phase === 'revealing'} />}
    </div>
  );
}
