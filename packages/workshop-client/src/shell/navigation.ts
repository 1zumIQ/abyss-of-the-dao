'use client';

import type { Route } from 'next';
import type { MobileShellTab } from '@daoyuan/ui/mobile-shell';

import type { NavIconName } from './NavIcon';

/** A section destination in the desktop menu. */
export type WorkshopShellNavigationItem = Readonly<{
  href: Route;
  icon: NavIconName;
  label: string;
  active: boolean;
  /** Opens as an isolated top-level page while Workshop is embedded. */
  isolatedWhenEmbedded?: boolean;
}>;

/**
 * The configured site navigation for the current route. The App derives it
 * from its routes; the shell renders it without knowing those routes.
 */
export type WorkshopShellNavigation = Readonly<{
  /** Destination of the brand link. */
  home: Route;
  items: readonly WorkshopShellNavigationItem[];
  /** Mobile tab bar destinations, including standalone ones. */
  tabs: readonly MobileShellTab[];
  /** Mobile title of the active section. */
  title: string;
  /** The route lists the directory, whose sidebar the header can collapse. */
  directory: boolean;
  /** The route is a full-height workspace. */
  workspace: boolean;
}>;
