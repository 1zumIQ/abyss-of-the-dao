'use client';

import './review.css';
import '@/modules/registry/ui/registry.css';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import type { ReactNode } from 'react';

import {
  AdministrationTabs,
  useManagementNavigationMenu,
} from '@/modules/administration/ui/administration-navigation';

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
        <AdministrationTabs section="review" />
      </header>
      {children}
    </div>
  );
}
