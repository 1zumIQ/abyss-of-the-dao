import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopExactReleasePagePath,
} from '@daoyuan/content/workshop-identity';

import { ogImagePath } from '@daoyuan/sharing/domain';
import { ConsumerExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadExactPublicPackageRelease,
  loadPublicPackageCover,
  loadPublicReleaseContent,
} from '@/app/workshop/_lib/public-registry';
import { publicRegistryPageRead } from '@/app/workshop/_lib/public-registry-page-read';
import { createWorkshopPageMetadata, workshopReleasePageText } from '@/app/workshop/_lib/workshop-metadata';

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
    const { release } = projection.data;
    return createWorkshopPageMetadata(
      process.env.PUBLIC_SITE_ORIGIN,
      workshopExactReleasePagePath(release.packageId, release.version),
      locale,
      workshopReleasePageText(release),
      ogImagePath({ kind: 'release', packageId: release.packageId, version: release.version }),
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
    const cover = yield* portStep(() => loadPublicPackageCover(packageId));
    const release = projection.data.release;
    const content = yield* loadPublicReleaseContent(release);
    return (
      <ConsumerExactReleasePage
        initialProjection={projection}
        initialContent={content}
        initialCover={cover}
        packageId={packageId}
        version={version}
      />
    );
  }));
}
