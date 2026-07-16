'use client';

import { usePathname } from 'next/navigation';
import { DomainMigrationBanner } from './DomainMigrationBanner';

export function RuntimeChrome() {
  const pathname = usePathname();

  if (isEmbedPath(pathname)) {
    return null;
  }

  return <DomainMigrationBanner />;
}

function isEmbedPath(pathname: string | null): boolean {
  return pathname === '/embed' || Boolean(pathname?.startsWith('/embed/'));
}
