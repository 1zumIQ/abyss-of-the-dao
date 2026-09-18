'use client';

import { useEffect, useState, type ReactNode } from 'react';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';
import {
  DIRECTORY_ORDER_REVEAL_TIMINGS,
  REVEAL_WINDOW_MS,
} from './directory-order-reveal-timing';

type DirectoryOrderPhase = 'pending' | 'revealing' | 'settled';

/**
 * 展示顺序遮罩:顺序未最终确定时网格隐藏(卡片留在 HTML 里供爬虫与 noscript
 * 读者,缩略图照常预加载),骨架替代绘制;顺序就绪后网格转为可见、骨架淡出,
 * 随后卸载回到常规渲染。水合帧始终输出与 SSR 一致的骨架,因此中间顺序永远不会
 * 出现在任何 painted 帧上。
 *
 * 等待信号可以再次变真(下载量读取、完整目录续读),那时骨架重现、网格重新隐藏,
 * 解除后再走一次同样的揭示;挂载时无需等待(纯客户端路由返回)则直接 settled,
 * 不凭空播动画。等待原因由 `label` 表达,骨架退出期间该文案处于 aria-hidden。
 *
 * 遮罩由脚本解除:noscript 只覆盖"脚本被禁用",脚本加载或执行失败时骨架会一直
 * 保留。任何 JS 兜底都无法在脚本未执行时生效,这是遮罩换取的已知代价,取舍与
 * 被否方案记录在 spec 的 Out of Scope。
 */
export function DirectoryOrderReveal({
  orderPending,
  itemCount,
  label,
  children,
}: Readonly<{
  orderPending: boolean;
  /** 目录里可展示的条目数:骨架据此封顶,不会为小结果集铺出更长的占位。 */
  itemCount: number;
  /** 等待原因的 sr-only 文案;缺省为「正在整理目录内容」。 */
  label?: string;
  children: ReactNode;
}>) {
  // 纯客户端挂载(路由返回)时无需等待,从未展示过骨架,直接 settled。
  const [phase, setPhase] = useState<DirectoryOrderPhase>(
    () => (orderPending ? 'pending' : 'settled'),
  );
  // 等待信号在渲染期同步跟进:变真回到 pending,变假进入 revealing。放在渲染期
  // 是为了让网格显隐与 --completing 类落在同一帧,骨架不会先消失再淡出。
  const [previousPending, setPreviousPending] = useState(orderPending);
  if (previousPending !== orderPending) {
    setPreviousPending(orderPending);
    setPhase((current) => (
      orderPending ? 'pending' : current === 'pending' ? 'revealing' : current
    ));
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
      {phase !== 'settled' && (
        <DirectoryOrderSkeleton exiting={phase === 'revealing'} itemCount={itemCount} label={label} />
      )}
    </div>
  );
}
