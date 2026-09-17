'use client';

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
  return <DirectorySortMenuProvider><div className="c-directory" data-registry-source={source}>
    <PageScrollProgress label="目录浏览进度" />
    {navigation}
    {mobileChrome}
    <DirectoryFilters {...controls} links={<>
      <WorkshopNavigationLink href="/workshop/configurations">本地预览 <span aria-hidden="true">↗</span></WorkshopNavigationLink>
      <WorkshopNavigationLink href="/workshop/dashboard">创作中心 <span aria-hidden="true">↗</span></WorkshopNavigationLink>
    </>} />
    <div className="c-directory__main">
      {banner}
      {children}
    </div>
  </div></DirectorySortMenuProvider>;
}
