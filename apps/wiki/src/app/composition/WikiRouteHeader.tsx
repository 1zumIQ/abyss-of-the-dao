'use client';

import { BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@daoyuan/ui/breadcrumb';
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from '@daoyuan/ui/navigation-menu';
import { usePathname } from 'next/navigation';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import { decodeCharacterRouteName } from '@daoyuan/catalog/character/routes';
import { versionPath } from '@daoyuan/catalog/versioning';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { decodeLorePathSegment, loreIndexPath } from '@daoyuan/catalog/lore/routes';
import { Breadcrumb } from '@daoyuan/ui/breadcrumb';
import { IntentPrefetchLink } from '@/shared/ui';

type WikiRouteHeaderProps = {
  version: VersionKey;
  section: 'character' | 'lore' | 'fortune' | 'changelog';
};

type BreadcrumbEntry = {
  label: string;
  href?: string;
};

export function WikiRouteHeader({ version, section }: WikiRouteHeaderProps) {
  const pathname = usePathname();
  const breadcrumbs = buildBreadcrumbs(version, section, pathname ?? '');

  return (
    <header className="c-header">
      <div className="c-header__row c-header__row--nav">
        <div className="c-header__container">
          <span className="c-header__title">《道渊》WIKI</span>
          <NavigationMenu>
            <NavigationMenuList className="gap-2">
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <IntentPrefetchLink
                    href={versionPath(version) as import('next').Route}
                    className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    style={section === 'character' ? { color: 'var(--gold-bright)' } : undefined}
                  >
                    人物列表
                  </IntentPrefetchLink>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <IntentPrefetchLink
                    href={loreIndexPath(version) as import('next').Route}
                    className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    style={section === 'lore' ? { color: 'var(--gold-bright)' } : undefined}
                  >
                    设定集
                  </IntentPrefetchLink>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <IntentPrefetchLink
                    href={fortuneIndexPath(version) as import('next').Route}
                    className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    style={section === 'fortune' ? { color: 'var(--gold-bright)' } : undefined}
                  >
                    气运库
                  </IntentPrefetchLink>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <IntentPrefetchLink
                    href="/changelog"
                    className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    style={section === 'changelog' ? { color: 'var(--gold-bright)' } : undefined}
                  >
                    Changelog
                  </IntentPrefetchLink>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <a
                    href="/workshop"
                    className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                  >
                    创意工坊
                  </a>
                </NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
        </div>
      </div>
      <div className="c-header__row c-header__row--breadcrumbs">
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
      </div>
    </header>
  );
}

function BreadcrumbSegment({ item }: { item: BreadcrumbEntry }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        {item.href ? (
          <BreadcrumbLink asChild>
            <IntentPrefetchLink href={item.href as import('next').Route}>{item.label}</IntentPrefetchLink>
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
