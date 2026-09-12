'use client';

import type { ComponentProps, ReactNode } from 'react';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { Boxes, Crown, Puzzle, X } from 'lucide-react';
import { workshopPackageTagLabel } from '@/modules/content/domain/package-tags';
import { DirectoryFilters } from '@/modules/registry/ui/DirectoryFilters';

type DirectoryControls = ComponentProps<typeof DirectoryFilters>;

/** Shared directory chrome; each page owns its catalogue scope and banner. */
export function ConsumerDirectoryLayout({ banner, children, mobileChrome, navigation, source, ...controls }: DirectoryControls & {
  banner: ReactNode;
  children: ReactNode;
  mobileChrome?: ReactNode;
  navigation?: ReactNode;
  source: string;
}) {
  const { query, setQuery, setTag } = controls;
  return <div className="c-directory" data-registry-source={source}>
    <PageScrollProgress label="目录浏览进度" />
    {navigation}
    {mobileChrome}
    <DirectoryFilters {...controls} />
    <div className="c-directory__main">
      {banner}
      {query.tag || query.query ? <div className="c-directory__filters" aria-label="当前筛选">
        {query.tag ? <button type="button" onClick={() => setTag(null)} aria-label="清除主题筛选">{workshopPackageTagLabel(query.tag)}<X aria-hidden="true" /></button> : null}
        {query.query ? <button type="button" onClick={() => setQuery(null)} aria-label="清除搜索">{query.query}<X aria-hidden="true" /></button> : null}
      </div> : null}
      {children}
    </div>
  </div>;
}

export function DirectoryTypeFilters({ query, setType }: Pick<DirectoryControls, 'query' | 'setType'>) {
  return <ToggleGroup className="c-directory-types" type="single" value={query.type} aria-label="目录类型"
    onValueChange={(value) => { if (value === 'all' || value === 'dlc' || value === 'mod') setType(value); }}>
    <ToggleGroupItem value="all"><Boxes aria-hidden="true" />全部类型</ToggleGroupItem>
    <ToggleGroupItem value="dlc"><Crown aria-hidden="true" />官方 DLC</ToggleGroupItem>
    <ToggleGroupItem value="mod"><Puzzle aria-hidden="true" />社区 MOD</ToggleGroupItem>
  </ToggleGroup>;
}
