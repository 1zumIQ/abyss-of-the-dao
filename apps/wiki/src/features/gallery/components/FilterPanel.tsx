'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { ChangingCount } from '@daoyuan/ui/changing-count';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { FilterSheet, FilterSheetSection } from '@daoyuan/ui/filter-sheet';
import { ScrollTopButton } from '@daoyuan/ui/scroll-top';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@daoyuan/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { cn } from '@daoyuan/ui/cn';
import { memo, type AnimationEvent, type ComponentProps, type ReactNode, useId, useLayoutEffect, useRef, useState, useEffect } from 'react';
import {
  Check,
  ChevronDown,
  Flame,
  ListOrdered,
  RotateCcw,
  Search,
  Shuffle,
} from 'lucide-react';
import { GALLERY_ORDER_MODES, type GalleryOrderMode } from '@/features/gallery/gallery';
import { everyOptionSelected, groupOptions, type GalleryFilterGroup } from '@/features/gallery/filter-characters';
import type { ActiveGalleryFilter } from '@/features/gallery/use-gallery-filters';
import type { AlternatePortraitVariant, PortraitPreferences } from '@/features/preferences/preferences';
import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from "./GalleryQuickToggles";
import type { ApplauseReadState } from '@daoyuan/applause/domain';
import { GalleryFilterPanelToggle } from "./GalleryFilterPanelToggle";

export interface FilterPanelProps {
  /** What the gallery filters by, in order; the panel shows each group as it is given. */
  groups: readonly GalleryFilterGroup[];
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  /** Whether the gallery offers its order modes; a gallery without weekly rankings keeps one order. */
  sortable?: boolean;
  orderMode: GalleryOrderMode;
  rankingState: ApplauseReadState;
  onOrderModeChange: (value: GalleryOrderMode) => void;
  portraitPreferences: PortraitPreferences;
  onPortraitPreferenceChange: (variant: AlternatePortraitVariant, enabled: boolean) => void;
  hasFemalePortraits: boolean;
  hasSpecialPortraits: boolean;
  totalCount: number;
  resultCount: number;
  resultStatusLabel?: string;
  /** What narrows the gallery now, in the order the panel names it. */
  activeFilters: readonly ActiveGalleryFilter[];
  /** The chosen places by name. */
  placeNames: readonly string[];
  /** Lets go of every filter. */
  onReset: () => void;
  isCollapsed: boolean;
  onCollapsedChange: (value: boolean) => void;
}

export type GalleryFilterControlsProps = Pick<FilterPanelProps, 'groups'> & {
  /** The world map's entry, above the groups; a gallery without a map gives none. */
  mapEntry?: ReactNode;
};

function toggleSetValue<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function countSelectedValues<T>(values: readonly T[], selected: ReadonlySet<T>): number {
  return values.filter((value) => selected.has(value)).length;
}

/** A group of more options than this starts folded: a Workshop gallery may carry hundreds. */
const UNFOLDED_OPTION_LIMIT = 60;
/** The mobile sheet gives these large groups a tab each; the others share the first tab. */
const MOBILE_TAB_GROUPS = ['realm', 'affiliation'] as const;

const searchText = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase();

/** The scroll distance from which Back to top shows. */
const BACK_TO_TOP_FROM = 240;

/** A funnel let go of. */
function ResetAllIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.531 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14v6a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341l.427-.473" />
      <g><path d="m16.5 3.5 5 5" /><path d="m21.5 3.5-5 5" /></g>
    </svg>
  );
}

export const FilterPanel = memo(function FilterPanel(props: FilterPanelProps) {
  const t = useTranslations(messages);
  const { activeFilters, isCollapsed, sortable = true } = props;
  const filtered = activeFilters.length > 0;
  const activeNames = activeFilters.flatMap((filter) => (filter === 'place' ? props.placeNames : [t(filter)]));
  const status = props.resultStatusLabel ?? (filtered ? activeNames.join(t('listSeparator')) : t('everyone'));

  return (
    <>
      <section
        id="gallery-filter-panel"
        className={cn('c-filter-panel', 'c-grid-sidebar', 'c-grid-reflow-sidebar', 'c-app-entrance__sidebar', isCollapsed && 'is-collapsed')}
        aria-label={t('characterFilters')}
      >
        <div className="c-filter-panel__head">
          <div className="c-filter-panel__bar">
            <p className="c-filter-panel__count" role="status" aria-label={t('visibleCharacterCount', { p0: props.resultCount, p1: props.totalCount })}>
              <strong><ChangingCount count={props.resultCount}>{props.resultCount}</ChangingCount></strong><span>/ {props.totalCount}</span>
            </p>
            <div className="c-filter-panel__tools">
              {sortable ? (
                <SortModeControl
                  mode={props.orderMode}
                  rankingState={props.rankingState}
                  onModeChange={props.onOrderModeChange}
                />
              ) : null}
              <div className="c-filter-panel__toggles">
                <PortraitVariantButton
                  id="toolbar-portrait-default"
                  active={props.portraitPreferences.female}
                  onActiveChange={(enabled) => props.onPortraitPreferenceChange('female', enabled)}
                  disabled={!props.hasFemalePortraits}
                />
                <SpecialPortraitButton
                  id="toolbar-portrait-special"
                  active={props.portraitPreferences.special}
                  onActiveChange={(enabled) => props.onPortraitPreferenceChange('special', enabled)}
                  disabled={!props.hasSpecialPortraits}
                />
                <FavoritesOnlyButton
                  id="toolbar-favorites-only"
                  favoritesOnly={props.favoritesOnly}
                  onFavoritesOnlyChange={props.onFavoritesOnlyChange}
                />
              </div>
            </div>
          </div>
          <div className="c-filter-panel__status">
            <span className="c-filter-panel__status-text" data-active={filtered} title={status}>{status}</span>
            {filtered ? (
              <button type="button" className="c-filter-panel__reset" aria-label={t('resetAll')} title={t('resetAll')} onClick={props.onReset}><ResetAllIcon /></button>
            ) : null}
          </div>
        </div>
        <div className="c-filter-panel__body">
          {props.groups.map((group) => <FilterGroup key={group.key} group={group} />)}
        </div>
      </section>

      <ScrollTopButton className="c-gallery-back-to-top" from={BACK_TO_TOP_FROM} />
      <GalleryFilterPanelToggle
        isCollapsed={isCollapsed}
        onCollapsedChange={props.onCollapsedChange}
      />
    </>
  );
});

type CharacterFilterSheetProps = Pick<ComponentProps<typeof FilterSheet>, 'open' | 'onOpenChange' | 'onCloseAutoFocus'> & {
  resultCount: number;
  totalCount: number;
  resultStatusLabel?: string;
  canReset: boolean;
  onReset: () => void;
};

export function GalleryFilterSheet({
  open,
  onOpenChange,
  onCloseAutoFocus,
  resultCount,
  totalCount,
  resultStatusLabel,
  canReset,
  onReset,
  ...controls
}: GalleryFilterControlsProps & CharacterFilterSheetProps) {
  return (
    <CharacterFilterSheet
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      resultCount={resultCount}
      totalCount={totalCount}
      resultStatusLabel={resultStatusLabel}
      canReset={canReset}
      onReset={onReset}
    >
      <GalleryFilterControls {...controls} />
    </CharacterFilterSheet>
  );
}

/** The character filter sheet's chrome: its count, reset and done actions around the gallery's controls. */
function CharacterFilterSheet({
  open,
  onOpenChange,
  onCloseAutoFocus,
  resultCount,
  totalCount,
  resultStatusLabel,
  canReset,
  onReset,
  children,
}: CharacterFilterSheetProps & { children: ReactNode }) {
  const t = useTranslations(messages);
  return (
    <FilterSheet
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      className="c-gallery-filter-sheet"
      title={t('characterFilters')}
      description={resultStatusLabel ?? t('visibleCharacterCount', { p0: resultCount, p1: totalCount })}
      footer={<>
        <Button type="button" variant="outline" onClick={onReset} disabled={!canReset}>
          <RotateCcw data-icon="inline-start" />
          {t('resetConditions')}
        </Button>
        <Button type="button" onClick={() => onOpenChange(false)}>{t('done')}</Button>
      </>}
    >
      {children}
    </FilterSheet>
  );
}

/**
 * The mobile sheet's groups: realms and factions on a tab each, where a
 * gallery has them, and the other groups on the first.
 */
export function GalleryFilterControls({ groups, mapEntry }: GalleryFilterControlsProps) {
  const t = useTranslations(messages);
  const [affiliationQuery, setAffiliationQuery] = useState('');
  const query = searchText(affiliationQuery);
  const tabGroups = MOBILE_TAB_GROUPS.flatMap((key) => groups.find((group) => group.key === key) ?? []);
  const basicGroups = groups.filter((group) => !tabGroups.includes(group));
  return (
    <Tabs defaultValue="basic" className="c-gallery-filter-controls">
      <TabsList aria-label={t('filterSections')} className="c-gallery-filter-controls__tabs">
        <TabsTrigger value="basic">{t('basicFilters')}</TabsTrigger>
        {tabGroups.map((group) => <TabsTrigger key={group.key} value={group.key}>{t(group.key)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="basic" className="c-gallery-filter-controls__panel">
        {mapEntry}
        {basicGroups.map((group) => <MobileGroupChoices key={group.key} group={group} />)}
      </TabsContent>
      {tabGroups.map((group) => (
        <TabsContent key={group.key} value={group.key} className="c-gallery-filter-controls__panel">
          {group.key === 'affiliation' ? (
            <>
              <InputGroup>
                <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
                <InputGroupInput type="search" aria-label={t('searchFactions')} placeholder={t('searchFactions')} value={affiliationQuery} onChange={(event) => setAffiliationQuery(event.currentTarget.value)} />
              </InputGroup>
              <MobileGroupChoices group={group} query={query} empty={<p role="status" className="c-gallery-filter-controls__empty">{t('noMatchingFactions')}</p>} />
            </>
          ) : <MobileGroupChoices group={group} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function optionLabel(group: GalleryFilterGroup, value: string): string {
  return group.optionLabels?.get(value) ?? value;
}

/** A group's sections, each with its own count and actions; a query keeps the options it matches. */
function MobileGroupChoices({ group, query = '', empty = null }: { group: GalleryFilterGroup; query?: string; empty?: ReactNode }) {
  const t = useTranslations(messages);
  const sections = group.sections
    .map((section) => ({
      ...section,
      matches: section.values.filter((value) => searchText(optionLabel(group, value)).includes(query)),
    }))
    .filter((section) => section.matches.length > 0);
  if (sections.length === 0) return query ? empty : null;
  return sections.map((section) => {
    const { selected, onChange } = group;
    const disabled = section.disabled ?? false;
    const selectedCount = countSelectedValues(section.values, selected);
    function updateSection(select: boolean) {
      const next = new Set(selected);
      for (const value of section.values) {
        if (select) next.add(value);
        else next.delete(value);
      }
      onChange(next);
    }
    return (
      <FilterSheetSection key={section.title ?? group.key} label={`${t(section.title ?? group.key)} · ${selectedCount}/${section.values.length}`} actions={<>
          <Button type="button" variant="ghost" size="xs" disabled={disabled || selectedCount === section.values.length} onClick={() => updateSection(true)}>{t('selectAll')}</Button>
          <Button type="button" variant="ghost" size="xs" disabled={disabled || selectedCount === 0} onClick={() => updateSection(false)}>{t('clear')}</Button>
        </>}>
        <div className="c-filter-choices">
          {section.matches.map((value) => <button type="button" key={value} className="c-filter-choices__item" aria-pressed={selected.has(value)} disabled={disabled} onClick={() => onChange(toggleSetValue(selected, value))}>{optionLabel(group, value)}</button>)}
        </div>
      </FilterSheetSection>
    );
  });
}

const SORT_OPTIONS = [
  {
    value: 'legacy',
    label: 'traditionalSorting',
    title: 'traditionalSortingDescription',
    icon: ListOrdered,
  },
  {
    value: 'discovery',
    label: 'randomSorting',
    title: 'randomSortingDescription',
    icon: Shuffle,
  },
  {
    value: 'ranked',
    label: 'weeklyPopularitySorting',
    title: 'weeklyPopularitySortingDescription',
    icon: Flame,
  },
] as const satisfies readonly {
  value: GalleryOrderMode;
  label: keyof typeof messages.en;
  title: keyof typeof messages.en;
  icon: typeof ListOrdered;
}[];

function isGalleryOrderMode(value: string): value is GalleryOrderMode {
  return GALLERY_ORDER_MODES.some((mode) => mode === value);
}

export function SortModeControl({
  mode,
  rankingState,
  onModeChange,
}: {
  mode: GalleryOrderMode;
  rankingState: FilterPanelProps['rankingState'];
  onModeChange: (value: GalleryOrderMode) => void;
}) {
  const t = useTranslations(messages);
  const statusId = useId();
  const isPending = rankingState === 'idle' || rankingState === 'loading';
  const status = mode !== 'ranked'
    ? ''
    : isPending
      ? t('preparingWeeklyRankings')
      : rankingState === 'failed'
        ? t('weeklyPopularityUnavailable')
        : t('weeklyPopularitySortingEnabled');

  return (
    <>
      <ToggleGroup
        type="single"
        value={mode}
        variant="outline"
        size="sm"
        spacing={0}
        className="c-filter-panel__sort-control c-icon-segment"
        aria-label={t('characterSortOrder')}
        data-sort-mode={mode}
        data-ranking-state={rankingState}
        onValueChange={(value) => {
          if (isGalleryOrderMode(value)) onModeChange(value);
        }}
      >
        {SORT_OPTIONS.map((option) => {
          const Icon = option.icon;
          const isWeekly = option.value === 'ranked';
          const isSelected = option.value === mode;
          const title = isWeekly && isSelected && status ? status : t(option.title);

          return (
            <ToggleGroupItem
              key={option.value}
              value={option.value}
              className={cn(
                'c-filter-panel__sort-option c-icon-segment__option',
                isWeekly && rankingState === 'failed' && 'is-unavailable',
              )}
              aria-label={t(option.label)}
              aria-busy={isWeekly && isSelected && isPending}
              aria-describedby={isWeekly && isSelected && status ? statusId : undefined}
              title={title}
            >
              <Icon aria-hidden="true" />
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {status ? <span id={statusId} className="sr-only" aria-live="polite">{status}</span> : null}
    </>
  );
}

/** Folds a group's options away. They fade out before they are hidden, and Tab skips them meanwhile. */
function useFold(defaultOpen: boolean) {
  const panelId = useId();
  const [state, setState] = useState<'open' | 'opening' | 'closing' | 'closed'>(defaultOpen ? 'open' : 'closed');
  const panelRef = useRef<HTMLDivElement>(null);
  const expanded = state === 'open' || state === 'opening';

  useLayoutEffect(() => {
    if (state !== 'closing') return;
    const animations = panelRef.current?.getAnimations?.() ?? [];
    if (animations.length === 0) {
      setState('closed');
      return;
    }
    // A cancelled exit animation still ends the exit.
    const closing = fork(Effect.forEach(animations, (animation) => Effect.ignore(portStep(() => animation.finished)), {
      concurrency: 'unbounded',
      discard: true,
    }).pipe(Effect.andThen(Effect.sync(() => setState('closed')))));
    return () => {
      closing.interruptUnsafe();
    };
  }, [state]);

  return {
    expanded,
    unfold: () => { if (!expanded) setState('opening'); },
    trigger: { 'aria-expanded': expanded, 'aria-controls': panelId, onClick: () => setState(expanded ? 'closing' : 'opening') },
    panel: {
      ref: panelRef,
      id: panelId,
      className: cn('c-filter-group__panel', state === 'opening' && 'is-revealing', state === 'closing' && 'is-collapsing'),
      hidden: state === 'closed',
      inert: state === 'closing',
      onAnimationEnd: (event: AnimationEvent<HTMLDivElement>) => {
        if (state === 'opening' && event.target === event.currentTarget) setState('open');
      },
    },
  };
}

/** The options a reader has ticked. A group that lets every character pass has none ticked, and ticking none lets every one pass. */
function ticksOf(group: GalleryFilterGroup): ReadonlySet<string> {
  return everyOptionSelected({ options: groupOptions(group), selected: group.selected }) ? new Set() : group.selected;
}

function tick(group: GalleryFilterGroup, ticked: Set<string>) {
  group.onChange(ticked.size > 0 ? ticked : new Set(groupOptions(group)));
}

/** An option that would show no one while the other filters stay is muted, unless the reader has ticked it. */
const mutes = (group: GalleryFilterGroup, ticked: ReadonlySet<string>, value: string) => (!ticked.has(value) && !group.reach.has(value)) || undefined;

function TickBoxes({ group, values }: { group: GalleryFilterGroup; values: readonly string[] }) {
  const ticked = ticksOf(group);
  return values.map((value) => (
    <button key={value} type="button" role="checkbox" className="c-filter-option" aria-checked={ticked.has(value)} data-empty={mutes(group, ticked, value)}
      onClick={() => tick(group, toggleSetValue(ticked, value))}>
      <i aria-hidden="true"><Check /></i><span>{optionLabel(group, value)}</span>
    </button>
  ));
}

/** The realms of the worlds, each a row of seals in order of ascent, with the higher world above and the unknown realm at the end of its row. A press marks one, and a drag every one it crosses. */
function RealmSeals({ group }: { group: GalleryFilterGroup }) {
  const worlds = group.sections.filter((section) => section.world);
  const unknown = group.sections.filter((section) => !section.world).flatMap((section) => section.values);
  const ticked = ticksOf(group);
  // A drag may cross several seals before the gallery renders again, so it keeps its own marks.
  const drag = useRef<{ marks: boolean; ticked: Set<string> } | null>(null);
  useEffect(() => {
    const end = () => { drag.current = null; };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  function mark(value: string) {
    if (!drag.current || drag.current.ticked.has(value) === drag.current.marks) return;
    drag.current.ticked = toggleSetValue(drag.current.ticked, value);
    tick(group, new Set(drag.current.ticked));
  }

  function seal(value: string, disabled?: boolean) {
    const name = value.replace(/[期境]$/u, '');
    return (
      <button key={value} type="button" className="c-realm-seal" aria-label={value} title={value} aria-pressed={ticked.has(value)} data-empty={mutes(group, ticked, value)} disabled={disabled}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = { marks: !ticked.has(value), ticked: new Set(ticked) };
          mark(value);
        }}
        onPointerEnter={() => mark(value)}
        onClick={(event) => {
          // The press has marked it already; a click without one comes from the keyboard.
          if (event.detail === 0) tick(group, toggleSetValue(ticked, value));
        }}>
        <span data-long={name.length > 2 || undefined}>{name}</span>
      </button>
    );
  }

  return (
    // A finger's pointer is captured by the seal it presses, which would keep every move to itself.
    <div className="c-realm-seals" onGotPointerCapture={(event) => (event.target as Element).releasePointerCapture(event.pointerId)}>
      {[...worlds].reverse().map(({ title, world, values, disabled }, row) => (
        <div key={title} className={cn('c-realm-seals__row', title === 'immortalRealms' && 'c-realm-seals__row--immortal')}>
          <h3>{world}</h3>
          <div>
            <div className="c-realm-seals__world" role="group" aria-label={world}>{values.map((value) => seal(value, disabled))}</div>
            {row === 0 ? unknown.map((value) => seal(value)) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The chosen realms in words: one by name, a run by its ends, others by their number. */
function useRealmSummary(group: GalleryFilterGroup): string {
  const t = useTranslations(messages);
  // The unknown realm has no place in the ascent, so no run reaches it.
  const ascent = group.sections.flatMap(({ world, values }) => (world ? values : []));
  const ticked = ticksOf(group);
  const chosen = groupOptions(group).filter((value) => ticked.has(value));
  const [lowest, highest] = [chosen.at(0), chosen.at(-1)];
  if (lowest === undefined || highest === undefined) return '';
  if (chosen.length === 1) return lowest;
  return ascent.indexOf(highest) - ascent.indexOf(lowest) === chosen.length - 1
    ? t('realmRange', { p0: lowest, p1: highest })
    : t('realmCount', { p0: chosen.length });
}

function GroupTitle({ children, summary, ...trigger }: ComponentProps<'button'> & { summary?: string }) {
  return (
    <h2><button type="button" className="c-filter-group__title" {...trigger}><span>{children}</span>{summary ? <small>{summary}</small> : null}<ChevronDown aria-hidden="true" /></button></h2>
  );
}

/** A group's own way back: a quiet icon with its name in the tooltip. */
function ResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="c-filter-group__reset" aria-label={label} title={label} onClick={onClick}><RotateCcw aria-hidden="true" /></button>;
}

function RealmGroup({ group }: { group: GalleryFilterGroup }) {
  const t = useTranslations(messages);
  const fold = useFold(true);
  const summary = useRealmSummary(group);
  return (
    <div className="c-filter-group" role="group" aria-label={t('realm')}>
      <div className="c-filter-group__head">
        <GroupTitle summary={summary} {...fold.trigger}>{t('realm')}</GroupTitle>
        {summary ? <ResetButton label={t('clearRealms')} onClick={() => tick(group, new Set())} /> : null}
      </div>
      <div {...fold.panel}>
        <RealmSeals group={group} />
      </div>
    </div>
  );
}

/** Sects, factions or packages, each world's under its name; sects can be searched. */
function ListGroup({ group }: { group: GalleryFilterGroup }) {
  const t = useTranslations(messages);
  const fold = useFold(groupOptions(group).length <= UNFOLDED_OPTION_LIMIT);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const searchable = group.key === 'affiliation';
  const wanted = searchText(query);
  const sections = group.sections
    .filter((section) => !section.disabled)
    .map((section) => ({ ...section, values: section.values.filter((value) => searchText(optionLabel(group, value)).includes(wanted)) }))
    .filter((section) => section.values.length > 0);
  const ticked = ticksOf(group);
  return (
    <div className="c-filter-group" role="group" aria-label={t(group.key)}>
      <div className="c-filter-group__head">
        <GroupTitle {...fold.trigger}>{t(group.key)}</GroupTitle>
        {searchable ? (
          <div className="c-filter-search">
            <label>
              <Search aria-hidden="true" />
              <input ref={search} type="search" aria-label={t('searchFactions')} placeholder={t('search')} value={query} onFocus={fold.unfold} onChange={(event) => setQuery(event.target.value)} />
            </label>
            {query !== '' || ticked.size > 0 ? (
              <ResetButton label={t('clearFactions')} onClick={() => {
                setQuery('');
                tick(group, new Set());
                search.current?.focus();
              }} />
            ) : null}
          </div>
        ) : ticked.size > 0 ? (
          <ResetButton label={t('clear')} onClick={() => tick(group, new Set())} />
        ) : null}
      </div>
      <div {...fold.panel}>
        {sections.map(({ title, world, values }) => (
          <div key={title ?? group.key} className="c-filter-group__section">
            {world ? <h3>{world}</h3> : null}
            <div className="c-filter-options"><TickBoxes group={group} values={values} /></div>
          </div>
        ))}
        {sections.length === 0 ? <p className="c-filter-group__none">{t('noMatchingFactions')}</p> : null}
      </div>
    </div>
  );
}

/** Gender or world: its name with its options beside it, three to a row once either has more than two. */
function RowGroup({ group }: { group: GalleryFilterGroup }) {
  const t = useTranslations(messages);
  return (
    <div className="c-filter-row" role="group" aria-label={t(group.key)}>
      <h2>{t(group.key)}</h2>
      <div className="c-filter-options"><TickBoxes group={group} values={groupOptions(group)} /></div>
    </div>
  );
}

/** One group of the desktop panel. */
const FilterGroup = memo(function FilterGroup({ group }: { group: GalleryFilterGroup }) {
  if (group.key === 'realm') return <RealmGroup group={group} />;
  if (group.key === 'gender' || group.key === 'world') return <RowGroup group={group} />;
  return <ListGroup group={group} />;
});
