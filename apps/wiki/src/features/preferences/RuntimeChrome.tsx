'use client';

import dynamic from 'next/dynamic';
import { FavoriteStorageNotice } from "./FavoriteStorageNotice";

// Deployment builds name no legacy origin, so the build replaces the variable with '' and drops the import.
const DomainMigrationBanner = process.env.NEXT_PUBLIC_LEGACY_ORIGINS
  ? dynamic(() => import('./DomainMigrationBanner').then((module) => module.DomainMigrationBanner))
  : null;

export function RuntimeChrome() {
  return (
    <>
      {DomainMigrationBanner ? <DomainMigrationBanner /> : null}
      <FavoriteStorageNotice />
    </>
  );
}
