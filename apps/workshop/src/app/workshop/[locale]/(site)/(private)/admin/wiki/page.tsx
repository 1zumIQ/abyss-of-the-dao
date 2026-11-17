import { notFound } from 'next/navigation';

import { WikiQueueData } from '@daoyuan/workshop-governance/administration/ui/wiki/WikiQueueData';
import { parseWikiQueuePageQuery } from '../_lib/wiki-query';

export default async function WorkshopWikiQueuePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parseWikiQueuePageQuery(await searchParams);
  if (!query) notFound();
  return <WikiQueueData query={query} />;
}
