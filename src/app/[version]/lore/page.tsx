import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS, normalizeVersionKey, VERSION_LABELS } from '@/modules/catalog/versioning';
import { LoreIndexPage } from '../../../components/LorePages';
import { loreIndexPath } from '@/modules/catalog/lore/routes';
import { getLoreIndexRouteData } from '../../../server/lore-data';

type LoreIndexPageParams = {
  version: string;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: { params: Promise<LoreIndexPageParams> }): Promise<Metadata> {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const url = loreIndexPath(version);
  return {
    title: `设定集 - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description: `《道渊》${VERSION_LABELS[version]} 版本世界观、势力、地点、功法与叙事机制设定集。`,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: `设定集 - 《道渊》人物小全`,
      description: `浏览《道渊》${VERSION_LABELS[version]} 版本设定集。`,
      url,
    },
  };
}

export default async function LorePage({ params }: { params: Promise<LoreIndexPageParams> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await getLoreIndexRouteData(version);

  return (
    <LoreIndexPage
      version={version}
      groups={data.groups}
    />
  );
}
