'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';
import { DIRECTORY_TYPE_OPTIONS } from '@daoyuan/registry/ui/DirectoryFilters';

import { X } from 'lucide-react';
import type { PackageListQueryScopeV1 } from '@daoyuan/registry/domain/contracts';
import type { PublicDirectoryQuery } from '@daoyuan/registry/domain/presentation';
import { getWorkshopPackageTagDefinitions } from '@daoyuan/release-presentation/domain/package-tags';
import type { WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';

type FilterQuery = Pick<PublicDirectoryQuery, 'query' | 'type' | 'tag'>;

export type DirectoryFilterControls = Readonly<{
  query: FilterQuery;
  setQuery: (query: string | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
  setTag: (tag: WorkshopPackageTagId | null) => void;
}>;

/** Type, theme or search narrows the directory; scope is a separate display filter. */
export function hasDirectoryFilters({ query, type, tag }: FilterQuery): boolean {
  return query !== null || type !== 'all' || tag !== null;
}

/** Clears type, theme and search together, as the chips' clear-all and the empty state do. */
function clearDirectoryFilters({ setQuery, setType, setTag }: Omit<DirectoryFilterControls, 'query'>): void {
  setQuery(null);
  setType('all');
  setTag(null);
}

/**
 * The empty state's one recovery action. The installed scope, and favorites without filters, return to every
 * work; otherwise active filters are cleared. An empty directory without filters has nothing to recover.
 */
export function useDirectoryEmptyAction({ filters, scope, installedScope, onScopeChange, onInstalledScopeChange }: Readonly<{
  filters: DirectoryFilterControls;
  scope: 'all' | 'installed' | 'favorited';
  installedScope: 'all' | 'updatable';
  onScopeChange: (scope: 'all') => void;
  onInstalledScopeChange: (scope: 'all') => void;
}>): Readonly<{ label: string; onAction: () => void }> | undefined {
  const t = useTranslations(registryMessages);
  const filtersActive = hasDirectoryFilters(filters.query);
  if (scope === 'installed' || (scope === 'favorited' && !filtersActive)) {
    return {
      label: t("browse_all_works"),
      onAction: () => {
        onScopeChange('all');
        if (installedScope !== 'all') onInstalledScopeChange('all');
      },
    };
  }
  return filtersActive
    ? { label: t("clear_filter_selection"), onAction: () => clearDirectoryFilters(filters) }
    : undefined;
}

/**
 * One removable chip per active type, theme or search filter, followed by clear-all. Renders nothing while no
 * filter is active.
 */
export function DirectoryFilterChips(controls: DirectoryFilterControls) {
  const { query, setQuery, setType, setTag } = controls;
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const chips: { key: string; label: string; remove: () => void }[] = [];
  const typeOption = DIRECTORY_TYPE_OPTIONS.find(({ value }) => value === query.type);
  if (query.type !== 'all' && typeOption) {
    chips.push({ key: 'type', label: t(typeOption.label), remove: () => setType('all') });
  }
  const tagLabel = query.tag === null ? undefined
    : getWorkshopPackageTagDefinitions(locale).find(({ id }) => id === query.tag)?.label;
  if (tagLabel !== undefined) chips.push({ key: 'tag', label: tagLabel, remove: () => setTag(null) });
  if (query.query !== null) {
    chips.push({ key: 'query', label: t("quoted_search_query", { value1: query.query }), remove: () => setQuery(null) });
  }
  if (chips.length === 0) return null;
  return (
    <div className="c-directory-chips" role="group" aria-label={t("active_filters")}>
      <span className="c-directory-chips__label" aria-hidden="true">{t("filter_chips_label")}</span>
      {chips.map(({ key, label, remove }) => (
        <button key={key} type="button" className="c-directory-chip"
          aria-label={t("remove_filter_value", { value1: label })} onClick={remove}>
          {label}<X aria-hidden="true" />
        </button>
      ))}
      <button type="button" className="c-directory-chips__reset" onClick={() => clearDirectoryFilters(controls)}>
        {t("clear_all_filters")}
      </button>
    </div>
  );
}
