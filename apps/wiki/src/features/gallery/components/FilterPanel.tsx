'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@daoyuan/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { Separator } from '@daoyuan/ui/separator';
import { DrawerClose } from '@daoyuan/ui/drawer';
import { FilterSheet, FilterSheetSection } from '@daoyuan/ui/filter-sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@daoyuan/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { cn } from '@daoyuan/ui/cn';
import { memo, type AnimationEvent, type ComponentProps, type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef, useState, useEffect } from 'react';
import {
  ArrowUpToLine,
  ChevronDown,
  Flame,
  ListOrdered,
  RotateCcw,
  Search,
  Shuffle,
} from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { GALLERY_ORDER_MODES, type GalleryOrderMode } from '@/features/gallery/gallery';
import type { GalleryFilterGroup } from '@/features/gallery/filter-characters';
import type { AlternatePortraitVariant, PortraitPreferences } from '@/features/preferences/preferences';
import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from "./GalleryQuickToggles";
import { GalleryFilterPanelToggle } from "./GalleryFilterPanelToggle";

export interface FilterPanelProps {
  /** What the gallery filters by, in order; the panel shows each group as it is given. */
  groups: readonly GalleryFilterGroup[];
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  /** Whether the gallery offers its order modes; a gallery without weekly rankings keeps one order. */
  sortable?: boolean;
  orderMode: GalleryOrderMode;
  rankingState: 'idle' | 'loading' | 'ready' | 'failed';
  onOrderModeChange: (value: GalleryOrderMode) => void;
  portraitPreferences: PortraitPreferences;
  onPortraitPreferenceChange: (variant: AlternatePortraitVariant, enabled: boolean) => void;
  hasFemalePortraits: boolean;
  hasSpecialPortraits: boolean;
  totalCount: number;
  resultCount: number;
  resultStatusLabel?: string;
  activeFilterCount: number;
  isCollapsed: boolean;
  onCollapsedChange: (value: boolean) => void;
}

export type GalleryFilterControlsProps = Pick<FilterPanelProps, 'groups'>;

function toggleSetValue<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function countSelectedValues<T>(values: readonly T[], selected: ReadonlySet<T>): number {
  return values.filter((value) => selected.has(value)).length;
}

/** A group of more options than this starts collapsed. */
const EXPANDED_OPTION_LIMIT = 20;
/** The mobile sheet gives these large groups a tab each; the others share the first tab. */
const MOBILE_TAB_GROUPS = ['realm', 'affiliation'] as const;

function groupValues(group: GalleryFilterGroup): string[] {
  return group.sections.flatMap((section) => section.values);
}

/** Lifts the count into place when a filter or search changes it; the first count stays still. */
function ResultCount({ count, children }: Readonly<{ count: number; children: ReactNode }>) {
  const [shownCount, setShownCount] = useState(count);
  const [changed, setChanged] = useState(false);
  if (shownCount !== count) {
    setShownCount(count);
    setChanged(true);
  }
  return (
    <span className={cn('c-filter-panel__result-count', changed && 'is-changed')} onAnimationEnd={() => setChanged(false)}>
      {children}
    </span>
  );
}

export function FilterPanel(props: FilterPanelProps) {
  const t = useTranslations(messages);
  const { activeFilterCount, isCollapsed, sortable = true } = props;
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    let frame = 0;
    const handleScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setIsPinned(window.scrollY > 20);
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  function handleScrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <section
        id="gallery-filter-panel"
        className={cn('c-filter-panel', 'c-grid-sidebar', 'c-grid-reflow-sidebar', 'c-app-entrance__sidebar', isPinned && 'is-pinned', isCollapsed && 'is-collapsed')}
        aria-label={t('characterFilters')}
      >
        <div className="c-filter-panel__toolbar">
          <div className="c-filter-panel__toolbar-status" aria-label={t('filterStatusActions')}>
            <div className="c-filter-panel__toolbar-meta" aria-label={t('filterStatus')}>
              <Badge variant="secondary">
                <ResultCount count={props.resultCount}>
                  {props.resultStatusLabel
                    ?? t('characterResultsCount', { p0: props.resultCount, p1: props.totalCount })}
                </ResultCount>
              </Badge>
              {activeFilterCount > 0 ? (
                <Badge variant="outline" className="c-filter-panel__active-count">
                  {activeFilterCount} {t('activeFilters')}</Badge>
              ) : null}
            </div>

            <div className="c-filter-panel__toolbar-actions">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="c-filter-panel__scroll-top"
                onClick={handleScrollToTop}
                aria-label={t('backToTop')}
                title={t('backToTop')}
              >
                <ArrowUpToLine aria-hidden="true" />
              </Button>
              {sortable ? (
                <SortModeControl
                  mode={props.orderMode}
                  rankingState={props.rankingState}
                  onModeChange={props.onOrderModeChange}
                />
              ) : null}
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

        <div className="c-filter-panel__desktop c-scroll-region">
          <div className="c-filter-panel__groups">
            {props.groups.map((group) => <FilterGroup key={group.key} group={group} idPrefix={`desktop-${group.key}`} />)}
          </div>
        </div>
      </section>

      <GalleryFilterPanelToggle
        isCollapsed={isCollapsed}
        onCollapsedChange={props.onCollapsedChange}
      />
    </>
  );
}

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
        <DrawerClose asChild><Button type="button">{t('done')}</Button></DrawerClose>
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
export function GalleryFilterControls({ groups }: GalleryFilterControlsProps) {
  const t = useTranslations(messages);
  const [affiliationQuery, setAffiliationQuery] = useState('');
  const query = affiliationQuery.normalize('NFC').trim().toLocaleLowerCase();
  const tabGroups = MOBILE_TAB_GROUPS.flatMap((key) => groups.find((group) => group.key === key) ?? []);
  const basicGroups = groups.filter((group) => !tabGroups.includes(group));
  return (
    <Tabs defaultValue="basic" className="c-gallery-filter-controls">
      <TabsList aria-label={t('filterSections')} className="c-gallery-filter-controls__tabs">
        <TabsTrigger value="basic">{t('basicFilters')}</TabsTrigger>
        {tabGroups.map((group) => <TabsTrigger key={group.key} value={group.key}>{t(group.key)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="basic" className="c-gallery-filter-controls__panel">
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
      matches: section.values.filter((value) => optionLabel(group, value).toLocaleLowerCase().includes(query)),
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

function FilterAccordionSection({
  title,
  countLabel,
  actions,
  children,
  className,
  defaultOpen = true,
}: {
  title: string;
  countLabel: string;
  actions: ReactNode;
  children: ReactNode;
  className?: string;
  defaultOpen?: boolean;
}) {
  const t = useTranslations(messages);
  const panelId = useId();
  const [state, setState] = useState<'open' | 'opening' | 'closing' | 'closed'>(defaultOpen ? 'open' : 'closed');
  const panelRef = useRef<HTMLDivElement>(null);
  const expanded = state === 'open' || state === 'opening';
  const toggle = () => setState(expanded ? 'closing' : 'opening');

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

  return (
    <FieldSet className={className ? `c-filter-group ${className}` : 'c-filter-group'} aria-label={title}>
      <FieldLegend className="sr-only">{title}</FieldLegend>
      <div className="c-filter-group__head">
        <Button type="button" variant="ghost" size="sm" className="c-filter-group__accordion-trigger" aria-expanded={expanded} aria-controls={panelId} onClick={toggle}>
          <span className="c-filter-group__accordion-label">
            <span>{title}</span>
            <span>{countLabel}</span>
          </span>
        </Button>
        <div className="c-filter-group__actions">{actions}</div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="c-filter-group__accordion-toggle"
          aria-label={expanded ? t('collapseFilterGroup') : t('expandFilterGroup')}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={toggle}
        >
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </div>
      <div
        ref={panelRef}
        id={panelId}
        className={cn('c-filter-group__accordion-panel', state === 'opening' && 'is-revealing', state === 'closing' && 'is-collapsing')}
        hidden={state === 'closed'}
        inert={state === 'closing'}
        onAnimationEnd={(event) => {
          if (state === 'opening' && event.target === event.currentTarget) setState('open');
        }}
      >
        {children}
      </div>
    </FieldSet>
  );
}

/**
 * Checking a box pops its mark once. The pop belongs to the reader's click, not to the checked state: a keyframe on
 * the state would replay whenever the box renders or its scroll region remeasures.
 */
function popCheckOnCheck(event: MouseEvent<HTMLButtonElement>) {
  if (event.currentTarget.getAttribute('data-state') !== 'checked') event.currentTarget.dataset.popping = 'true';
}

function endCheckPop(event: AnimationEvent<HTMLButtonElement>) {
  // The shared check mark's own entrance ends inside the box first; only the box's pop clears the flag.
  if (event.target === event.currentTarget) delete event.currentTarget.dataset.popping;
}

/**
 * One group of the desktop panel. Titled sections head their own options and
 * counts; a group without them is one grid.
 */
const FilterGroup = memo(function FilterGroup({ group, idPrefix }: { group: GalleryFilterGroup; idPrefix: string }) {
  const t = useTranslations(messages);
  const { selected, onChange } = group;
  const values = groupValues(group);
  const selectedCount = countSelectedValues(values, selected);
  const titled = group.sections.some((section) => section.title);

  function options(section: GalleryFilterGroup['sections'][number]) {
    const disabled = section.disabled ?? false;
    return section.values.map((value) => {
      const id = `${idPrefix}-${value}`;
      return (
        <Field className="c-filter-option" data-disabled={disabled} orientation="horizontal" key={value}>
          <Checkbox id={id} checked={selected.has(value)} disabled={disabled} onCheckedChange={() => onChange(toggleSetValue(selected, value))}
            onClick={popCheckOnCheck} onAnimationEnd={endCheckPop} />
          <FieldContent>
            <FieldLabel htmlFor={id}>{optionLabel(group, value)}</FieldLabel>
          </FieldContent>
        </Field>
      );
    });
  }

  return (
    <FilterAccordionSection
      title={t(group.key)}
      countLabel={`${selectedCount}/${values.length}`}
      className={`c-filter-group--${group.key}`}
      defaultOpen={values.length <= EXPANDED_OPTION_LIMIT}
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set(values))} disabled={selectedCount === values.length}>
            {t('selectAll')}</Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</Button>
        </>
      }
    >
      {titled ? (
        <FieldGroup className="c-filter-group__realm-list">
          {group.sections.map((section, index) => {
            const title = t(section.title ?? group.key);
            const disabled = section.disabled ?? false;
            return (
              <div className="c-filter-group__realm-block" key={title}>
                {index > 0 ? <Separator className="c-filter-group__realm-separator" /> : null}
                <FieldSet className="c-filter-group__realm-subgroup" aria-label={title} data-disabled={disabled} disabled={disabled}>
                  <FieldLegend variant="label" className="c-filter-group__realm-subgroup-title">
                    {title}
                    <span>{countSelectedValues(section.values, selected)}/{section.values.length}</span>
                  </FieldLegend>
                  <FilterOptionGrid className="c-filter-group__realm-options">{options(section)}</FilterOptionGrid>
                </FieldSet>
              </div>
            );
          })}
        </FieldGroup>
      ) : (
        <>
          <Separator className="c-filter-group__accordion-separator" />
          <FilterOptionGrid>{group.sections.map(options)}</FilterOptionGrid>
        </>
      )}
    </FilterAccordionSection>
  );
});

function FilterOptionGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <FieldGroup
      data-slot="checkbox-group"
      className="c-filter-group__options-scroll c-scroll-region"
    >
      <div className={cn('c-filter-group__options', className)}>{children}</div>
    </FieldGroup>
  );
}
