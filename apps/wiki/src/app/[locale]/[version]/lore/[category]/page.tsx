import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { redirectInLocale } from '@daoyuan/i18n/redirect';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageSources } from '@/app/composition/PageSources';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { normalizeVersionKey, PUBLISHED_VERSION_KEYS, VERSION_LABELS } from '@daoyuan/content/versioning';
import { LoreCategoryPage } from '@/features/lore/LoreDirectoryPages';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { isCanonicalLoreCategory, loreCategoryPath } from '@daoyuan/content/lore/routes';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { localizedPageMetadata } from '@/platform/publishing/server/page-metadata';
import { wikiCatalog } from '@/platform/catalog';
import { loreCategoryGroup } from '@/shared/catalog/lore-reads';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type LoreCategoryPageParams = {
  version: string;
  category: string;
};

// Versions and Lore categories are compiled domains: other values are
// rejected without being stored; an empty category is a stored 404.
export const dynamicParams = false;
export const dynamic = 'force-static';
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.flatMap((version) => (
    LORE_CATEGORIES.map((category) => ({ version, category }))
  ));
}

export function generateMetadata({ params }: { params: Promise<LoreCategoryPageParams & { locale: string }> }): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, version: rawVersion, category: rawCategory } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    const version = normalizeVersionKey(rawVersion);
    if (!locale || !version) return {};

    const data = loreCategoryGroup(yield* portStep(() => wikiCatalog.getLoreIndexData(version)), rawCategory);
    if (!data) return {};

    const page = localizedPageMetadata(loreCategoryPath(version, data.category), locale);
    const description = translate(messages, locale, 'loreCategoryDescription', { p0: VERSION_LABELS[version], p1: data.category, p2: data.count });

    return {
      title: formatWikiTitle(data.category, VERSION_LABELS[version]),
      description,
      ...page,
      openGraph: {
        ...page.openGraph,
        title: formatWikiTitle(data.category),
        description,
      },
    };
  }));
}

export default function LoreCategoryRoutePage({ params }: { params: Promise<LoreCategoryPageParams & { locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { locale, version: rawVersion, category: rawCategory } = yield* portStep(() => params);
    const version = normalizeVersionKey(rawVersion);
    if (!version) notFound();

    const data = yield* portStep(() => wikiCatalog.getLoreCategoryData(version, rawCategory));
    if (!data) notFound();
    if (!isCanonicalLoreCategory(rawCategory, data.category)) {
      redirectInLocale(locale, loreCategoryPath(version, data.category));
    }

    return (
      <>
        <LoreCategoryPage
          source={builtinLoreSource(version)}
          category={data.category}
          entries={data.categoryEntries}
        />
        <PageSources locale={locale} page={loreCategoryPath(version, data.category)} section="lore" version={version} />
      </>
    );
  }));
}
