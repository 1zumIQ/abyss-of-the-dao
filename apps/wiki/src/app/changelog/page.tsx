import { Badge } from '@daoyuan/ui/badge';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { getChangelogNavigationItems, getPublishedChangelog } from '@/modules/catalog/changelog/server';
import { ChangelogTimeline } from '@/modules/catalog/changelog/ui';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';

const changelogNavigationItems = getChangelogNavigationItems();

export const metadata = {
  title: formatWikiTitle('版本更新日志'),
  description: '《道渊》WIKI 的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

export const dynamic = 'force-static';
export const revalidate = false;

// The changelog page owns its full shell (header, app-shell main, version
// sidebar) instead of delegating it to a segment layout: when a root-level
// `/modal/**` navigation preserves this page as the modal background, only the
// page leaf is guaranteed to survive — a segment layout above it can be
// dropped by the client router, stripping the shell from the background.
export default function ChangelogPage() {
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
              <aside className="c-changelog__sidebar c-scroll-region">
                <div className="c-changelog__sidebar-inner">
                  <span className="c-changelog__sidebar-title">版本目录</span>
                  <nav className="c-changelog__nav-list">
                    {changelogNavigationItems.map((item) => (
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
                <ChangelogTimeline items={getPublishedChangelog()} />
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
