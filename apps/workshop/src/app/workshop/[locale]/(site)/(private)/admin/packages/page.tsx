import { notFound } from 'next/navigation';

import { AdministrationPackagesData } from '@/modules/administration/ui/data/AdministrationPackagesData';
import { parsePackageGovernancePageQuery } from '../_lib/package-governance-query';

export default async function WorkshopPackageGovernancePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parsePackageGovernancePageQuery(await searchParams);
  if (!query) notFound();
  return <AdministrationPackagesData query={query} />;
}
