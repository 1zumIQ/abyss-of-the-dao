'use client';

import { usePathname } from 'next/navigation';
import { LocaleAddress } from '@daoyuan/i18n/address';
import type { Locale } from '@daoyuan/i18n/core';
import { publicPathname } from '@daoyuan/i18n/routing';
import { useRouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';

/**
 * Keeps the Wiki address in its rendered locale, except while a route modal
 * owns it: the modal shows its canonical detail URL over a hidden `/modal/**`
 * route and restores the background address itself when it closes.
 */
export function WikiLocaleAddress({ locale }: Readonly<{ locale: Locale }>) {
  const transport = publicPathname(usePathname() ?? '').startsWith('/modal/');
  const modalOwnsAddress = useRouteModalStatus(
    (status) => status.isRouteModalOpening || status.hasActiveRouteModal,
  );
  return <LocaleAddress locale={locale} paused={transport || modalOwnsAddress} />;
}
