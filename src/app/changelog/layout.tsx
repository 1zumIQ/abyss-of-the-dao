import { Badge } from '@/components/ui/badge';
import { WikiRouteHeader } from '../../components/WikiRouteHeader';
import {
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
} from '@/modules/catalog/versioning';
import { loadCatalogChangelog } from '@/modules/catalog/data/server';
import type { ChangelogItem } from '@/components/ChangelogTimeline';

const changelogData = loadCatalogChangelog().filter(({ version }) => (
  PUBLISHED_VERSION_KEYS.some((publishedVersion) => publishedVersion === version)
)) as ChangelogItem[];

export default function ChangelogLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal?: React.ReactNode;
}) {
  return (
    <>
      <WikiRouteHeader version={DEFAULT_VERSION_KEY} section="changelog" />
      <main className="l-app-shell c-character-detail c-changelog-page" aria-label="更新日志">
        <div className="c-character-detail__stage">
          <div className="c-character-detail__reader-panel" style={{ minHeight: 'auto' }}>
            <div className="c-character-detail__hero">
              <div className="c-character-detail__title-stack">
                <div className="c-character-detail__meta-badges" aria-label="页面属性">
                  <Badge variant="secondary">WIKI TOOL</Badge>
                  <Badge variant="outline">Changelog</Badge>
                </div>
                <div className="c-character-detail__title-row">
                  <h1 id="changelog-title">版本更新日志</h1>
                </div>
                <p>
                  自动追踪与记录《道渊》多版本人物设定的演更，包含角色的新增、下线、境界或宗门变更、以及原画/头像的更迭。
                </p>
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

            <div className="c-changelog__layout">
              <aside className="c-changelog__sidebar">
                <div className="c-changelog__sidebar-inner">
                  <span className="c-changelog__sidebar-title">版本目录</span>
                  <nav className="c-changelog__nav-list">
                    {changelogData.map((item) => (
                      <a
                        key={item.version}
                        href={`#version-${item.version}`}
                        className="c-changelog__nav-link"
                      >
                        <span className="c-changelog__nav-dot" />
                        <span className="c-changelog__nav-text">{item.label} 版本</span>
                      </a>
                    ))}
                  </nav>
                </div>
              </aside>

              <div className="c-changelog__content">
                {children}
              </div>
            </div>
          </div>
        </div>
      </main>
      {modal}
    </>
  );
}
