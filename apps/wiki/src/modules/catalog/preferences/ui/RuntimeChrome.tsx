'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { usePathname } from 'next/navigation';
import { DomainMigrationBanner } from './DomainMigrationBanner';
import { FavoriteStorageNotice } from './FavoriteStorageNotice';

export function RuntimeChrome() {
  const pathname = publicPathname(usePathname() ?? '');

  if (isEmbedPath(pathname)) {
    return null;
  }

  return (
    <>
      <DomainMigrationBanner />
      <FavoriteStorageNotice />
    </>
  );
}

function isEmbedPath(pathname: string): boolean {
  return pathname === '/embed' || pathname.startsWith('/embed/');
}
