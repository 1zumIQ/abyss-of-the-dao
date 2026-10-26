import { BookOpen, Library, PenSquare, Settings, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';

import type { WorkshopShellNavigation } from '../navigation';
import type { EmbedMode } from '../use-embed-mode';

/** A four-section navigation model shaped like a configured Workshop site. */
export function workshopShellTestNavigation(
  pathname: string,
  embedMode: EmbedMode = 'independent',
): WorkshopShellNavigation {
  const embedded = embedMode === 'embed';
  const directory = pathname === '/workshop'
    || pathname.startsWith('/workshop/packages')
    || pathname.startsWith('/workshop/publishers');
  const configuration = pathname.startsWith('/workshop/configurations');
  const authoring = pathname.startsWith('/workshop/dashboard')
    || pathname.startsWith('/workshop/drafts')
    || pathname.startsWith('/workshop/create');
  const administration = pathname.startsWith('/workshop/admin')
    || pathname.startsWith('/workshop/review');
  return {
    home: '/workshop' as Route,
    items: [
      { href: '/workshop' as Route, icon: 'catalog', label: 'Public directory', active: directory },
      { href: '/workshop/configurations' as Route, icon: 'preview', label: 'Local preview', active: configuration },
      { href: '/workshop/dashboard' as Route, icon: 'authoring', label: 'Creation center', active: authoring },
      {
        href: '/workshop/admin/packages' as Route,
        icon: 'governance',
        label: 'Administration',
        active: administration,
        isolatedWhenEmbedded: true,
      },
    ],
    tabs: [
      { key: 'catalog', label: 'Directory', icon: Library, href: '/workshop', active: directory },
      {
        key: 'configurations',
        label: 'Settings',
        ariaLabel: 'Local configuration',
        icon: Settings,
        href: '/workshop/configurations',
        active: configuration,
      },
      { key: 'authoring', label: 'Create', icon: PenSquare, href: '/workshop/dashboard', active: authoring },
      {
        key: 'administration',
        label: 'Admin',
        ariaLabel: embedded ? 'Admin (opens in a new window)' : undefined,
        icon: ShieldCheck,
        href: '/workshop/admin/packages',
        active: administration,
        ...(embedded ? { external: true, target: '_blank', rel: 'noopener noreferrer' } : {}),
      },
      {
        key: 'wiki',
        standalone: true,
        label: 'WIKI',
        icon: BookOpen,
        href: '/',
        external: true,
        hidden: embedded,
      },
    ],
    title: configuration ? 'Configuration'
      : authoring ? 'Creation center'
        : administration ? 'Administration'
          : 'Public directory',
    ...(authoring ? {} : { shortcut: { href: '/workshop/dashboard' as Route, label: 'Creation center' } }),
    directory: pathname === '/workshop' || pathname.startsWith('/workshop/publishers/'),
    workspace: false,
  };
}
