import { notFound } from 'next/navigation';

import { WikiRunsData } from '@daoyuan/workshop-governance/administration/ui/wiki/WikiRunsData';
import { parseWikiRunsPageQuery } from '../../_lib/wiki-query';

export default async function WorkshopWikiRunsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = parseWikiRunsPageQuery(await searchParams);
  if (!query) notFound();
  return <WikiRunsData query={query} />;
}
