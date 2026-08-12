'use client';

import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';

import { WorkshopNavigationLink } from '@/modules/shell/ui';

import { WorkshopLandingPageIntro } from '@/modules/shell/ui';

import {
  AdministrationTabs,
  useManagementNavigationMenu,
  workshopReviewPath,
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
        actions={
          <>
            <Button asChild variant="ghost">
              <WorkshopNavigationLink href={workshopReviewPath}>
                审核工作台
              </WorkshopNavigationLink>
            </Button>
            <AdministrationTabs section={section} />
          </>
        }
      />
      {children}
    </div>
  );
}
