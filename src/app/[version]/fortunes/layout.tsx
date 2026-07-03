import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { WikiRouteHeader } from '../../../components/WikiRouteHeader';
import { normalizeVersionKey, VERSION_LABELS } from '../../../config/versions';
import { loadFortuneIndex } from '../../../server/dataset';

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

  const data = await loadFortuneIndex(version);

  return (
    <>
      <WikiRouteHeader version={version} section="fortune" />
      <main className="l-app-shell c-character-detail c-fortune-page" aria-label="气运库">
        <div className="c-character-detail__stage">
          <div className="c-character-detail__reader-panel" style={{ minHeight: 'auto' }}>
            <div className="c-character-detail__hero">
              <div className="c-character-detail__title-stack">
                <div className="c-character-detail__meta-badges" aria-label="页面属性">
                  <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                  <Badge variant="outline">{data.stats.fortuneCount} 条气运</Badge>
                </div>
                <div className="c-character-detail__title-row">
                  <h1 id="fortune-title">气运库</h1>
                </div>
                <p>从开局创造人物脚本中提取的气运预设，按原始池子分类整理。</p>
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

            <div className="c-fortune-page__layout">
              <aside className="c-fortune-directory" aria-label="气运分类目录">
                <div className="c-fortune-directory__inner">
                  <span className="c-fortune-directory__title">分类目录</span>
                  <nav className="c-fortune-directory__nav">
                    {data.categories.map((category) => (
                      <a
                        key={category.id}
                        href={`#fortune-category-${category.id}`}
                        className="c-fortune-directory__link"
                      >
                        <span>{category.label}</span>
                        <span>{category.count}</span>
                      </a>
                    ))}
                  </nav>
                </div>
              </aside>

              <div className="c-fortune-page__content">
                {children}
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
