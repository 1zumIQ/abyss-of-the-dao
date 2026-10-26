import { notFound } from 'next/navigation';

import { CleanupData } from '@daoyuan/workshop-governance/administration/ui/data/CleanupData';

import { parseCleanupAdministrationQueries } from '../_lib/cleanup-query';

export default async function WorkshopCleanupAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const queries = parseCleanupAdministrationQueries(await searchParams);
  if (!queries) notFound();
  return <CleanupData queries={queries} />;
}
