import { notFound, redirect } from 'next/navigation';

import { decodeCanonicalWorkshopRouteSegment } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { legacyWikiPackageDestination } from '../../../_lib/legacy-wiki-package-route';

/** A work's Wiki entries moved beside its versions; this address, by package ID, leads there. */
export default function WorkshopLegacyWikiPackageEntriesPage({
  params,
}: Readonly<{ params: Promise<Readonly<{ packageId: string }>> }>) {
  return runPromise(Effect.gen(function* () {
    requireWorkshopZone();
    const packageId = packageIdSchemaV1.safeParse(
      decodeCanonicalWorkshopRouteSegment((yield* portStep(() => params)).packageId),
    );
    if (!packageId.success) notFound();
    redirect((yield* portStep(() => legacyWikiPackageDestination(packageId.data))));
  }));
}
