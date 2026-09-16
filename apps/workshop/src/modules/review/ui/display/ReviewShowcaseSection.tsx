'use client';

import type { ReactNode } from 'react';

import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

/**
 * 提交内容 showcase 的分区骨架:与 package release 页的
 * c-pub-showcase__section 同构(标题 + 计数 + 平铺正文)。
 */
export function ReviewShowcaseSection({
  anchorId,
  children,
  count,
  title,
}: Readonly<{
  /** 分区锚点 id,同时作为 aria-labelledby 前缀。 */
  anchorId: string;
  children: ReactNode;
  /** 汇总数;为 null 时不显示计数(如 README 单件)。 */
  count?: number | null;
  title: string;
}>) {
  return (
    <section
      aria-labelledby={`${anchorId}-title`}
      className="c-pub-showcase__section"
      id={anchorId}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${anchorId}-title`}>{title}</h2>
        {count === undefined || count === null ? null : (
          <span className="c-pub-showcase__count">共 {count} 项</span>
        )}
      </div>
      {children}
    </section>
  );
}

export function ReviewShowcaseSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="c-pub-showcase__loading"
      role="status"
    >
      <span className="c-skeleton c-pub-showcase__loading-line" />
      <span className="c-skeleton c-pub-showcase__loading-line" />
      <span className="c-skeleton c-pub-showcase__loading-line c-pub-showcase__loading-line--short" />
    </div>
  );
}

export function ReviewShowcaseErrorNote({
  onRetry,
}: Readonly<{ onRetry: () => void }>) {
  return (
    <p className="c-pub-note" role="alert">
      这部分内容暂时无法读取。{' '}
      <RefreshActionButton
        label="重新读取"
        onClick={onRetry}
        size="icon-sm"
        variant="ghost"
      />
    </p>
  );
}

export function ReviewShowcaseEmptyNote({ note }: Readonly<{ note: string }>) {
  return <p className="c-review-empty">{note}</p>;
}
