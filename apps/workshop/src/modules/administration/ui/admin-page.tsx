'use client';
import './administration.css';
import type { ReactNode } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, Compass } from 'lucide-react';

import { publicPageRoute } from '@/platform/navigation/public-page-route';
import { LandingPageIntro } from '@/modules/shell/ui/LandingPageIntro';
import { NavigationLink } from '@/modules/shell/ui/NavigationLink';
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
      <NavigationLink href={publicPageRoute('/workshop/dashboard')}>
        <ArrowLeft aria-hidden="true" />
        {copy('administrationdatafailure.returnToCreationCenter')}
      </NavigationLink>
    </Button>
    <Button asChild variant="outline">
      <NavigationLink href={publicPageRoute('/workshop')}>
        <Compass aria-hidden="true" />
        {copy('administrationdatafailure.returnToPublicDirectory')}
      </NavigationLink>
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
      <LandingPageIntro
        title={title}
        description={lead}
        mobileMenu={mobileMenu}
        actions={<AdministrationTabs section={section} />}
      />
      {children}
    </div>
  );
}
