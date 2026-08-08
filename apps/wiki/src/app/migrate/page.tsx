import { DomainMigrationImport } from '@/modules/catalog/preferences/ui/DomainMigrationImport';

export const dynamic = 'force-static';
export const revalidate = false;

export default function MigratePage() {
  return <DomainMigrationImport />;
}
