import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { FortuneCountBadge } from '../../../components/FortuneCountBadge';
import { FortuneDirectory } from '../../../components/FortuneDirectory';
import { FortunePageProvider } from '../../../components/FortunePageProvider';
import { WikiRouteHeader } from '../../../components/WikiRouteHeader';
import { getFortuneData } from '@/modules/catalog/fortune/query';
import { normalizeVersionKey, VERSION_LABELS } from '@/modules/catalog/versioning';

export default async function FortuneLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();
  const initialData = await getFortuneData(version);

  return (
    <>
      <WikiRouteHeader version={version} section="fortune" />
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

                {children}
              </section>
            </FortunePageProvider>
          </article>
        </div>
      </main>
    </>
  );
}
