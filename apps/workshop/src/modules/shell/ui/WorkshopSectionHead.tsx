'use client';

import { cn } from '@daoyuan/ui/cn';
import type { ReactNode } from 'react';

export interface WorkshopSectionHeadProps {
  /** 右上角操作区:计数 Badge、开关、按钮组等。 */
  actions?: ReactNode;
  /** 操作区的无障碍名称(操作区不含文本上下文时提供)。 */
  actionsLabel?: string;
  className?: string;
  /** 紧凑变体:较小标题与描述,用于 dock、文件选择等 chrome 场景。 */
  compact?: boolean;
  /** 标题下的辅助说明。 */
  description?: ReactNode;
  descriptionAriaLive?: 'assertive' | 'polite';
  descriptionClassName?: string;
  descriptionId?: string;
  headingId?: string;
  /** 第二行(跨整宽)副信息槽:统计 pill 行、状态消息等。 */
  meta?: ReactNode;
  title: ReactNode;
  /** 紧贴标题的行内辅助元素:kind/版本等 Badge。 */
  titleExtras?: ReactNode;
}

export function WorkshopSectionHead({
  actions,
  actionsLabel,
  className,
  compact = false,
  description,
  descriptionAriaLive,
  descriptionClassName,
  descriptionId,
  headingId,
  meta,
  title,
  titleExtras,
}: WorkshopSectionHeadProps) {
  return (
    <div
      className={cn('c-section-head', className)}
      data-compact={compact || undefined}
    >
      <div className="c-section-head__title">
        <div className="c-section-head__heading">
          <h2 id={headingId}>{title}</h2>
          {titleExtras}
        </div>
        {description !== undefined ? (
          <p
            aria-live={descriptionAriaLive}
            className={cn('c-section-head__description', descriptionClassName)}
            id={descriptionId}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div aria-label={actionsLabel} className="c-section-head__actions">
          {actions}
        </div>
      ) : null}
      {meta ? (
        <div className="c-section-head__meta">{meta}</div>
      ) : null}
    </div>
  );
}
