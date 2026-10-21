'use client';
import './administration.css';
import type { ReactNode } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, Compass } from 'lucide-react';

import { publicPageRoute } from '@/platform/navigation/public-page-route';
import { WorkshopLandingPageIntro } from '@/modules/shell/ui/WorkshopLandingPageIntro';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';
import { messages as dataMessages } from './data/messages';

import {
  AdministrationTabs,
  useManagementNavigationMenu,
  type AdministrationSection,
} from './administration-navigation';

export function AdministrationReturnActions() {
  const copy = useTranslations(dataMessages);
  return <>
    <Button asChild>
      <WorkshopNavigationLink href={publicPageRoute('/workshop/dashboard')}>
        <ArrowLeft aria-hidden="true" />
        {copy('administrationdatafailure.returnToCreationCenter')}
      </WorkshopNavigationLink>
    </Button>
    <Button asChild variant="outline">
      <WorkshopNavigationLink href={publicPageRoute('/workshop')}>
        <Compass aria-hidden="true" />
        {copy('administrationdatafailure.returnToPublicDirectory')}
      </WorkshopNavigationLink>
    </Button>
  </>;
}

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
