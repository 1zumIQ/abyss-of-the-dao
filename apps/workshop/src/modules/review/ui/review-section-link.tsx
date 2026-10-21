'use client';
import type { ComponentPropsWithoutRef, MouseEvent } from 'react';

import type { ReviewSubmissionSectionQueryV2 } from '@/modules/review/domain';
import { reviewSubmissionPagePath } from '@/modules/review/ui/routes';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';

export type ReviewSectionSelect = (
  query: ReviewSubmissionSectionQueryV2 | null,
) => void;

/** Same-page section links retain real hrefs for new tabs and modified clicks. An unmodified primary click uses client section selection for one data request, without RSC navigation or scrolling. */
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
  ComponentPropsWithoutRef<typeof WorkshopNavigationLink>,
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
    <WorkshopNavigationLink
      {...props}
      href={reviewSubmissionPagePath(submissionId, query)}
      onClick={handleClick}
      scroll={false}
    />
  );
}
