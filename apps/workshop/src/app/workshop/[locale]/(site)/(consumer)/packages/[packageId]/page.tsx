import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import { notFound } from 'next/navigation';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopPackagePagePath,
} from '@daoyuan/content/workshop-identity';

import { ogImagePath } from '@daoyuan/sharing/domain';
import { ConsumerPackagePage } from '@daoyuan/registry/ui/client/ConsumerPackagePage';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadLatestPublicPackage,
  loadPublicPackageCover,
} from '../../../../../_lib/public-registry';
import { publicRegistryPageRead } from '../../../../../_lib/public-registry-page-read';
import { createWorkshopPageMetadata, workshopPackagePageText } from '../../../../../_lib/workshop-metadata';

interface PackagePageProps {
  params: Promise<{ locale: string; packageId: string }>;
}

export const revalidate = 31_536_000;

export function generateStaticParams() {
  return [];
}

const packagePageData = Effect.fn('workshop.page.package-page-data')(function* (packageId: string) {
  return yield* publicRegistryPageRead(() => loadLatestPublicPackage(packageId));
});

export function generateMetadata({ params }: PackagePageProps): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { packageId: routePackageId, locale: routeLocale } = yield* portStep(() => params);
    const locale = parseLocale(routeLocale) ?? DEFAULT_LOCALE;
    const packageId = decodeCanonicalWorkshopRouteSegment(routePackageId);
    if (packageId === null) notFound();
    const projection = yield* packagePageData(packageId);
    const { detail } = projection.data;
    return createWorkshopPageMetadata(
      process.env.PUBLIC_SITE_ORIGIN,
      workshopPackagePagePath(detail.packageId),
      locale,
      workshopPackagePageText(detail, locale),
      ogImagePath({ kind: 'package', packageId: detail.packageId }),
    );
  }));
}

export default function PackagePage({ params }: PackagePageProps) {
  return runPromise(Effect.gen(function* () {
    const routePackageId = (yield* portStep(() => params)).packageId;
    const packageId = decodeCanonicalWorkshopRouteSegment(routePackageId);
    if (packageId === null) notFound();
    const projection = yield* packagePageData(packageId);
    const cover = yield* portStep(() => loadPublicPackageCover(packageId));
    return (
      <ConsumerPackagePage
        initialProjection={projection}
        initialCover={cover}
        packageId={packageId}
      />
    );
  }));
}
