import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Badge } from '@daoyuan/ui/badge';
import { FortuneGalleryComposition } from '@/app/composition/FortuneGalleryComposition';
import {
  FortuneCountBadge,
  FortuneDirectory,
  FortunePageProvider,
} from '@/modules/catalog/fortune/ui';
import { getFortuneSummaryData } from '@/modules/catalog/fortune/query';
import { PUBLISHED_VERSION_KEYS, normalizeVersionKey, VERSION_LABELS } from '@daoyuan/catalog/versioning';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

type FortunePageParams = {
  version: string;
};

export const dynamicParams = false;
export const dynamic = 'force-static';
export const revalidate = false;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: { params: Promise<FortunePageParams> }): Promise<Metadata> {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const url = fortuneIndexPath(version);
  return {
    title: formatWikiTitle('气运库', VERSION_LABELS[version]),
    description: `《道渊》${VERSION_LABELS[version]} 版本开局气运预设库。`,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: formatWikiTitle('气运库'),
      description: `浏览《道渊》${VERSION_LABELS[version]} 版本气运预设库。`,
      url,
    },
  };
}

export default async function FortunePage({ params }: { params: Promise<FortunePageParams> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();
  const initialData = await getFortuneSummaryData(version);

  return (
    <main className="l-app-shell c-character-detail c-fortune-page" aria-label="气运库">
      <div className="c-character-detail__stage">
        <article className="c-character-detail__shell c-fortune-page__shell">
          <FortunePageProvider key={version} version={version} initialData={initialData}>
            <FortuneDirectory />
            <section className="c-character-detail__reader-panel c-fortune-page__reader" aria-labelledby="fortune-title">
              <div className="c-character-detail__hero">
                <div className="c-character-detail__title-stack">
                  <div className="c-character-detail__meta-badges" aria-label="页面属性">
                    <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                    <FortuneCountBadge />
                  </div>
                  <div className="c-character-detail__title-row">
                    <h1 id="fortune-title">气运库</h1>
                  </div>
                  <p className="c-fortune-page__intro">从开局创造人物脚本中提取的气运预设，按原始池子分类整理。</p>
                </div>
              </div>

              <div
                className="c-character-detail__separator"
                role="separator"
                aria-orientation="horizontal"
              >
                <div className="c-character-detail__separator-line" />
                <span className="c-character-detail__separator-icon">✦</span>
                <div className="c-character-detail__separator-line" />
              </div>

              <FortuneGalleryComposition />
            </section>
          </FortunePageProvider>
        </article>
      </div>
    </main>
  );
}
