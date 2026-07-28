import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey, VERSION_LABELS } from '@daoyuan/catalog/versioning';
import { LoreCategoryPage } from '@/app/composition/lore/LoreDirectoryPages';
import { markdownPlainTextSummary } from '@daoyuan/catalog/terms/index';
import { isCanonicalLoreCategory, loreCategoryPath } from '@daoyuan/catalog/lore/routes';
import {
  getAllLoreCategoryRouteParams,
  getLoreCategoryData,
} from '@/modules/catalog/lore/query';

type LoreCategoryPageParams = {
  version: string;
  category: string;
};

export const dynamicParams = false;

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
  const description = data.categoryEntries[0]
    ? markdownPlainTextSummary(data.categoryEntries[0].rawText, 120)
    : `${VERSION_LABELS[version]} 版本 ${data.category} 设定词条目录。`;

  return {
    title: `${data.category} - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: `${data.category} - 《道渊》设定集`,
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
