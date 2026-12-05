'use client';
import './review.css';
import '@daoyuan/release-presentation/ui/release-content.css';

import type { ComponentProps, ReactNode } from 'react';

import { ManagementPage } from '@daoyuan/workshop-administration/ui/administration-navigation';

/** The lists above a review page, outermost first, as the shared frame draws them over the title. */
export type ReviewPageCrumbs = ComponentProps<typeof ManagementPage>['crumbs'];

type ReviewPageProps = Readonly<{
  title: string;
  lead: string;
  children?: ReactNode;
  busy?: boolean;
  /** The page's own actions, at the end of the page head. */
  actions?: ReactNode;
  crumbs?: ReviewPageCrumbs;
}>;

/** A review page in the shared management frame, with the review desk current in the rail. */
export function ReviewPage({ title, lead, children, busy = false, actions, crumbs }: ReviewPageProps) {
  return (
    <ManagementPage
      actions={actions}
      busy={busy}
      crumbs={crumbs}
      lead={lead}
      section="review"
      title={title}
    >
      {children}
    </ManagementPage>
  );
}
