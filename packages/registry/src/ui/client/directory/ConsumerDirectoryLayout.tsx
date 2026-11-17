'use client';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';


import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { ComponentProps, ReactNode } from 'react';
import type { Route } from 'next';
import { ArrowUpRight, Eye, SquarePen, type LucideIcon } from 'lucide-react';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { DirectorySortMenuProvider } from './DirectorySortMenuSlot';
import { DirectoryFilters } from '@daoyuan/registry/ui/DirectoryFilters';
import { ConsumerMissingContent } from '../ConsumerMissingContent';

type DirectoryControls = Omit<ComponentProps<typeof DirectoryFilters>, 'links'>;

/** URL filter state is unavailable while the client page is suspended, so the fallback shows the defaults. */
const PENDING_DIRECTORY_QUERY: DirectoryControls['query'] = Object.freeze({ type: 'all', tag: null });

function ignoreDirectoryControl(): void {}

/** A sidebar shortcut: icon tile, label with a one-line description, and an outward arrow. */
function DirectoryShortcut({ href, icon: Icon, label, description }: Readonly<{
  href: Route;
  icon: LucideIcon;
  label: string;
  description: string;
}>) {
  return <NavigationLink className="c-directory-sidebar__link" href={href}>
    <span className="c-directory-sidebar__link-icon" aria-hidden="true"><Icon /></span>
    <span className="c-directory-sidebar__link-copy">{label}<small>{description}</small></span>
    <ArrowUpRight className="c-directory-sidebar__link-arrow" aria-hidden="true" />
  </NavigationLink>;
}

/**
 * Shared directory chrome; each page owns its catalogue scope and banner. A page that renders its title in the
 * list head row passes `banner={null}` once that row is on screen.
 */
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
      <DirectoryShortcut href={publicPageRoute('/workshop/configurations')} icon={Eye}
        label={t("local_preview")} description={t("local_preview_description")} />
      <DirectoryShortcut href={publicPageRoute('/workshop/dashboard')} icon={SquarePen}
        label={t("creator_center")} description={t("creator_center_description")} />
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
export function ConsumerDirectoryLayoutFallback({ banner, navigation }: Readonly<{
  banner: ReactNode;
  navigation?: ReactNode;
}>) {
  return <ConsumerDirectoryLayout query={PENDING_DIRECTORY_QUERY}
    setTag={ignoreDirectoryControl} setType={ignoreDirectoryControl} source="none"
    banner={banner} navigation={navigation}>
    <ConsumerMissingContent checking />
  </ConsumerDirectoryLayout>;
}
