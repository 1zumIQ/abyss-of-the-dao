import { Fragment } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';

import { VERSION_LABELS, type VersionKey } from '../config/versions';
import type { LoreCategory, LoreRecord } from '../domain/lore';
import { markdownPlainTextSummary } from '../domain/markdownSummary';
import { characterPath, versionPath } from '../domain/characterRoute';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '../domain/loreRoute';
import type { LoreCategoryGroup, LoreCharacterLink, LoreIndexEntry } from '../server/lore-data';
import { MarkdownSection, type MarkdownTermLink } from './CharacterDetailContent';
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

type LorePageShellProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  currentCategory?: LoreCategory;
  currentEntryId?: number;
  breadcrumbs: Array<{ label: string; href?: string }>;
  children: React.ReactNode;
};

type LoreIndexPageProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
};

type LoreCategoryPageProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  category: LoreCategory;
  entries: LoreRecord[];
};

type LoreEntryPageProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  entries: LoreIndexEntry[];
  characterLinks: LoreCharacterLink[];
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
};

function buildLoreMarkdownLinks(version: VersionKey, entries: readonly LoreIndexEntry[]): MarkdownTermLink[] {
  return entries.map((entry) => ({
    terms: [entry.title, ...entry.keys].filter(Boolean),
    href: loreEntryPath(version, entry),
  }));
}

function buildCharacterMarkdownLinks(version: VersionKey, characters: readonly LoreCharacterLink[]): MarkdownTermLink[] {
  return characters.map((character) => ({
    terms: [character.name, ...character.aliases].filter(Boolean),
    href: characterPath(version, character.name),
  }));
}

function WikiHeader({
  version,
  breadcrumbs,
}: {
  version: VersionKey;
  breadcrumbs: LorePageShellProps['breadcrumbs'];
}) {
  return (
    <header className="c-header">
      <div className="c-header__row c-header__row--nav">
        <div className="c-header__container">
          <span className="c-header__title">《道渊》WIKI</span>
          <NavigationMenu>
            <NavigationMenuList className="gap-2">
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link href={versionPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                    主页
                  </Link>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link href={versionPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                    人物列表
                  </Link>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link href={loreIndexPath(version)} className="px-3 py-1.5 text-sm font-medium transition-colors" style={{ color: 'var(--gold-bright)' }}>
                    设定集
                  </Link>
                </NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link href="/changelog" className="px-3 py-1.5 text-sm font-medium transition-colors hover:text-primary">
                    Changelog
                  </Link>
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
                <BreadcrumbLink className="cursor-default hover:text-muted-foreground">WIKI</BreadcrumbLink>
              </BreadcrumbItem>
              {breadcrumbs.map((item) => (
                <Fragment key={`${item.href ?? 'current'}-${item.label}`}>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                  {item.href ? (
                    <BreadcrumbLink asChild>
                      <Link href={item.href as import('next').Route}>{item.label}</Link>
                    </BreadcrumbLink>
                  ) : (
                      <BreadcrumbPage>{item.label}</BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                </Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </div>
    </header>
  );
}

function LoreDirectoryList({
  version,
  groups,
  currentCategory,
  currentEntryId,
}: {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  currentCategory?: LoreCategory;
  currentEntryId?: number;
}) {
  return (
    <nav className="c-lore-directory__nav" aria-label="设定目录">
      <Link
        href={loreIndexPath(version)}
        className="c-lore-directory__home-link"
        aria-current={!currentCategory ? 'page' : undefined}
      >
        设定集总览
      </Link>
      <div className="c-lore-directory__groups">
        {groups.map((group) => {
          const isCurrentCategory = group.category === currentCategory;
          return (
            <section key={group.category} className="c-lore-directory__group">
              <Link
                href={loreCategoryPath(version, group.category)}
                className="c-lore-directory__category-link"
                aria-current={isCurrentCategory && !currentEntryId ? 'page' : undefined}
              >
                <span>{group.category}</span>
                <span className="c-lore-directory__count">{group.count}</span>
              </Link>
              <details className="c-lore-directory__entries" open={isCurrentCategory}>
                <summary>词条</summary>
                <ol>
                  {group.entries.map((entry) => (
                    <li key={entry.id}>
                      <Link
                        href={loreEntryPath(version, entry)}
                        className="c-lore-directory__entry-link"
                        aria-current={entry.id === currentEntryId ? 'page' : undefined}
                      >
                        {entry.title}
                      </Link>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          );
        })}
      </div>
    </nav>
  );
}

function LoreDirectory(props: {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  currentCategory?: LoreCategory;
  currentEntryId?: number;
}) {
  return (
    <>
      <aside className="c-character-detail__portrait-panel c-lore-directory c-lore-directory--desktop">
        <div className="c-lore-directory__heading">
          <span>设定目录</span>
          <small>{VERSION_LABELS[props.version]}</small>
        </div>
        <LoreDirectoryList {...props} />
      </aside>
      <details className="c-character-detail__portrait-panel c-lore-directory c-lore-directory--mobile">
        <summary className="c-lore-directory__mobile-summary">
          <span>设定目录</span>
          <small>{props.currentCategory ?? '全部分类'}</small>
        </summary>
        <LoreDirectoryList {...props} />
      </details>
    </>
  );
}

function LorePageShell({
  version,
  groups,
  currentCategory,
  currentEntryId,
  breadcrumbs,
  children,
}: LorePageShellProps) {
  return (
    <>
      <WikiHeader version={version} breadcrumbs={breadcrumbs} />
      <main className="l-app-shell c-character-detail c-lore-page" aria-label="设定集">
        <div className="c-character-detail__stage">
          <article className="c-character-detail__shell c-lore-page__shell">
            <LoreDirectory
              version={version}
              groups={groups}
              currentCategory={currentCategory}
              currentEntryId={currentEntryId}
            />
            <section className="c-character-detail__reader-panel c-lore-page__reader">
              {children}
            </section>
          </article>
        </div>
      </main>
    </>
  );
}

function LoreSeparator() {
  return (
    <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
      <div className="c-character-detail__separator-line" />
      <span className="c-character-detail__separator-icon">✦</span>
      <div className="c-character-detail__separator-line" />
    </div>
  );
}

export function LoreIndexPage({ version, groups }: LoreIndexPageProps) {
  const totalEntries = groups.reduce((sum, group) => sum + group.count, 0);

  return (
    <LorePageShell
      version={version}
      groups={groups}
      breadcrumbs={[{ label: '设定集' }]}
    >
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="页面属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{totalEntries} 条词条</Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-title">设定集</h1>
          </div>
          <p className="c-lore-page__intro">翻阅《道渊》的世界脉络、势力版图、地点传闻、功法规则与叙事线索。</p>
        </div>
      </div>

      <LoreSeparator />

      <div className="c-lore-category-grid" aria-label="设定分类">
        {groups.map((group) => (
          <article className="c-lore-category-card" key={group.category}>
            <Link href={loreCategoryPath(version, group.category)} className="c-lore-category-card__title">
              {group.category}
            </Link>
            <p>{group.count} 条词条</p>
            <div className="c-lore-category-card__samples" aria-label={`${group.category} 代表词条`}>
              {group.entries.slice(0, 5).map((entry) => (
                <Link key={entry.id} href={loreEntryPath(version, entry)}>
                  {entry.title}
                </Link>
              ))}
            </div>
          </article>
        ))}
      </div>
    </LorePageShell>
  );
}

export function LoreCategoryPage({ version, groups, category, entries }: LoreCategoryPageProps) {
  return (
    <LorePageShell
      version={version}
      groups={groups}
      currentCategory={category}
      breadcrumbs={[
        { label: '设定集', href: loreIndexPath(version) },
        { label: category },
      ]}
    >
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="分类属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{entries.length} 条词条</Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-category-title">{category}</h1>
          </div>
          <p>当前分类下的设定词条目录与摘要。</p>
        </div>
      </div>

      <LoreSeparator />

      <div className="c-lore-entry-list" aria-label={`${category} 词条`}>
        {entries.map((entry) => (
          <article className="c-lore-entry-card" key={entry.id}>
            <div className="c-lore-entry-card__header">
              <Link href={loreEntryPath(version, entry)} className="c-lore-entry-card__title">
                {entry.title}
              </Link>
              <span className="c-lore-entry-card__id">#{entry.id}</span>
            </div>
            <p>{markdownPlainTextSummary(entry.rawText)}</p>
            <div className="c-lore-entry-card__keys" aria-label={`${entry.title} 关键词`}>
              {(entry.keys.length ? entry.keys : ['未载']).map((key) => (
                <span key={key}>{key}</span>
              ))}
            </div>
          </article>
        ))}
      </div>
    </LorePageShell>
  );
}

export function LoreEntryPage({
  version,
  groups,
  entries,
  characterLinks,
  entry,
  previousEntry,
  nextEntry,
}: LoreEntryPageProps) {
  const loreLinks = buildLoreMarkdownLinks(version, entries);
  const characterMarkdownLinks = buildCharacterMarkdownLinks(version, characterLinks);

  return (
    <LorePageShell
      version={version}
      groups={groups}
      currentCategory={entry.category}
      currentEntryId={entry.id}
      breadcrumbs={[
        { label: '设定集', href: loreIndexPath(version) },
        { label: entry.category, href: loreCategoryPath(version, entry.category) },
        { label: entry.title },
      ]}
    >
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="词条属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{entry.category}</Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-entry-title">{entry.title}</h1>
          </div>
          <p>《道渊》设定词条</p>
        </div>
      </div>

      <dl className="c-info-grid c-lore-info-grid">
        <div>
          <dt>分类</dt>
          <dd>{entry.category}</dd>
        </div>
        <div>
          <dt>版本</dt>
          <dd>{VERSION_LABELS[version]}</dd>
        </div>
        <div>
          <dt>词条 ID</dt>
          <dd>#{entry.id}</dd>
        </div>
        <div className="c-info-grid__alias">
          <dt>关键词</dt>
          <dd>{entry.keys.length ? entry.keys.join('、') : '未载'}</dd>
        </div>
      </dl>

      <LoreSeparator />

      <MarkdownSection
        value={entry.rawText}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={characterMarkdownLinks}
        loreLinks={loreLinks}
        excludeLoreTerms={[entry.title, ...entry.keys]}
      />

      {(previousEntry || nextEntry) && (
        <div className="c-character-detail__bottom-nav" role="navigation" aria-label="词条导航">
          {previousEntry ? (
            <Link
              href={loreEntryPath(version, previousEntry)}
              className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
            >
              <span className="c-character-detail__bottom-nav-label">上一条</span>
              <span className="c-character-detail__bottom-nav-name">{previousEntry.title}</span>
            </Link>
          ) : (
            <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
              <span className="c-character-detail__bottom-nav-label">上一条</span>
              <span className="c-character-detail__bottom-nav-name">无</span>
            </div>
          )}
          {nextEntry ? (
            <Link
              href={loreEntryPath(version, nextEntry)}
              className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
            >
              <span className="c-character-detail__bottom-nav-label">下一条</span>
              <span className="c-character-detail__bottom-nav-name">{nextEntry.title}</span>
            </Link>
          ) : (
            <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
              <span className="c-character-detail__bottom-nav-label">下一条</span>
              <span className="c-character-detail__bottom-nav-name">无</span>
            </div>
          )}
        </div>
      )}
    </LorePageShell>
  );
}
