import rawChangelogData from '../../gen/changelog.json';
import { Badge } from '@/components/ui/badge';
import { ChangelogTimeline, type ChangelogItem } from '@/components/ChangelogTimeline';
import { IntentPrefetchLink } from '@/components/IntentPrefetchLink';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuLink,
} from '@/components/ui/navigation-menu';
import { DEFAULT_VERSION_KEY } from '../../config/versions';
import { versionPath } from '../../domain/characterRoute';
import { loreIndexPath } from '../../domain/loreRoute';

const changelogData = rawChangelogData as ChangelogItem[];

export const metadata = {
  title: '《道渊》版本更新日志',
  description: '《道渊》人物小全的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

export default function ChangelogPage() {
  return (
    <>
      {/* Top navigation matching character detail page */}
      <header className="c-header">
        <div className="c-header__row c-header__row--nav">
          <div className="c-header__container">
            <span className="c-header__title">《道渊》WIKI</span>
            <NavigationMenu>
              <NavigationMenuList className="gap-2">
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <IntentPrefetchLink
                      href={versionPath(DEFAULT_VERSION_KEY) as import('next').Route}
                      className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    >
                      主页
                    </IntentPrefetchLink>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <IntentPrefetchLink
                      href={versionPath(DEFAULT_VERSION_KEY) as import('next').Route}
                      className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    >
                      人物列表
                    </IntentPrefetchLink>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <IntentPrefetchLink
                      href={loreIndexPath(DEFAULT_VERSION_KEY) as import('next').Route}
                      className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary"
                    >
                      设定集
                    </IntentPrefetchLink>
                  </NavigationMenuLink>
                </NavigationMenuItem>
                <NavigationMenuItem>
                  <NavigationMenuLink asChild>
                    <IntentPrefetchLink
                      href="/changelog"
                      className="px-3 py-1.5 text-sm font-medium transition-colors"
                      style={{ color: 'var(--gold-bright)' }}
                    >
                      Changelog
                    </IntentPrefetchLink>
                  </NavigationMenuLink>
                </NavigationMenuItem>
              </NavigationMenuList>
            </NavigationMenu>
          </div>
        </div>
        <div className="c-header__row c-header__row--breadcrumbs">
          <div className="c-header__container">
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink className="cursor-default hover:text-muted-foreground">
                    WIKI
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>更新日志</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </div>
      </header>

      {/* Main layout matching character detail page container */}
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

            {/* Timeline layout wrapper */}
            <div className="c-changelog__layout">
              {/* Sticky Sidebar directory */}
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

              {/* Main timeline content column */}
              <div className="c-changelog__content">
                <ChangelogTimeline items={changelogData} />
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
