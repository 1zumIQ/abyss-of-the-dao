'use client';

import { usePathname } from 'next/navigation';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import type { LoreCategory } from '../domain/lore';
import { decodeLoreRouteSegment, loreCategoryPath, loreEntryPath, loreIndexPath, parseLoreEntrySlug } from '../domain/loreRoute';
import type { LoreCategoryGroup } from '../server/lore-data';
import { IntentPrefetchLink } from './IntentPrefetchLink';

type LoreDirectoryProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
};

export function LoreDirectory({ version, groups }: LoreDirectoryProps) {
  const pathname = usePathname();
  const currentRoute = currentLoreRoute(pathname ?? '');

  return (
    <>
      <aside className="c-character-detail__portrait-panel c-lore-directory c-lore-directory--desktop">
        <div className="c-lore-directory__heading">
          <span>设定目录</span>
          <small>{VERSION_LABELS[version]}</small>
        </div>
        <LoreDirectoryList
          version={version}
          groups={groups}
          currentCategory={currentRoute.category}
          currentEntryId={currentRoute.entryId}
        />
      </aside>
      <details className="c-character-detail__portrait-panel c-lore-directory c-lore-directory--mobile">
        <summary className="c-lore-directory__mobile-summary">
          <span>设定目录</span>
          <small>{currentRoute.category ?? '全部分类'}</small>
        </summary>
        <LoreDirectoryList
          version={version}
          groups={groups}
          currentCategory={currentRoute.category}
          currentEntryId={currentRoute.entryId}
        />
      </details>
    </>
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
      <IntentPrefetchLink
        href={loreIndexPath(version) as import('next').Route}
        className="c-lore-directory__home-link"
        aria-current={!currentCategory ? 'page' : undefined}
      >
        设定集总览
      </IntentPrefetchLink>
      <div className="c-lore-directory__groups">
        {groups.map((group) => {
          const isCurrentCategory = group.category === currentCategory;
          return (
            <section key={group.category} className="c-lore-directory__group">
              <IntentPrefetchLink
                href={loreCategoryPath(version, group.category) as import('next').Route}
                className="c-lore-directory__category-link"
                aria-current={isCurrentCategory && !currentEntryId ? 'page' : undefined}
              >
                <span>{group.category}</span>
                <span className="c-lore-directory__count">{group.count}</span>
              </IntentPrefetchLink>
              <details className="c-lore-directory__entries" open={isCurrentCategory}>
                <summary>词条</summary>
                <ol>
                  {group.entries.map((entry) => (
                    <li key={entry.id}>
                      <a
                        href={loreEntryPath(version, entry)}
                        className="c-lore-directory__entry-link"
                        aria-current={entry.id === currentEntryId ? 'page' : undefined}
                      >
                        {entry.title}
                      </a>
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

function currentLoreRoute(pathname: string): { category?: LoreCategory; entryId?: number } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  const category = rawCategory ? decodeLoreRouteSegment(rawCategory) as LoreCategory : undefined;
  const rawEntry = segments[3];
  const entry = rawEntry ? parseLoreEntrySlug(rawEntry) : null;

  return {
    category,
    entryId: entry?.id,
  };
}
