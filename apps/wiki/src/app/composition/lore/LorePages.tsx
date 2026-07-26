import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';

import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterLinkEntry } from '@daoyuan/catalog/character/domain';
import type {
  LoreCategory,
  LoreCategoryGroup,
  LoreIndexEntry,
  LoreRecord,
} from '@daoyuan/catalog/lore/domain';
import { markdownPlainTextSummary } from '@daoyuan/catalog/terms/index';
import {
  loreCategoryPath,
  loreEntryPath,
  withLoreSearchQuery,
} from '@daoyuan/catalog/lore/routes';
import { MarkdownSection } from '@/modules/catalog/terms/ui';
import { CatalogResultsState, IntentPrefetchLink } from '@/shared/ui';
import { buildCharacterTermLinks, buildLoreTermLinks } from '@daoyuan/catalog/terms/domain';
import { LoreEntryBottomNavigation } from '@/modules/catalog/lore/ui';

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
  state: 'loading' | 'error' | 'ready';
  errorRecoverable: boolean;
  isRetrying: boolean;
  onRetry: () => void;
};

type LoreEntryPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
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
            <a
              href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery)}
              className="c-lore-entry-card__title"
            >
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
            <IntentPrefetchLink
              href={loreCategoryPath(version, group.category) as Route}
              className="c-lore-category-card__title"
            >
              {group.category}
            </IntentPrefetchLink>
            <p>{group.count} 条词条</p>
            <div className="c-lore-category-card__samples" aria-label={`${group.category} 代表词条`}>
              {group.entries.slice(0, 5).map((entry) => (
                <a
                  key={entry.id}
                  href={loreEntryPath(version, entry)}
                >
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

export function LoreSearchResultsPage({
  version,
  entries,
  totalCount,
  query,
  state,
  errorRecoverable,
  isRetrying,
  onRetry,
}: LoreSearchResultsPageProps) {
  const trimmedQuery = query.trim();
  const resultCountLabel = state === 'loading'
    ? '全文索引加载中'
    : state === 'error'
      ? '搜索暂不可用'
      : `${entries.length} / ${totalCount} 条词条`;

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__meta-badges" aria-label="搜索属性">
            <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
            <Badge variant="outline">{resultCountLabel}</Badge>
          </div>
          <div className="c-character-detail__title-row">
            <h1 id="lore-search-title">搜索结果</h1>
          </div>
          <p>{trimmedQuery ? `“${trimmedQuery}”` : '当前'} 匹配的设定词条。</p>
        </div>
      </div>

      <LoreSeparator />

      {state === 'loading' ? (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          ariaLive="polite"
          titleId="lore-search-loading-title"
          title="正在加载全文索引"
          description="搜索结果会在全文索引加载完成后一次显示。"
        />
      ) : state === 'error' ? (
        <CatalogResultsState
          className="c-empty-state"
          role="alert"
          ariaLive="polite"
          titleId="lore-search-error-title"
          title="全文搜索暂不可用"
          description={errorRecoverable
            ? '设定目录仍可浏览，请重新加载搜索数据。'
            : '搜索数据与当前页面不一致，请刷新页面后再试。'}
          action={errorRecoverable ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRetrying}
              onClick={onRetry}
            >
              {isRetrying ? '正在重试…' : '重新加载'}
            </Button>
          ) : null}
        />
      ) : entries.length > 0 ? (
        <LoreEntryCardList
          version={version}
          entries={entries}
          label="设定搜索结果"
          showCategory
          searchQuery={query}
        />
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="lore-search-empty-title"
          title="没有匹配的设定"
          description="换一个关键词继续检索。"
        />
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
  const loreLinks = buildLoreTermLinks(version, entries);
  const characterMarkdownLinks = buildCharacterTermLinks(version, characterLinks);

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

      <LoreEntryBottomNavigation
        version={version}
        entry={entry}
        previousEntry={previousEntry}
        nextEntry={nextEntry}
      />
    </>
  );
}
