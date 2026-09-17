'use client';

import type { ReactNode } from 'react';

const pagerButtonClass = Object.freeze({
  ghost: 'c-button c-button--ghost c-button--sm',
  outline: 'c-button c-button--outline',
} satisfies Readonly<Record<'ghost' | 'outline', string>>);

const pagerLabels = Object.freeze({
  page: Object.freeze({ next: '下一页', previous: '上一页' }),
  segment: Object.freeze({ next: '下一段', previous: '上一段' }),
} satisfies Readonly<Record<'page' | 'segment', Readonly<{ next: string; previous: string }>>>);

/**
 * 管理区、审核工作台与消费端清单共享的列表分页控件:上一页/下一页成对出现,
 * 读取中只禁用不消失;两个方向都不可用且没有说明文字(单页列表)时不渲染,
 * 不占用文档流。
 */
export function WorkshopListPager({
  ariaLabel,
  caption,
  labels = 'page',
  nextAvailable,
  onNext,
  onPrevious,
  pending = false,
  previousAvailable,
  variant = 'outline',
}: Readonly<{
  /** 左侧计数说明,例如"已显示至 N / T";有说明时单页列表也渲染。 */
  caption?: ReactNode;
  labels?: keyof typeof pagerLabels;
  /** 分页条的可访问名;沿用各调用方既有的区域命名。 */
  ariaLabel?: string;
  nextAvailable: boolean;
  onNext(): void;
  onPrevious(): void;
  pending?: boolean;
  previousAvailable: boolean;
  /** outline 为管理区/审核默认按钮;ghost 为清单模态内的次级按钮。 */
  variant?: keyof typeof pagerButtonClass;
}>) {
  if (!previousAvailable && !nextAvailable && !caption) return null;
  return (
    <div
      aria-label={ariaLabel}
      className={`c-list-pagination c-list-pagination--${variant}`}
    >
      {caption ? <span className="c-list-pagination__caption">{caption}</span> : null}
      <div className="c-list-pagination__actions">
        <button
          className={pagerButtonClass[variant]}
          disabled={!previousAvailable || pending}
          onClick={onPrevious}
          type="button"
        >
          {pagerLabels[labels].previous}
        </button>
        <button
          className={pagerButtonClass[variant]}
          disabled={!nextAvailable || pending}
          onClick={onNext}
          type="button"
        >
          {pagerLabels[labels].next}
        </button>
      </div>
    </div>
  );
}
