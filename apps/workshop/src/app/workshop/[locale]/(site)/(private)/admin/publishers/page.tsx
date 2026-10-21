import { notFound } from 'next/navigation';

import { AdministrationPublishersData } from '@/modules/administration/ui/data/AdministrationPublishersData';
import { parsePublisherAdministrationListQuery } from '../_lib/query';

export default async function PublisherAdministrationListPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parsePublisherAdministrationListQuery(await searchParams);
  if (!query) notFound();
  return <AdministrationPublishersData query={query} />;
}
