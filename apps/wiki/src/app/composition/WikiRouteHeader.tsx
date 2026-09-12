'use client';

import { BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@daoyuan/ui/breadcrumb';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { ArrowUpRight, BookOpen, History, Menu, Search, Sparkles, Store, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { animateGridReflow } from '@daoyuan/ui/grid-reflow';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { VERSION_LABELS } from '@daoyuan/catalog/versioning/registry';
import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import { decodeCharacterRouteName } from '@daoyuan/catalog/character/routes';
import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { decodeLorePathSegment, loreIndexPath } from '@daoyuan/catalog/lore/routes';
import { Breadcrumb } from '@daoyuan/ui/breadcrumb';
import { ThemeToggle } from '@daoyuan/ui/theme';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { WikiMainNavigationLink } from '@/shared/ui/WikiMainNavigationLink';

type WikiRouteHeaderProps = {
  version: VersionKey;
  section: 'character' | 'lore' | 'fortune' | 'changelog';
  children?: ReactNode;
};

type BreadcrumbEntry = {
  label: string;
  href?: string;
};

export function WikiRouteHeader({ version, section, children }: WikiRouteHeaderProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const hasSidebar = section === 'lore' || section === 'fortune';
  const breadcrumbs = buildBreadcrumbs(version, section, pathname ?? '');
  const mainNavigationItems = [
    {
      icon: Users,
      section: 'character',
      label: '人物列表',
      href: versionPath(version),
    },
    {
      icon: BookOpen,
      section: 'lore',
      label: '设定集',
      href: loreIndexPath(version),
    },
    {
      icon: Sparkles,
      section: 'fortune',
      label: '气运库',
      href: fortuneIndexPath(version),
    },
    {
      icon: History,
      section: 'changelog',
      label: 'Changelog',
      href: '/changelog',
    },
  ] as const satisfies readonly {
    icon: typeof Users;
    section: WikiRouteHeaderProps['section'];
    label: string;
    href: string;
  }[];

  return (
    <div className={`c-wiki-route-shell${collapsed ? ' c-wiki-route-shell--sidebar-collapsed' : ''}`}>
    <header className={section === 'character' ? 'c-header' : 'c-header c-header--catalog'}>

      <Topbar>
        {hasSidebar ? <button type="button" className="c-topbar__icon" aria-label={collapsed ? '展开目录侧栏' : '收起目录侧栏'}
          aria-expanded={!collapsed} aria-controls={`${section}-directory`}
          onClick={() => animateGridReflow(() => flushSync(() => setCollapsed((value) => !value)))}><Menu aria-hidden="true" /></button> : null}
        <a href="/" className="c-topbar__brand">道渊 <em>WIKI</em></a>
        <TopbarMenu label={mainNavigationItems.find((item) => item.section === section)?.label ?? 'WIKI'}>
          <nav aria-label="道渊 WIKI 主导航">
            {mainNavigationItems.map((item) => (
              <WikiMainNavigationLink key={item.section} href={item.href as Route}
                aria-current={section === item.section ? 'page' : undefined}>
                <item.icon aria-hidden="true" />{item.label}
              </WikiMainNavigationLink>
            ))}
          </nav>
        </TopbarMenu>
        <form action={versionPath(version)} className="c-topbar__search" role="search">
          <Search aria-hidden="true" />
          <input type="search" name="q" aria-label="搜索人物" placeholder="搜索人物、别名、宗门或设定" />
        </form>
        <div className="c-topbar__actions"><ThemeToggle /><a href="/workshop" className="c-topbar__exit" aria-label="道渊工坊"><Store aria-hidden="true" /><span>工坊</span><ArrowUpRight aria-hidden="true" /></a></div>
      </Topbar>
      {!hasSidebar && section !== 'changelog' ? <div className="c-header__row c-header__row--breadcrumbs">
        <div className="c-header__container">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink className="cursor-default hover:text-muted-foreground">WIKI</BreadcrumbLink>
              </BreadcrumbItem>
              {breadcrumbs.map((item) => (
                <BreadcrumbSegment key={`${item.href ?? 'current'}-${item.label}`} item={item} />
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </div> : null}
    </header>
    {children}
    </div>
  );
}

function BreadcrumbSegment({ item }: { item: BreadcrumbEntry }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        {item.href ? (
          <BreadcrumbLink asChild>
            <IntentPrefetchLink href={item.href as Route}>{item.label}</IntentPrefetchLink>
          </BreadcrumbLink>
        ) : (
          <BreadcrumbPage>{item.label}</BreadcrumbPage>
        )}
      </BreadcrumbItem>
    </>
  );
}

function buildBreadcrumbs(version: VersionKey, section: WikiRouteHeaderProps['section'], pathname: string): BreadcrumbEntry[] {
  if (section === 'changelog') {
    return [{ label: '更新日志' }];
  }

  if (section === 'character') {
    const name = currentCharacterName(pathname);
    return [
      { label: '角色', href: versionPath(version) },
      { label: name || VERSION_LABELS[version] },
    ];
  }

  if (section === 'fortune') {
    return [{ label: '气运库' }];
  }

  const loreRoute = currentLoreRoute(pathname);
  if (!loreRoute.category) {
    return [{ label: '设定集' }];
  }

  const categoryHref = `/${version}/lore/${encodeURIComponent(loreRoute.category)}`;
  if (!loreRoute.entryTitle) {
    return [
      { label: '设定集', href: loreIndexPath(version) },
      { label: loreRoute.category },
    ];
  }

  return [
    { label: '设定集', href: loreIndexPath(version) },
    { label: loreRoute.category, href: categoryHref },
    { label: loreRoute.entryTitle },
  ];
}

function currentCharacterName(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean);
  const rawName = segments[1] === 'characters' ? segments[2] : '';
  return rawName ? decodeCharacterRouteName(rawName) : '';
}

function currentLoreRoute(pathname: string): { category?: string; entryTitle?: string } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  if (!rawCategory) return {};

  const category = decodeLorePathSegment(rawCategory);
  const rawEntry = segments[3];
  if (!rawEntry) return { category };

  const entrySlug = decodeLorePathSegment(rawEntry);
  const separatorIndex = entrySlug.indexOf('-');
  const entryTitle = separatorIndex > 0 ? entrySlug.slice(separatorIndex + 1) : entrySlug;
  return { category, entryTitle };
}
