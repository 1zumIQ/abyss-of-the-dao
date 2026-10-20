'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';


import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import type { ComponentProps, ReactNode } from 'react';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { DirectorySortMenuProvider } from './DirectorySortMenuSlot';
import { DirectoryFilters } from '@/modules/registry/ui/DirectoryFilters';
import { ConsumerMissingContent } from '../ConsumerMissingContent';

type DirectoryControls = Omit<ComponentProps<typeof DirectoryFilters>, 'links'>;

/** URL filter state is unavailable while the client page is suspended, so the fallback shows the defaults. */
const PENDING_DIRECTORY_QUERY: DirectoryControls['query'] = Object.freeze({ query: null, type: 'all', tag: null });

function ignoreDirectoryControl(): void {}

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
    <div className="c-directory__main c-app-entrance__main">
      {banner}
      {children}
    </div>
  </div></DirectorySortMenuProvider>;
}

/**
 * Suspense fallback for directory routes whose URL state suspends during prerendering. It renders the same chrome
 * around the pending loader, so the sidebar and banner are in place from the first frame and the loading region
 * never starts full-width and then shrinks when the client page takes over.
 */
export function ConsumerDirectoryLayoutFallback({ banner, navigation, title }: Readonly<{
  banner: ReactNode;
  navigation?: ReactNode;
  title?: string;
}>) {
  return <ConsumerDirectoryLayout query={PENDING_DIRECTORY_QUERY} setQuery={ignoreDirectoryControl}
    setTag={ignoreDirectoryControl} setType={ignoreDirectoryControl} title={title} source="none"
    banner={banner} navigation={navigation}>
    <ConsumerMissingContent checking />
  </ConsumerDirectoryLayout>;
}
