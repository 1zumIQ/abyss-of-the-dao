import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { normalizeVersionKey, PUBLISHED_VERSION_KEYS, VERSION_LABELS } from '@daoyuan/content/versioning';
import { LoreCategoryPage } from '@/features/lore/LoreDirectoryPages';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { isCanonicalLoreCategory, loreCategoryPath } from '@daoyuan/content/lore/routes';
import { formatWikiTitle, localizedPageMetadata } from '@/platform/publishing/metadata';
import { wikiCatalog } from '@/platform/catalog';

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

export async function generateMetadata({ params }: { params: Promise<LoreCategoryPageParams & { locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale, version: rawVersion, category: rawCategory } = await params;
  const locale = parseLocale(rawLocale);
  const version = normalizeVersionKey(rawVersion);
  if (!locale || !version) return {};

  const data = await wikiCatalog.getLoreCategoryData(version, rawCategory);
  if (!data) return {};

  const page = localizedPageMetadata(loreCategoryPath(version, data.category), locale);
  const description = translate(messages, locale, 'loreCategoryDescription', { p0: VERSION_LABELS[version], p1: data.category, p2: data.categoryEntries.length });

  return {
    title: formatWikiTitle(data.category, VERSION_LABELS[version]),
    description,
    alternates: page.alternates,
    openGraph: {
      ...page.openGraph,
      title: formatWikiTitle(data.category),
      description,
    },
  };
}

export default async function LoreCategoryRoutePage({ params }: { params: Promise<LoreCategoryPageParams> }) {
  const { version: rawVersion, category: rawCategory } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await wikiCatalog.getLoreCategoryData(version, rawCategory);
  if (!data) notFound();
  if (!isCanonicalLoreCategory(rawCategory, data.category)) {
    redirect(loreCategoryPath(version, data.category));
  }

  return (
    <LoreCategoryPage
      source={builtinLoreSource(version)}
      category={data.category}
      entries={data.categoryEntries}
    />
  );
}
