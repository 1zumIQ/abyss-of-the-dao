import { notFound } from 'next/navigation';

import { decodeCanonicalWorkshopRouteSegment } from '@daoyuan/content/workshop-identity';
import { workshopDymodPackageIdSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { WikiPackageEntriesData } from '@daoyuan/workshop-governance/administration/ui/wiki/WikiPackageEntriesData';

export default async function WorkshopWikiPackageEntriesPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ packageId: string }>> }>) {
  const packageId = workshopDymodPackageIdSchemaV1.safeParse(
    decodeCanonicalWorkshopRouteSegment((await params).packageId),
  );
  if (!packageId.success) notFound();
  return <WikiPackageEntriesData packageId={packageId.data} />;
}
