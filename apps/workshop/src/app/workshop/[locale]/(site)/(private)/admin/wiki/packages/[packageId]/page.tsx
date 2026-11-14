import { notFound } from 'next/navigation';

import { decodeCanonicalWorkshopRouteSegment } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { WikiPackageEntriesData } from '@daoyuan/workshop-governance/administration/ui/wiki/WikiPackageEntriesData';

export default async function WorkshopWikiPackageEntriesPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ packageId: string }>> }>) {
  const packageId = packageIdSchemaV1.safeParse(
    decodeCanonicalWorkshopRouteSegment((await params).packageId),
  );
  if (!packageId.success) notFound();
  return <WikiPackageEntriesData packageId={packageId.data} />;
}
