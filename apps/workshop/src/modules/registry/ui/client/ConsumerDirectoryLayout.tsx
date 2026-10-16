'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';


import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import type { ComponentProps, ReactNode } from 'react';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { DirectorySortMenuProvider } from './DirectorySortMenuSlot';
import { DirectoryFilters } from '@/modules/registry/ui/DirectoryFilters';

type DirectoryControls = Omit<ComponentProps<typeof DirectoryFilters>, 'links'>;

/** Shared directory chrome; each page owns its catalogue scope and banner. */
export function ConsumerDirectoryLayout({ banner, children, mobileChrome, navigation, source, ...controls }: DirectoryControls & {
  banner: ReactNode;
  children: ReactNode;
  mobileChrome?: ReactNode;
  navigation?: ReactNode;
  source: string;
}) {
  const t = useTranslations(registryMessages);
  return <DirectorySortMenuProvider><div className="c-directory" data-registry-source={source}>
    <PageScrollProgress label={t("directory_browsing_progress")} />
    {navigation}
    {mobileChrome}
    <DirectoryFilters {...controls} links={<>
      <WorkshopNavigationLink href={publicPageRoute('/workshop/configurations')}>{t("local_preview")}<span aria-hidden="true">↗</span></WorkshopNavigationLink>
      <WorkshopNavigationLink href={publicPageRoute('/workshop/dashboard')}>{t("creator_center")}<span aria-hidden="true">↗</span></WorkshopNavigationLink>
    </>} />
    <div className="c-directory__main">
      {banner}
      {children}
    </div>
  </div></DirectorySortMenuProvider>;
}
