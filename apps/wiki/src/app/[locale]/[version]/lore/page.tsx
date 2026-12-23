import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageSources } from '@/app/composition/PageSources';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  VERSION_LABELS,
} from '@daoyuan/content/versioning';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreCatalogContent } from '@/app/composition/lore/LoreCatalogContent';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type LoreIndexPageParams = {
  version: string;
};

// Versions are a compiled domain: other values are rejected without being stored.
export const dynamicParams = false;
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export function generateMetadata({ params }: { params: Promise<LoreIndexPageParams & { locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const page = localizedPageMetadata(loreIndexPath(version), locale);
    return {
      title: formatWikiTitle(translate(messages, locale, 'lore'), VERSION_LABELS[version]),
      description: translate(messages, locale, 'loreDescription', { p0: VERSION_LABELS[version] }),
      alternates: page.alternates,
      openGraph: {
        ...page.openGraph,
        title: formatWikiTitle(translate(messages, locale, 'lore')),
        description: translate(messages, locale, 'browseLore', { p0: VERSION_LABELS[version] }),
      },
    };
  }));
}

export default function LorePage({ params }: { params: Promise<LoreIndexPageParams & { locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, version: rawVersion } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    return (
      <>
        <NavigationSuspense fallback={<CatalogShellLoadingState section="lore" />}>
          <LoreCatalogContent version={version} />
        </NavigationSuspense>
        <PageSources locale={locale} page={loreIndexPath(version)} section="lore" version={version} />
      </>
    );
  }));
}
