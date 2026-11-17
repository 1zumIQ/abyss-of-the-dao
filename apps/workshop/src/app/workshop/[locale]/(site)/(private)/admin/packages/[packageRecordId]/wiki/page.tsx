import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@daoyuan/workshop-governance/moderation/domain';
import { PackageWikiEntriesData } from '@daoyuan/workshop-governance/administration/ui/wiki/PackageWikiEntriesData';
import { parsePackageWikiPageQuery } from '../../../_lib/package-wiki-query';

export default async function WorkshopPackageWikiEntriesPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const [{ packageRecordId: rawPackageRecordId }, rawQuery] = await Promise.all([
    params,
    searchParams,
  ]);
  const packageRecordId = workshopModerationPackageRecordIdSchema.safeParse(rawPackageRecordId);
  const query = parsePackageWikiPageQuery(rawQuery);
  if (!packageRecordId.success || !query) notFound();
  return <PackageWikiEntriesData packageRecordId={packageRecordId.data} query={query} />;
}
