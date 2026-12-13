import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopExactReleasePagePath,
} from '@daoyuan/content/workshop-identity';

import { consumerExactReleasePageCodec } from '@daoyuan/registry/domain/public-index-query';
import { ConsumerExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadExactPublicPackageRelease,
} from '../../../../../../../_lib/public-registry';
import { publicRegistryPageRead } from '../../../../../../../_lib/public-registry-page-read';
import { createWorkshopPageMetadata } from '../../../../../../../_lib/workshop-metadata';

interface ExactReleasePageProps {
  params: Promise<{ locale: string; packageId: string; version: string }>;
}

export const revalidate = 31_536_000;

export function generateStaticParams() {
  return [];
}

const exactReleasePageData = Effect.fn('workshop.page.exact-release-page-data')(function* (packageId: string, version: string) {
  return yield* publicRegistryPageRead(() => loadExactPublicPackageRelease(packageId, version));
});

export function generateMetadata({
  params,
}: ExactReleasePageProps): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const locale = parseLocale(route.locale) ?? DEFAULT_LOCALE;
    const packageId = decodeCanonicalWorkshopRouteSegment(route.packageId);
    const version = decodeCanonicalWorkshopRouteSegment(route.version);
    if (packageId === null || version === null) notFound();
    const projection = yield* exactReleasePageData(packageId, version);
    const { release } = consumerExactReleasePageCodec.decode(projection).data;
    return createWorkshopPageMetadata(
      {
        publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
        runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
      },
      workshopExactReleasePagePath(release.packageId, release.version),
      locale,
      {
        title: `${release.displayName} v${release.version}`,
        description: release.summary,
      },
    );
  }));
}

export default function ExactReleasePage({ params }: ExactReleasePageProps) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const packageId = decodeCanonicalWorkshopRouteSegment(route.packageId);
    const version = decodeCanonicalWorkshopRouteSegment(route.version);
    if (packageId === null || version === null) notFound();
    const projection = yield* exactReleasePageData(
      packageId,
      version,
    );
    return (
      <ConsumerExactReleasePage
        initialProjection={projection}
        packageId={packageId}
        version={version}
      />
    );
  }));
}
