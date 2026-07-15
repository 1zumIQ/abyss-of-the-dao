import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey, VERSION_LABELS } from '@/modules/catalog/versioning';
import { LoreCategoryPage } from '../../../../components/LorePages';
import { markdownPlainTextSummary } from '@/shared/lib';
import { isCanonicalLoreCategory, loreCategoryPath } from '@/modules/catalog/lore/routes';
import { getAllLoreCategoryRouteParams } from '@/modules/catalog/lore/query';
import { getLoreCategoryRouteData } from '../../../../server/lore-data';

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

  const data = await getLoreCategoryRouteData(version, rawCategory);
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

  const data = await getLoreCategoryRouteData(version, rawCategory);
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
