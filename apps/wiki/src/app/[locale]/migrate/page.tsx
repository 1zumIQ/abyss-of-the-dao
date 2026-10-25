import { DomainMigrationImport } from '@daoyuan/catalog-preferences/ui/DomainMigrationImport';

export const dynamic = 'force-static';
export const revalidate = false;

export default function MigratePage() {
  return <DomainMigrationImport />;
}
