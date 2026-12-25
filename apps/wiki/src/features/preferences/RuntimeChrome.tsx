'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { FavoriteStorageNotice } from "./FavoriteStorageNotice";

// Deployment builds name no legacy origin, so the build replaces the variable with '' and drops the import.
const DomainMigrationBanner = process.env.NEXT_PUBLIC_LEGACY_ORIGINS
  ? dynamic(() => import('./DomainMigrationBanner').then((module) => module.DomainMigrationBanner))
  : null;

export function RuntimeChrome() {
  const pathname = publicPathname(usePathname() ?? '');

  if (isEmbedPath(pathname)) {
    return null;
  }

  return (
    <>
      {DomainMigrationBanner ? <DomainMigrationBanner /> : null}
      <FavoriteStorageNotice />
    </>
  );
}

function isEmbedPath(pathname: string): boolean {
  return pathname === '/embed' || pathname.startsWith('/embed/');
}
