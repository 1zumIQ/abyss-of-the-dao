import Link from 'next/link';
import { Badge } from '@/components/ui/badge';

import { VERSION_LABELS, type VersionKey } from '../config/versions';
import type { LoreCategory, LoreRecord } from '../domain/lore';
import { markdownPlainTextSummary } from '../domain/markdownSummary';
import { loreCategoryPath, loreEntryPath } from '../domain/loreRoute';
import { withLoreSearchQuery } from '../domain/loreSearchRoute';
import type { LoreCategoryGroup, LoreCharacterLink, LoreIndexEntry } from '../server/lore-data';
import { MarkdownSection } from './MarkdownSection';
import { buildCharacterModalTermLinks, buildLoreModalTermLinks } from '../navigation/modalTermLinks';

type LoreIndexPageProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
};

type LoreCategoryPageProps = {
  version: VersionKey;
  category: LoreCategory;
  entries: LoreRecord[];
};

type LoreSearchResultsPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  totalCount: number;
  query: string;
};

type LoreEntryPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  characterLinks: LoreCharacterLink[];
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
};

function LoreSeparator() {
  return (
    <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
      <div className="c-character-detail__separator-line" />
      <span className="c-character-detail__separator-icon">✦</span>
      <div className="c-character-detail__separator-line" />
    </div>
  );
}

type LoreEntryCardEntry = Pick<LoreRecord, 'id' | 'category' | 'title' | 'keys'> & Partial<Pick<LoreRecord, 'rawText'>>;

function LoreEntryCardList({
  version,
  entries,
  label,
  showCategory = false,
  searchQuery = '',
}: {
  version: VersionKey;
  entries: readonly LoreEntryCardEntry[];
  label: string;
  showCategory?: boolean;
  searchQuery?: string;
}) {
  return (
    <div className="c-lore-entry-list" aria-label={label}>
      {entries.map((entry) => (
        <article className="c-lore-entry-card" key={entry.id}>
          <div className="c-lore-entry-card__header">
            <a href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery)} className="c-lore-entry-card__title">
              {entry.title}
            </a>
            <span className="c-lore-entry-card__id">
              {showCategory ? `${entry.category} ` : null}
              #{entry.id}
            </span>
          </div>
          <p>{entry.rawText ? markdownPlainTextSummary(entry.rawText) : `${entry.category} 设定词条`}</p>
          <div className="c-lore-entry-card__keys" aria-label={`${entry.title} 关键词`}>
            {(entry.keys.length ? entry.keys : ['未载']).map((key) => (
              <span key={key}>{key}</span>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

export function LoreIndexPage({ version, groups }: LoreIndexPageProps) {
  const totalEntries = groups.reduce((sum, group) => sum + group.count, 0);

  return (
    <>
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
            <Link href={loreCategoryPath(version, group.category)} prefetch={false} className="c-lore-category-card__title">
              {group.category}
            </Link>
            <p>{group.count} 条词条</p>
            <div className="c-lore-category-card__samples" aria-label={`${group.category} 代表词条`}>
              {group.entries.slice(0, 5).map((entry) => (
                <a key={entry.id} href={loreEntryPath(version, entry)}>
                  {entry.title}
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export function LoreCategoryPage({ version, category, entries }: LoreCategoryPageProps) {
  return (
    <>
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

      <LoreEntryCardList version={version} entries={entries} label={`${category} 词条`} />
    </>
  );
}

export function LoreSearchResultsPage({ version, entries, totalCount, query }: LoreSearchResultsPageProps) {
  const trimmedQuery = query.trim();

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="搜索属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{entries.length} / {totalCount} 条词条</Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-search-title">搜索结果</h1>
          </div>
          <p>{trimmedQuery ? `“${trimmedQuery}”` : '当前'} 匹配的设定词条。</p>
        </div>
      </div>

      <LoreSeparator />

      {entries.length > 0 ? (
        <LoreEntryCardList
          version={version}
          entries={entries}
          label="设定搜索结果"
          showCategory
          searchQuery={query}
        />
      ) : (
        <div className="c-empty-state" role="status">
          <h2>没有匹配的设定</h2>
          <p>换一个关键词继续检索。</p>
        </div>
      )}
    </>
  );
}

export function LoreEntryPage({
  version,
  entries,
  characterLinks,
  entry,
  previousEntry,
  nextEntry,
}: LoreEntryPageProps) {
  const loreLinks = buildLoreModalTermLinks(version, entries);
  const characterMarkdownLinks = buildCharacterModalTermLinks(version, characterLinks);

  return (
    <>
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
        termLinkNavigation="document"
      />

      {(previousEntry || nextEntry) && (
        <div className="c-character-detail__bottom-nav" role="navigation" aria-label="词条导航">
          {previousEntry ? (
            <a
              href={loreEntryPath(version, previousEntry)}
              className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
            >
              <span className="c-character-detail__bottom-nav-label">上一条</span>
              <span className="c-character-detail__bottom-nav-name">{previousEntry.title}</span>
            </a>
          ) : (
            <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
              <span className="c-character-detail__bottom-nav-label">上一条</span>
              <span className="c-character-detail__bottom-nav-name">无</span>
            </div>
          )}
          {nextEntry ? (
            <a
              href={loreEntryPath(version, nextEntry)}
              className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
            >
              <span className="c-character-detail__bottom-nav-label">下一条</span>
              <span className="c-character-detail__bottom-nav-name">{nextEntry.title}</span>
            </a>
          ) : (
            <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
              <span className="c-character-detail__bottom-nav-label">下一条</span>
              <span className="c-character-detail__bottom-nav-name">无</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
