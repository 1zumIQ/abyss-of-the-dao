'use client';
import './administration.css';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, Compass } from 'lucide-react';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { messages as dataMessages } from './data/messages';

import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';

import {
  ManagementPage,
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
  search,
  entityHead,
  actions,
  crumbs,
  children,
}: Readonly<{
  title: string;
  lead: string;
  section?: AdministrationSection;
  search?: MobileShellSearchRegistration;
  /** The children open with the entity's own head; see ManagementPage. */
  entityHead?: boolean;
  /** The page head's own actions; see ManagementPage. */
  actions?: ReactNode;
  /** The lists above this page; see ManagementPage. */
  crumbs?: ComponentProps<typeof ManagementPage>['crumbs'];
  children: ReactNode;
}>) {
  return (
    <ManagementPage
      actions={actions}
      crumbs={crumbs}
      entityHead={entityHead}
      lead={lead}
      search={search}
      section={section}
      title={title}
    >
      {children}
    </ManagementPage>
  );
}
