import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { normalizeVersionKey, PUBLISHED_VERSION_KEYS, VERSION_LABELS, versionPath } from '@daoyuan/content/versioning';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { PageSources } from '@/app/composition/PageSources';
import { messages } from '@/app/composition/route-messages';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { messages as galleryMessages } from '@/features/gallery/gallery-client-messages';
import { GalleryLoadingState } from '@/features/gallery/components/GalleryLoadingState';
import { publishedVersionOfStaticRoute } from '@/platform/catalog';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const dynamicParams = false;
// Upstash intentionally performs an uncached fetch while Gallery regenerates;
// keep that request from opting the completed document out of lazy ISR.
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md. The weekly cron
// still regenerates every version page at the Beijing Monday boundary for the
// previous-week Top N.
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export function generateMetadata({ params }: { params: Promise<{ locale: string; version: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const page = localizedPageMetadata(versionPath(version), locale);
    const label = VERSION_LABELS[version];
    const title = formatWikiTitle(translate(galleryMessages, locale, 'characterCatalog'), label);
    const description = translate(messages, locale, 'galleryDescription', { p0: label });
    return { title, description, alternates: page.alternates, openGraph: { ...page.openGraph, title, description } };
  }));
}

/**
 * The Gallery is the background of its route modals, and the `/modal/**`
 * transport keeps a background's page leaf only: a layout or `loading.tsx`
 * of this segment is dropped when a modal route commits, and the whole
 * Gallery remounts under the open modal. So the page owns both what a layout
 * and a loading file would: the version rule (and on published Datasets the
 * request's catalog and the version's manifest) runs before its content, so
 * unusable bytes fail the response status, and the boundary is its own, keyed
 * by version so a version change shows the skeleton as a segment boundary
 * would.
 */
export default function VersionPage({ params }: { params: Promise<{ locale: string; version: string }> }) {
  return runPromise(Effect.gen(function* () {
    const routeParams = yield* portStep(() => params);
    const version = yield* portStep(() => publishedVersionOfStaticRoute(routeParams.version));
    if (!version) notFound();

    return (
      <NavigationSuspense key={version} fallback={<GalleryLoadingState />}>
        <VersionGallery version={version}>
          <PageSources locale={routeParams.locale} page={versionPath(version)} section="character" version={version} />
        </VersionGallery>
      </NavigationSuspense>
    );
  }));
}
