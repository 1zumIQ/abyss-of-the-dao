import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  VERSION_LABELS,
} from '@daoyuan/catalog/versioning';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreIndexRouteContent } from '@/app/composition/lore/LoreIndexRouteContent';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

type LoreIndexPageParams = {
  version: string;
};

export const dynamicParams = false;
export const dynamic = 'force-static';
export const revalidate = false;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: { params: Promise<LoreIndexPageParams> }): Promise<Metadata> {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const url = loreIndexPath(version);
  return {
    title: formatWikiTitle('设定集', VERSION_LABELS[version]),
    description: `《道渊》${VERSION_LABELS[version]} 版本世界观、势力、地点、功法与叙事机制设定集。`,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: formatWikiTitle('设定集'),
      description: `浏览《道渊》${VERSION_LABELS[version]} 版本设定集。`,
      url,
    },
  };
}

export default async function LorePage({ params }: { params: Promise<LoreIndexPageParams> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <Suspense fallback={<CatalogShellLoadingState section="lore" />}>
      <LoreIndexRouteContent version={version} />
    </Suspense>
  );
}
