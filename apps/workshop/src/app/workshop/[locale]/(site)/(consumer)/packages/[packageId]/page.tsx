import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { notFound } from 'next/navigation';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopPackageLocalNameOf,
  workshopPackagePagePath,
} from '@daoyuan/content/workshop-identity';

import { consumerPackagePageCodec } from '@daoyuan/registry/domain/public-index-query';
import { messages } from '@/app/workshop/_lib/application-messages';
import { ConsumerPackagePage } from '@daoyuan/registry/ui/client/ConsumerPackagePage';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadLatestPublicPackage,
} from '../../../../../_lib/public-registry';
import { publicRegistryPageRead } from '../../../../../_lib/public-registry-page-read';
import { createWorkshopPageMetadata } from '../../../../../_lib/workshop-metadata';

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
    const { detail } = consumerPackagePageCodec.decode(projection).data;
    const latestRelease = detail.latestRelease;
    return createWorkshopPageMetadata(
      {
        publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
        runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
      },
      workshopPackagePagePath(detail.packageId),
      locale,
      {
        title: latestRelease?.displayName ?? workshopPackageLocalNameOf(detail.packageId),
        description: latestRelease?.summary
          ?? translate(messages, locale, 'metadata.noSelectableVersion'),
      },
    );
  }));
}

export default function PackagePage({ params }: PackagePageProps) {
  return runPromise(Effect.gen(function* () {
    const routePackageId = (yield* portStep(() => params)).packageId;
    const packageId = decodeCanonicalWorkshopRouteSegment(routePackageId);
    if (packageId === null) notFound();
    const projection = yield* packagePageData(packageId);
    return (
      <ConsumerPackagePage
        initialProjection={projection}
        packageId={packageId}
      />
    );
  }));
}
