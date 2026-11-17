import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { notFound } from 'next/navigation';

import { PublisherDetailData } from '@daoyuan/workshop-governance/administration/ui/data/PublisherDetailData';
import { parsePublisherAdministrationDetailQueries } from '../../_lib/query';

export default async function PublisherAdministrationDetailPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ publisherId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const parsedPublisherId = publisherIdSchema.safeParse((await params).publisherId);
  const queries = parsePublisherAdministrationDetailQueries(await searchParams);
  if (!parsedPublisherId.success || !queries) notFound();
  return (
    <PublisherDetailData
      publisherId={parsedPublisherId.data}
      queries={queries}
    />
  );
}
