import { publisherIdSchema } from '@/modules/content/domain';
import { notFound } from 'next/navigation';

import { AdministrationPublisherDetailData } from '@/modules/administration/ui/data/AdministrationPublisherDetailData';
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
    <AdministrationPublisherDetailData
      publisherId={parsedPublisherId.data}
      queries={queries}
    />
  );
}
