'use client';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import type { ReactNode } from 'react';

import {
  AdministrationTabs,
  useManagementNavigationMenu,
  workshopReviewPath,
} from '@/modules/administration/ui';

import { ReviewNavigationLink } from './review-navigation-link';

type ReviewPageProps = Readonly<{
  title: string;
  lead: string;
  children?: ReactNode;
  busy?: boolean;
}>;

export function ReviewPage({ title, lead, children, busy = false }: ReviewPageProps) {
  const mobileMenu = useManagementNavigationMenu('review');

  return (
    <div
      aria-busy={busy || undefined}
      className="l-container c-review-page"
    >
      <MobileShellChrome title={title} menu={mobileMenu} />
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">{title}</h1>
          <p className="c-page-head__description">{lead}</p>
        </div>
        <nav className="c-review-context-nav" aria-label="审核工作台导航">
          <ReviewNavigationLink
            className="c-button c-button--outline c-button--sm"
            href={workshopReviewPath}
          >
            审核队列
          </ReviewNavigationLink>
          <AdministrationTabs />
        </nav>
      </header>
      {children}
    </div>
  );
}
