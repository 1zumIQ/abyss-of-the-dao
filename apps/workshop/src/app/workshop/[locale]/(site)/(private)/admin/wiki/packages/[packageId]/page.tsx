import { notFound, redirect } from 'next/navigation';

import { decodeCanonicalWorkshopRouteSegment } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';

import { legacyWikiPackageDestination } from '../../../_lib/legacy-wiki-package-route';

/** A work's Wiki entries moved beside its versions; this address, by package ID, leads there. */
export default async function WorkshopLegacyWikiPackageEntriesPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ packageId: string }>> }>) {
  requireWorkshopZone();
  const packageId = packageIdSchemaV1.safeParse(
    decodeCanonicalWorkshopRouteSegment((await params).packageId),
  );
  if (!packageId.success) notFound();
  redirect(await legacyWikiPackageDestination(packageId.data));
}
