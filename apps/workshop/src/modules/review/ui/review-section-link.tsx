'use client';

import type { ComponentPropsWithoutRef, MouseEvent } from 'react';

import type { ReviewSubmissionSectionQueryV2 } from '@/modules/review/domain';
import { reviewSubmissionPagePath } from '@/modules/review/ui/routes';

import { ReviewNavigationLink } from './review-navigation-link';

export type ReviewSectionSelect = (
  query: ReviewSubmissionSectionQueryV2 | null,
) => void;

/**
 * 同页区段链接。保留真实 href——新标签/Cmd 打开仍由服务端解析深链;
 * 无修饰键的左键点击被拦截,改走客户端区段选择(useReviewSectionSelection):
 * 不触发 RSC 导航、不滚动页面,只发起一次区段数据请求。
 */
export function ReviewSectionLink({
  onSelectSection,
  query,
  submissionId,
  ...props
}: Readonly<{
  query: ReviewSubmissionSectionQueryV2 | null;
  submissionId: string;
  onSelectSection: ReviewSectionSelect;
}> & Omit<
  ComponentPropsWithoutRef<typeof ReviewNavigationLink>,
  'href' | 'onClick'
>) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.altKey
      || event.ctrlKey
      || event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    onSelectSection(query);
  }

  return (
    <ReviewNavigationLink
      {...props}
      href={reviewSubmissionPagePath(submissionId, query)}
      onClick={handleClick}
      scroll={false}
    />
  );
}
