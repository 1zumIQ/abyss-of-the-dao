import { notFound } from 'next/navigation';

import { AdministrationCleanupData } from '@/modules/administration/ui/data/AdministrationCleanupData';

import { parseCleanupAdministrationQueries } from '../_lib/cleanup-query';

export default async function WorkshopCleanupAdministrationPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const queries = parseCleanupAdministrationQueries(await searchParams);
  if (!queries) notFound();
  return <AdministrationCleanupData queries={queries} />;
}
