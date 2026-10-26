import { notFound } from 'next/navigation';

import { PublishersData } from '@daoyuan/workshop-governance/administration/ui/data/PublishersData';
import { parsePublisherAdministrationListQuery } from '../_lib/query';

export default async function PublisherAdministrationListPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parsePublisherAdministrationListQuery(await searchParams);
  if (!query) notFound();
  return <PublishersData query={query} />;
}
