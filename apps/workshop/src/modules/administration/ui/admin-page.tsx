'use client';
import './administration.css';
import type { ReactNode } from 'react';

import { WorkshopLandingPageIntro } from '@/modules/shell/ui';

import {
  AdministrationTabs,
  useManagementNavigationMenu,
  type AdministrationSection,
} from './administration-navigation';

export function AdministrationPage({
  title,
  lead,
  section,
  children,
}: Readonly<{
  title: string;
  lead: string;
  section?: AdministrationSection;
  children: ReactNode;
}>) {
  const mobileMenu = useManagementNavigationMenu(section);

  return (
    <div className="c-admin-page l-container l-stack l-stack--lg">
      <WorkshopLandingPageIntro
        title={title}
        description={lead}
        mobileMenu={mobileMenu}
        actions={<AdministrationTabs section={section} />}
      />
      {children}
    </div>
  );
}
