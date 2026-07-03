import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FortuneGallery } from '../../../components/FortuneGallery';
import { CONCRETE_VERSION_KEYS, normalizeVersionKey, VERSION_LABELS } from '../../../config/versions';
import { fortuneIndexPath } from '../../../domain/fortuneRoute';
import { loadFortuneIndex } from '../../../server/dataset';

type FortunePageParams = {
  version: string;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return CONCRETE_VERSION_KEYS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: { params: Promise<FortunePageParams> }): Promise<Metadata> {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const url = fortuneIndexPath(version);
  return {
    title: `气运库 - ${VERSION_LABELS[version]} - 《道渊》人物小全`,
    description: `《道渊》${VERSION_LABELS[version]} 版本开局气运预设库。`,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: `气运库 - 《道渊》人物小全`,
      description: `浏览《道渊》${VERSION_LABELS[version]} 版本气运预设库。`,
      url,
    },
  };
}

export default async function FortunePage({ params }: { params: Promise<FortunePageParams> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const data = await loadFortuneIndex(version);

  return <FortuneGallery data={data} />;
}
