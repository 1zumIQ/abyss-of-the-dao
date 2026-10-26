import { notFound } from 'next/navigation';

import {
  workshopModerationPackageRecordIdSchema,
} from '@daoyuan/workshop-governance/moderation/domain';
import { PackageReleasesData } from '@daoyuan/workshop-governance/administration/ui/data/PackageReleasesData';
import {
  parsePackageReleaseGovernancePageQuery,
} from '../../_lib/package-release-governance-query';

export default async function WorkshopPackageReleaseGovernancePage({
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
  const packageRecordId = workshopModerationPackageRecordIdSchema.safeParse(
    rawPackageRecordId,
  );
  const query = parsePackageReleaseGovernancePageQuery(rawQuery);
  if (!packageRecordId.success || !query) notFound();
  return (
    <PackageReleasesData
      packageRecordId={packageRecordId.data}
      query={query}
    />
  );
}
