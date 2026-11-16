'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import {
  BookOpen,
  ChevronRight,
  CircleAlert,
  CircleSlash,
  Gift,
  Layers,
  Layers3,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Search,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import type {
  ConfigurationItemStatusV1,
  ConfigurationCategoriesV1,
  ConfigurationCategoryIdV1,
  ConfigurationCategoryV1,
  ConfigurationSearchHitV1,
  ConfigurationSearchResultV1,
  ConfigurationSearchScopeV1,
} from '@daoyuan/previewer/view-model';

import type { ConfigurationTranslator } from './configuration-text';
import styles from './configuration.module.css';

const CATEGORY_ICONS: Readonly<Record<ConfigurationCategoryIdV1, LucideIcon>> = {
  action: CircleAlert,
  changed: SlidersHorizontal,
  inactive: CircleSlash,
  core: Layers,
  dlc: Gift,
  mod: Package,
  component: Puzzle,
  publisher: Users,
  requirement: Layers3,
};

const HIT_ICONS: Readonly<Record<ConfigurationSearchScopeV1, LucideIcon>> = {
  item: Package,
  group: Layers3,
  entry: BookOpen,
};

function categoryTone(id: ConfigurationCategoryIdV1): 'danger' | 'gold' | undefined {
  if (id === 'action') return 'danger';
  if (id === 'changed') return 'gold';
  return undefined;
}

function barLabel(category: ConfigurationCategoryV1, t: ConfigurationTranslator): string {
  return category.bar ? t('rail.bar', category.bar) : '';
}

function CategoryButton({
  category,
  open,
  onOpen,
}: Readonly<{ category: ConfigurationCategoryV1; open: boolean; onOpen(id: ConfigurationCategoryIdV1): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const Icon = CATEGORY_ICONS[category.id];
  const total = category.bar ? Object.values(category.bar).reduce((sum, value) => sum + value, 0) : 0;
  return (
    <button
      aria-expanded={open}
      aria-label={t('rail.categoryLabel', { label: t(`category.${category.id}`), count: category.count })}
      className={styles.category}
      onClick={() => onOpen(category.id)}
      type="button"
    >
      <Icon aria-hidden="true" className={styles.category__icon} />
      <span className={styles.category__label}>{t(`category.${category.id}`)}</span>
      <span className={styles.category__count} data-tone={categoryTone(category.id)}>{category.count}</span>
      <ChevronRight aria-hidden="true" className={styles.category__chevron} />
      {category.bar && total > 0 ? (
        <span aria-label={barLabel(category, t)} className={styles.bar} role="img">
          {(['ok', 'changed', 'action', 'warning', 'inactive'] as const).map((status) => (
            category.bar![status] > 0
              ? <i data-status={status} key={status} style={{ width: `${(category.bar![status] / total) * 100}%` }} />
              : null
          ))}
        </span>
      ) : null}
    </button>
  );
}

interface ConfigurationSearchFieldProps {
  query: string;
  open: boolean;
  activeDescendant: string | null;
  onQueryChange(query: string): void;
  onOpen(): void;
  onClose(): void;
  onKeyDown(event: KeyboardEvent<HTMLInputElement>): void;
  inputRef?: Ref<HTMLInputElement>;
}

export function ConfigurationSearchField({
  query,
  open,
  activeDescendant,
  onQueryChange,
  onOpen,
  onClose,
  onKeyDown,
  inputRef,
}: ConfigurationSearchFieldProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  return (
    <InputGroup className={styles.searchField} data-open={open}>
      <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
      <InputGroupInput
        aria-activedescendant={open && activeDescendant ? activeDescendant : undefined}
        aria-autocomplete="list"
        aria-controls="configuration-search-results"
        aria-expanded={open}
        aria-label={t('search.label')}
        onBlur={onClose}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        onFocus={onOpen}
        onKeyDown={onKeyDown}
        placeholder={t('search.placeholder')}
        ref={inputRef}
        role="combobox"
        type="search"
        value={query}
      />
      <InputGroupAddon align="inline-end"><kbd className={styles.kbd}>/</kbd></InputGroupAddon>
    </InputGroup>
  );
}

export type ConfigurationSearchScopeFilter = 'all' | ConfigurationSearchScopeV1;

export function configurationVisibleHits(
  result: ConfigurationSearchResultV1,
  scope: ConfigurationSearchScopeFilter,
): readonly ConfigurationSearchHitV1[] {
  return (['item', 'group', 'entry'] as const)
    .filter((candidate) => scope === 'all' || scope === candidate)
    .flatMap((candidate) => result.hits[candidate]);
}

export function configurationHitId(hit: ConfigurationSearchHitV1): string {
  return `configuration-hit-${hit.scope}-${hit.targetId}-${hit.entryId ?? ''}`.replace(/[^\w-]/gu, '_');
}

function Highlighted({ hit }: Readonly<{ hit: ConfigurationSearchHitV1 }>) {
  if (!hit.match) return <>{hit.title}</>;
  return (
    <>
      {hit.title.slice(0, hit.match.start)}
      <mark>{hit.title.slice(hit.match.start, hit.match.end)}</mark>
      {hit.title.slice(hit.match.end)}
    </>
  );
}

export function ConfigurationSearchResults({
  result,
  scope,
  activeIndex,
  describe,
  onScopeChange,
  onPick,
  variant = 'desktop',
}: Readonly<{
  result: ConfigurationSearchResultV1;
  scope: ConfigurationSearchScopeFilter;
  activeIndex: number;
  /** End label and sub line for one hit, and the status a phone row leads with. */
  describe(hit: ConfigurationSearchHitV1): Readonly<{ end: string; sub: ReactNode; status?: ConfigurationItemStatusV1 }>;
  onScopeChange(scope: ConfigurationSearchScopeFilter): void;
  onPick(hit: ConfigurationSearchHitV1): void;
  /** A phone's rows lead with the item's status dot; entry rows lead with nothing. */
  variant?: 'desktop' | 'phone';
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const total = result.totals.item + result.totals.group + result.totals.entry;
  const visible = configurationVisibleHits(result, scope);
  let index = -1;
  return (
    <div className={styles.results} data-variant={variant}>
      <div aria-label={t('search.scope')} className={cn('c-segmented', styles.results__scope)} role="group">
        {(['all', 'item', 'group', 'entry'] as const).map((candidate) => (
          <button
            aria-pressed={scope === candidate}
            className="c-segmented__item"
            key={candidate}
            onClick={() => onScopeChange(candidate)}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            {t(`search.scope.${candidate}`)}{' '}
            <b>{candidate === 'all' ? total : result.totals[candidate]}</b>
          </button>
        ))}
      </div>
      <div aria-label={t('search.results')} className={styles.results__body} id="configuration-search-results" role="listbox">
        {visible.length === 0 ? (
          <p className={styles.results__none}>{t('search.none', { query: result.query })}</p>
        ) : (['item', 'group', 'entry'] as const).map((candidate) => {
          if (scope !== 'all' && scope !== candidate) return null;
          const hits = result.hits[candidate];
          if (hits.length === 0) return null;
          const Icon = HIT_ICONS[candidate];
          return (
            <div aria-label={t(`search.scope.${candidate}`)} key={candidate} role="group">
              <div aria-hidden="true" className={styles.groupLabel}>
                <span>{t(`search.scope.${candidate}`)}</span><span>{result.totals[candidate]}</span>
              </div>
              {hits.map((hit) => {
                index += 1;
                const described = describe(hit);
                return (
                  <div
                    aria-selected={index === activeIndex}
                    className={styles.hit}
                    data-active={index === activeIndex || undefined}
                    id={configurationHitId(hit)}
                    key={configurationHitId(hit)}
                    onClick={() => onPick(hit)}
                    onMouseDown={(event) => event.preventDefault()}
                    role="option"
                  >
                    {variant === 'phone' ? (
                      candidate === 'entry' ? <span aria-hidden="true" /> : (
                        <span aria-hidden="true" className={styles.dot} data-tone={described.status ?? 'ok'} />
                      )
                    ) : <Icon aria-hidden="true" className={styles.hit__icon} />}
                    <span className={styles.hit__name}><Highlighted hit={hit} /></span>
                    <span className={styles.hit__end}>{described.end}</span>
                    <span className={styles.hit__sub}>{described.sub}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
        {result.totals.entry === 0 && result.query.trim().length > 0 ? (
          <p className={styles.results__note}>{t('search.entriesGap')}</p>
        ) : null}
      </div>
      <div aria-hidden="true" className={styles.results__foot}>
        <span><kbd className={styles.kbd}>↑↓</kbd>{t('search.move')}</span>
        <span><kbd className={styles.kbd}>Enter</kbd>{t('search.focus')}</span>
        <span><kbd className={styles.kbd}>Esc</kbd>{t('search.close')}</span>
      </div>
    </div>
  );
}

/** The Browse rail's id: the top bar's leading toggle controls it. */
export const CONFIGURATION_BROWSE_SIDEBAR_ID = 'configuration-browse-sidebar';

interface ConfigurationBrowseRailProps {
  categories: ConfigurationCategoriesV1 | null;
  itemCount: number;
  expanded: boolean;
  openCategoryId: ConfigurationCategoryIdV1 | null;
  /** The rail's own collapse control, only where no top bar toggle owns the rail (outside the Workshop shell). */
  onToggle?: () => void;
  onOpenCategory(id: ConfigurationCategoryIdV1): void;
  onSearch(): void;
  /** The search field, drawn when the rail is expanded. */
  searchField: ReactNode;
  /** Where the card comes from, which words the empty rail. */
  surface?: 'file' | 'tavern';
}

/** Search first, then categories only: no item lists here. A category opens its own list over the graph. */
export function ConfigurationBrowseRail({
  categories,
  itemCount,
  expanded,
  openCategoryId,
  onToggle,
  onOpenCategory,
  onSearch,
  searchField,
  surface = 'file',
}: ConfigurationBrowseRailProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  const groups = categories ? [
    ['rail.group.needsYou', categories.needsYou],
    ['rail.group.byType', categories.byType],
    ['rail.group.groupedBy', categories.groupedBy],
  ] as const : [];
  if (!expanded) {
    return (
      <aside aria-label={t('rail.title')} className={cn(styles.panel, styles.rail)} data-expanded="false" id={CONFIGURATION_BROWSE_SIDEBAR_ID}>
        <div className={styles.mini}>
          {onToggle ? (
            <Button aria-controls={CONFIGURATION_BROWSE_SIDEBAR_ID} aria-expanded={false} aria-label={t('rail.expand')} onClick={onToggle} size="icon" title={t('rail.expand')} type="button" variant="ghost">
              <PanelLeftOpen aria-hidden="true" />
            </Button>
          ) : null}
          {categories ? (
            <>
              <Button aria-label={`${t('search.label')} (/)`} onClick={onSearch} size="icon" type="button" variant="ghost">
                <Search aria-hidden="true" />
              </Button>
              {groups.map(([groupKey, list]) => (
                <div className={styles.mini__group} key={groupKey}>
                  {list.map((category) => {
                    const Icon = CATEGORY_ICONS[category.id];
                    return (
                      <button
                        aria-expanded={openCategoryId === category.id}
                        aria-label={t('rail.categoryLabel', { label: t(`category.${category.id}`), count: category.count })}
                        className={styles.mini__category}
                        key={category.id}
                        onClick={() => onOpenCategory(category.id)}
                        title={t(`category.${category.id}`)}
                        type="button"
                      >
                        <Icon aria-hidden="true" />
                        <span className={styles.mini__count} data-tone={categoryTone(category.id) ?? 'muted'}>{category.count}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          ) : null}
        </div>
      </aside>
    );
  }
  return (
    <aside aria-label={t('rail.title')} className={cn(styles.panel, styles.rail)} data-expanded="true" id={CONFIGURATION_BROWSE_SIDEBAR_ID}>
      <div className={styles.head}>
        <h2 className={styles.head__title}>{t('rail.title')}</h2>
        {categories ? <span className={styles.head__meta}>{t('rail.items', { count: itemCount })}</span> : null}
        {onToggle ? (
          <>
            <span className={styles.spacer} />
            <Button aria-controls={CONFIGURATION_BROWSE_SIDEBAR_ID} aria-expanded aria-label={t('rail.collapse')} onClick={onToggle} size="icon-sm" title={t('rail.collapse')} type="button" variant="ghost">
              <PanelLeftClose aria-hidden="true" />
            </Button>
          </>
        ) : null}
      </div>
      {categories ? (
        <>
          <div className={styles.rail__search}>{searchField}</div>
          <div className={styles.categories}>
            {groups.map(([groupKey, list]) => (
              <section aria-label={t(groupKey)} key={groupKey}>
                <h3 className={styles.groupLabel}>{t(groupKey)}</h3>
                {list.map((category) => (
                  <CategoryButton category={category} key={category.id} onOpen={onOpenCategory} open={openCategoryId === category.id} />
                ))}
              </section>
            ))}
          </div>
        </>
      ) : (
        <p className={cn(styles.placeholder, styles.rail__empty)}>{t(surface === 'tavern' ? 'rail.emptyTavern' : 'rail.empty')}</p>
      )}
    </aside>
  );
}

/** Browse on a phone: each category as a tile with its count and status bar; a tile opens its own list. */
export function ConfigurationCategoryTiles({
  categories,
  onOpenCategory,
}: Readonly<{ categories: ConfigurationCategoriesV1; onOpenCategory(id: ConfigurationCategoryIdV1): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const groups = [
    ['rail.group.needsYou', categories.needsYou],
    ['rail.group.byType', categories.byType],
    ['rail.group.groupedBy', categories.groupedBy],
  ] as const;
  return (
    <div className={styles.tileGroups}>
      {groups.map(([groupKey, list]) => (
        <section aria-label={t(groupKey)} key={groupKey}>
          <h3 className={styles.groupLabel}>{t(groupKey)}</h3>
          <div className={styles.tiles}>
            {list.map((category) => {
              const Icon = CATEGORY_ICONS[category.id];
              const total = category.bar ? Object.values(category.bar).reduce((sum, value) => sum + value, 0) : 0;
              return (
                <button
                  aria-label={t('rail.categoryLabel', { label: t(`category.${category.id}`), count: category.count })}
                  className={styles.tile}
                  key={category.id}
                  onClick={() => onOpenCategory(category.id)}
                  type="button"
                >
                  <Icon aria-hidden="true" className={styles.tile__icon} />
                  <span className={styles.tile__label}>{t(`category.${category.id}`)}</span>
                  <b className={styles.tile__count} data-tone={categoryTone(category.id)}>{category.count}</b>
                  {category.bar && total > 0 ? (
                    <span aria-label={barLabel(category, t)} className={cn(styles.bar, styles.tile__bar)} role="img">
                      {(['ok', 'changed', 'action', 'warning', 'inactive'] as const).map((status) => (
                        category.bar![status] > 0
                          ? <i data-status={status} key={status} style={{ width: `${(category.bar![status] / total) * 100}%` }} />
                          : null
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
