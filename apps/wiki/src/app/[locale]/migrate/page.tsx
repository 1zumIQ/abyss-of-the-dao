import { DomainMigrationImport } from '@/features/preferences/DomainMigrationImport';

export const dynamic = 'force-static';
export const revalidate = false;

export default function MigratePage() {
  return <DomainMigrationImport />;
}
