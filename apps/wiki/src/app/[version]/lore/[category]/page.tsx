import { messages } from '@/app/composition/route-messages';
import { DEFAULT_LOCALE, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/catalog/versioning';
import { LoreCategoryPage } from '@/app/composition/lore/LoreDirectoryPages';
import { isCanonicalLoreCategory, loreCategoryPath } from '@daoyuan/catalog/lore/routes';
import {
  getAllLoreCategoryRouteParams,
  getLoreCategoryData,
} from '@/modules/catalog/lore/query';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

type LoreCategoryPageParams = {
  version: string;
  category: string;
};

export const dynamicParams = false;
export const dynamic = 'force-static';
export const revalidate = false;

export async function generateStaticParams() {
  return getAllLoreCategoryRouteParams();
}

export async function generateMetadata({ params }: { params: Promise<LoreCategoryPageParams> }): Promise<Metadata> {
  const { version: rawVersion, category: rawCategory } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const data = await getLoreCategoryData(version, rawCategory);
  if (!data) return {};

  const url = loreCategoryPath(version, data.category);
  const description = translate(messages, DEFAULT_LOCALE, 'loreCategoryDescription', { p0: VERSION_LABELS[version], p1: data.category, p2: data.categoryEntries.length });

  return {
    title: formatWikiTitle(data.category, VERSION_LABELS[version]),
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: formatWikiTitle(data.category),
      description,
      url,
    },
  };
}

export default async function LoreCategoryRoutePage({ params }: { params: Promise<LoreCategoryPageParams> }) {
  const { version: rawVersion, category: rawCategory } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreCategoryData(version, rawCategory);
  if (!data) notFound();
  if (!isCanonicalLoreCategory(rawCategory, data.category)) {
    redirect(loreCategoryPath(version, data.category));
  }

  return (
    <LoreCategoryPage
      version={version}
      category={data.category}
      entries={data.categoryEntries}
    />
  );
}
