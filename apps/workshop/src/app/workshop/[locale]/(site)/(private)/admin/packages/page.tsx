import { notFound } from 'next/navigation';

import { PackagesData } from '@daoyuan/workshop-governance/administration/ui/data/PackagesData';
import { parsePackageGovernancePageQuery } from '../_lib/package-governance-query';

export default async function WorkshopPackageGovernancePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parsePackageGovernancePageQuery(await searchParams);
  if (!query) notFound();
  return <PackagesData query={query} />;
}
