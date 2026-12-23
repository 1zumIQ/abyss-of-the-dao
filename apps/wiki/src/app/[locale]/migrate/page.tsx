import type { Metadata } from 'next';

import { DomainMigrationImport } from '@/features/preferences/DomainMigrationImport';

export const dynamic = 'force-static';
export const revalidate = false;
// A transfer step between origins, not content.
export const metadata: Metadata = { robots: { index: false } };

export default function MigratePage() {
  return <DomainMigrationImport />;
}
