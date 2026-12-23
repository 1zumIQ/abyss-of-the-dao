'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopShellNavigation } from '@daoyuan/workshop-client/shell/navigation';
import { useEmbedMode, type EmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { BookOpen, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';

import { messages } from './site-navigation-messages';

type TranslateNavigationCopy = (key: keyof (typeof messages)['en']) => string;

function isDirectorySection(pathname: string): boolean {
  return pathname === '/workshop'
    || pathname.startsWith('/workshop/packages')
    || pathname.startsWith('/workshop/publishers');
}

function isAuthoringSection(pathname: string): boolean {
  return pathname.startsWith('/workshop/dashboard')
    || pathname.startsWith('/workshop/drafts')
    || pathname.startsWith('/workshop/create');
}

function isAdministrationSection(pathname: string): boolean {
  return pathname.startsWith('/workshop/admin') || pathname.startsWith('/workshop/review');
}

/** Workshop's sections, mobile tabs and layout variants for a public pathname. */
export function buildWorkshopSiteNavigation(
  pathname: string,
  embedMode: EmbedMode,
  translateCopy: TranslateNavigationCopy,
): WorkshopShellNavigation {
  const embedded = embedMode === 'embed';
  const configuration = pathname.startsWith('/workshop/configurations');
  const authoring = isAuthoringSection(pathname);
  const administration = isAdministrationSection(pathname);
  return {
    home: publicPageRoute('/workshop'),
    items: [
      {
        href: publicPageRoute('/workshop'),
        icon: 'catalog',
        label: translateCopy('sitenavigation.publicDirectory'),
        active: isDirectorySection(pathname),
      },
      {
        href: publicPageRoute('/workshop/configurations'),
        icon: 'preview',
        label: translateCopy('sitenavigation.localPreview'),
        active: configuration,
      },
      {
        href: publicPageRoute('/workshop/dashboard'),
        icon: 'authoring',
        label: translateCopy('sitenavigation.creationCenter'),
        active: authoring,
      },
      {
        href: publicPageRoute('/workshop/admin/packages'),
        icon: 'governance',
        label: translateCopy('sitenavigation.administration'),
        active: administration,
        // Administration documents refuse framing; embedded Workshop opens them top-level.
        isolatedWhenEmbedded: true,
      },
    ],
    tabs: [
      {
        key: 'catalog',
        label: translateCopy('sitenavigation.directoryTab'),
        icon: Library,
        href: '/workshop',
        active: isDirectorySection(pathname),
      },
      {
        key: 'configurations',
        label: translateCopy('sitenavigation.configurationTab'),
        ariaLabel: translateCopy('sitenavigation.localConfigurationTab'),
        icon: Settings,
        href: '/workshop/configurations',
        active: configuration,
      },
      {
        key: 'authoring',
        label: translateCopy('sitenavigation.createTab'),
        icon: PenSquare,
        href: '/workshop/dashboard',
        active: authoring,
      },
      {
        key: 'administration',
        label: translateCopy('sitenavigation.adminTab'),
        ariaLabel: embedded
          ? translateCopy('sitenavigation.adminTabOpensInANewWindow')
          : undefined,
        icon: ShieldCheck,
        href: '/workshop/admin/packages',
        active: administration,
        ...(embedded
          ? { external: true, target: '_blank', rel: 'noopener noreferrer' }
          : {}),
      },
      {
        key: 'wiki',
        standalone: true,
        label: translateCopy('sitenavigation.wikiTab'),
        icon: BookOpen,
        href: '/',
        external: true,
        hidden: embedded,
      },
    ],
    title: configuration
      ? translateCopy('sitenavigation.configurationTitle')
      : authoring
        ? translateCopy('sitenavigation.creationCenter')
        : administration
          ? translateCopy('sitenavigation.administration')
          : translateCopy('sitenavigation.publicDirectory'),
    ...(authoring ? {} : {
      shortcut: {
        href: publicPageRoute('/workshop/dashboard'),
        label: translateCopy('sitenavigation.creationCenter'),
      },
    }),
    directory: isDirectoryListing(pathname),
    // Review pages sit in the management frame, which sets its own width like administration.
    workspace: ['/workshop/configurations', '/workshop/drafts']
      .some((root) => pathname === root || pathname.startsWith(`${root}/`)),
  };
}

/** The directory routes whose header search edits the listing in place. */
export function isDirectoryListing(pathname: string): boolean {
  return pathname === '/workshop' || pathname.startsWith('/workshop/publishers/');
}

export function useWorkshopSitePathname(): string {
  return publicPathname(usePathname() ?? '', '/workshop');
}

export function useWorkshopSiteNavigation(): WorkshopShellNavigation {
  const translateCopy = useTranslations(messages);
  const pathname = useWorkshopSitePathname();
  const embedMode = useEmbedMode();
  return useMemo(
    () => buildWorkshopSiteNavigation(pathname, embedMode, translateCopy),
    [embedMode, pathname, translateCopy],
  );
}
