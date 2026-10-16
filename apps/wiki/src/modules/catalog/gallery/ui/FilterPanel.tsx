'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { PillButton } from '@/shared/ui/PillButton';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@daoyuan/ui/field';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@daoyuan/ui/input-group';
import { Separator } from '@daoyuan/ui/separator';
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@daoyuan/ui/drawer';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { cn } from '@daoyuan/ui/cn';
import { memo, type ReactNode, useId, useState, useEffect } from 'react';
import {
  ArrowUpToLine,
  ChevronDown,
  Flame,
  ListOrdered,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import {
  GALLERY_ORDER_MODES,
  type GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import {
  AFFILIATIONS,
  GENDERS,
  IMMORTAL_AFFILIATIONS,
  IMMORTAL_REALM_TIERS,
  REALM_TIERS,
  WORLDS,
  XUANTIAN_AFFILIATIONS,
  XUANTIAN_REALM_TIERS,
  type Affiliation,
  type Gender,
  type RealmTier,
  type World,
} from '@daoyuan/catalog/character/domain';
import type {
  AlternatePortraitVariant,
  PortraitPreferences,
} from '@/modules/catalog/preferences/domain';
import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from './GalleryQuickToggles';
import { GalleryFilterPanelToggle } from './GalleryFilterPanelToggle';

export interface FilterPanelProps {
  showSearch?: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onSearchIntent?: () => void;
  genders: Set<Gender>;
  onGendersChange: (value: Set<Gender>) => void;
  worlds: Set<World>;
  onWorldsChange: (value: Set<World>) => void;
  realms: Set<RealmTier>;
  onRealmsChange: (value: Set<RealmTier>) => void;
  affiliations: Set<Affiliation>;
  onAffiliationsChange: (value: Set<Affiliation>) => void;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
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
  onResetFilters: () => void;
  isCollapsed: boolean;
  onCollapsedChange: (value: boolean) => void;
}

export type GalleryFilterControlsProps = Pick<
  FilterPanelProps,
  | 'genders'
  | 'onGendersChange'
  | 'worlds'
  | 'onWorldsChange'
  | 'realms'
  | 'onRealmsChange'
  | 'affiliations'
  | 'onAffiliationsChange'
>;

function toggleSetValue<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function setAllValues<T>(values: readonly T[]): Set<T> {
  return new Set(values);
}

function countSelectedValues<T>(values: readonly T[], selected: Set<T>): number {
  return values.filter((value) => selected.has(value)).length;
}

const FILTER_GENDERS = GENDERS.filter((value) => value !== '未知') as readonly Gender[];
const FILTER_WORLDS = WORLDS.filter((value) => value !== '未知') as readonly World[];
const FILTER_REALM_TIERS = [...XUANTIAN_REALM_TIERS, ...IMMORTAL_REALM_TIERS] as readonly RealmTier[];
const REALM_GROUPS = [
  { title: 'xuantianRealms', world: '玄天界', values: XUANTIAN_REALM_TIERS },
  { title: 'immortalRealms', world: '仙界', values: IMMORTAL_REALM_TIERS },
] as const satisfies readonly { title: string; world: World; values: readonly RealmTier[] }[];

const AFFILIATION_GROUPS = [
  { title: 'xuantianFactions', world: '玄天界', values: XUANTIAN_AFFILIATIONS },
  { title: 'immortalFactions', world: '仙界', values: IMMORTAL_AFFILIATIONS },
] as const satisfies readonly { title: string; world: World; values: readonly Affiliation[] }[];

export function FilterPanel(props: FilterPanelProps) {
  const t = useTranslations(messages);
  const { activeFilterCount, isCollapsed } = props;
  const canResetFilters = activeFilterCount > 0;
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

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
        className={cn('c-filter-panel', 'c-grid-reflow-sidebar', isPinned && 'is-pinned', isCollapsed && 'is-collapsed')}
        aria-label={t('characterFilters')}
      >
        <div className="c-filter-panel__toolbar">
          {props.showSearch !== false ? <SearchField
            query={props.query}
            onQueryChange={props.onQueryChange}
            onSearchIntent={props.onSearchIntent}
            onReset={props.onResetFilters}
            showReset={activeFilterCount > 0}
          /> : null}

          <div className="c-filter-panel__toolbar-status" aria-label={t('filterStatusActions')}>
            <div className="c-filter-panel__toolbar-meta" aria-label={t('filterStatus')}>
              <Badge variant="secondary">
                {props.resultStatusLabel
                  ?? t('characterResultsCount', { p0: props.resultCount, p1: props.totalCount })}
              </Badge>
              {activeFilterCount > 0 ? (
                <Badge variant="outline" className="c-filter-panel__active-count">
                  {activeFilterCount} {t('activeFilters')}</Badge>
              ) : null}
            </div>

            <div className="c-filter-panel__toolbar-actions">
              <PillButton
                type="button"
                variant="ghost"
                size="icon-sm"
                className="c-filter-panel__scroll-top"
                onClick={handleScrollToTop}
                aria-label={t('backToTop')}
                title={t('backToTop')}
              >
                <ArrowUpToLine aria-hidden="true" />
              </PillButton>
              <SortModeControl
                mode={props.orderMode}
                rankingState={props.rankingState}
                onModeChange={props.onOrderModeChange}
              />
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

            <div className="c-filter-panel__actions">
              <MobileFilterSheet {...props} canResetFilters={canResetFilters} />
            </div>
          </div>
        </div>

        <div className="c-filter-panel__desktop c-scroll-region">
          <FilterGroups idPrefix="desktop" genders={props.genders} onGendersChange={props.onGendersChange}
            worlds={props.worlds} onWorldsChange={props.onWorldsChange}
            realms={props.realms} onRealmsChange={props.onRealmsChange}
            affiliations={props.affiliations} onAffiliationsChange={props.onAffiliationsChange} />
        </div>
      </section>

      <GalleryFilterPanelToggle
        isCollapsed={isCollapsed}
        onCollapsedChange={props.onCollapsedChange}
      />
    </>
  );
}

interface SearchFieldProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSearchIntent?: () => void;
  onReset: () => void;
  showReset: boolean;
}

function SearchField({
  query,
  onQueryChange,
  onSearchIntent,
  onReset,
  showReset,
}: SearchFieldProps) {
  const t = useTranslations(messages);
  return (
    <InputGroup className="c-filter-panel__search">
      <InputGroupInput
        id="character-search"
        role="searchbox"
        aria-label={t('searchCharacters')}
        value={query}
        onFocus={onSearchIntent}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={t('searchCharactersDetailedPlaceholder')}
      />
      <InputGroupAddon align="inline-start" className="c-filter-panel__search-icon">
        <Search aria-hidden="true" />
      </InputGroupAddon>
      {showReset ? (
        <InputGroupAddon align="inline-end" className="c-filter-panel__search-reset-addon">
          <InputGroupButton
            size="icon-xs"
            className="c-filter-panel__search-reset"
            onClick={onReset}
            aria-label={t('reset')}
            title={t('resetFiltersSearch')}
          >
            <RotateCcw aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

function MobileFilterSheet(props: FilterPanelProps & { canResetFilters: boolean }) {
  const t = useTranslations(messages);
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <PillButton type="button" variant="outline" size="sm" className="c-filter-panel__mobile-filter-trigger">
          <SlidersHorizontal data-icon="inline-start" />
          {t('filter')}{props.activeFilterCount > 0 ? <Badge variant="secondary">{props.activeFilterCount}</Badge> : null}
        </PillButton>
      </DrawerTrigger>
      <DrawerContent showCloseButton={false} className="c-filter-sheet">
        <DrawerHeader className="c-filter-sheet__header">
          <DrawerTitle>{t('characterFilters')}</DrawerTitle>
          <DrawerDescription>
            {props.resultStatusLabel
              ?? t('visibleCharacterCount', { p0: props.resultCount, p1: props.totalCount })}
          </DrawerDescription>
        </DrawerHeader>
        <div className="c-filter-sheet__body c-scroll-region" data-vaul-no-drag>
          <FilterGroups {...props} idPrefix="mobile" />
        </div>
        <DrawerFooter className="c-filter-sheet__footer">
          <PillButton type="button" variant="ghost" onClick={props.onResetFilters} disabled={!props.canResetFilters}>
            <RotateCcw data-icon="inline-start" />
            {t('resetConditions')}</PillButton>
          <DrawerClose asChild>
            <PillButton type="button">{t('applyFilters')}</PillButton>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

/** Gallery filter controls are shared by the mobile sheet and desktop panel. The mobile menu owns high-frequency version, sort, favorite, and portrait options. */
export function GalleryFilterControls(props: GalleryFilterControlsProps) {
  return (
    <div className="c-gallery-filter-controls">
      <FilterGroups {...props} idPrefix="mobile-menu" />
    </div>
  );
}

export function GalleryFilterSheetFooter({
  canReset,
  onReset,
}: {
  canReset: boolean;
  onReset: () => void;
}) {
  const t = useTranslations(messages);
  return (
    <DrawerFooter className="c-filter-sheet__footer c-filter-sheet__footer--gallery">
      <PillButton type="button" variant="ghost" onClick={onReset} disabled={!canReset}>
        <RotateCcw data-icon="inline-start" />
        {t('resetConditions')}</PillButton>
      <DrawerClose asChild>
        <PillButton type="button">{t('done')}</PillButton>
      </DrawerClose>
    </DrawerFooter>
  );
}

const FilterGroups = memo(function FilterGroups(props: GalleryFilterControlsProps & { idPrefix: string }) {
  const t = useTranslations(messages);
  return (
    <div className="c-filter-panel__groups">
      <CheckboxGroup title={t('gender')} values={FILTER_GENDERS} allValues={GENDERS} selected={props.genders} onChange={props.onGendersChange} idPrefix={`${props.idPrefix}-gender`} />
      <CheckboxGroup title={t('world')} values={FILTER_WORLDS} allValues={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} idPrefix={`${props.idPrefix}-world`} />
      <RealmCheckboxGroup selected={props.realms} onChange={props.onRealmsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-realm`} />
      <AffiliationCheckboxGroup selected={props.affiliations} onChange={props.onAffiliationsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-affiliation`} />
    </div>
  );
});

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
  const [open, setOpen] = useState(defaultOpen);

  return (
    <FieldSet className={className ? `c-filter-group ${className}` : 'c-filter-group'} aria-label={title}>
      <FieldLegend className="sr-only">{title}</FieldLegend>
      <div className="c-filter-group__head">
        <PillButton type="button" variant="ghost" size="sm" className="c-filter-group__accordion-trigger" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
          <span className="c-filter-group__accordion-label">
            <span>{title}</span>
            <span>{countLabel}</span>
          </span>
        </PillButton>
        <div className="c-filter-group__actions">{actions}</div>
        <PillButton
          type="button"
          variant="ghost"
          size="icon"
          className="c-filter-group__accordion-toggle"
          aria-label={open ? t('collapseFilterGroup') : t('expandFilterGroup')}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </PillButton>
      </div>
      <div id={panelId} className="c-filter-group__accordion-panel" hidden={!open}>
        {children}
      </div>
    </FieldSet>
  );
}

function CheckboxGroup<T extends string>({
  title,
  values,
  allValues = values,
  selected,
  onChange,
  idPrefix,
}: {
  title: string;
  values: readonly T[];
  allValues?: readonly T[];
  selected: Set<T>;
  onChange: (value: Set<T>) => void;
  idPrefix: string;
}) {
  const t = useTranslations(messages);
  const selectedCount = countSelectedValues(values, selected);

  return (
    <FilterAccordionSection
      title={title}
      countLabel={`${selectedCount}/${values.length}`}
      actions={
        <>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(allValues))} disabled={selectedCount === values.length}>
            {t('selectAll')}</PillButton>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</PillButton>
        </>
      }
    >
      <Separator className="c-filter-group__accordion-separator" />
      <FilterOptionGrid>
        {values.map((value) => {
          const id = `${idPrefix}-${value}`;
          return (
            <Field className="c-filter-option" orientation="horizontal" key={value}>
              <Checkbox id={id} checked={selected.has(value)} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
              <FieldContent>
                <FieldLabel htmlFor={id}>{value}</FieldLabel>
              </FieldContent>
            </Field>
          );
        })}
      </FilterOptionGrid>
    </FilterAccordionSection>
  );
}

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

function RealmCheckboxGroup({
  selected,
  onChange,
  worlds,
  idPrefix,
}: {
  selected: Set<RealmTier>;
  onChange: (value: Set<RealmTier>) => void;
  worlds: Set<World>;
  idPrefix: string;
}) {
  const t = useTranslations(messages);
  const selectedCount = countSelectedValues(FILTER_REALM_TIERS, selected);

  return (
    <FilterAccordionSection
      title={t('realm')}
      countLabel={`${selectedCount}/${FILTER_REALM_TIERS.length}`}
      className="c-filter-group--realm"
      actions={
        <>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(REALM_TIERS))} disabled={selectedCount === FILTER_REALM_TIERS.length}>
            {t('selectAll')}</PillButton>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</PillButton>
        </>
      }
    >
      <FieldGroup className="c-filter-group__realm-list">
        {REALM_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="c-filter-group__realm-block" key={t(group.title)}>
              {index > 0 ? <Separator className="c-filter-group__realm-separator" /> : null}
              <FieldSet className="c-filter-group__realm-subgroup" aria-label={t(group.title)} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="c-filter-group__realm-subgroup-title">
                  {t(group.title)}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FilterOptionGrid className="c-filter-group__realm-options">
                  {group.values.map((value) => {
                    const id = `${idPrefix}-${value}`;
                    return (
                      <Field className="c-filter-option" data-disabled={!enabled} orientation="horizontal" key={value}>
                        <Checkbox id={id} checked={selected.has(value)} disabled={!enabled} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
                        <FieldContent>
                          <FieldLabel htmlFor={id}>{value}</FieldLabel>
                        </FieldContent>
                      </Field>
                    );
                  })}
                </FilterOptionGrid>
              </FieldSet>
            </div>
          );
        })}
      </FieldGroup>
    </FilterAccordionSection>
  );
}

function AffiliationCheckboxGroup({
  selected,
  onChange,
  worlds,
  idPrefix,
}: {
  selected: Set<Affiliation>;
  onChange: (value: Set<Affiliation>) => void;
  worlds: Set<World>;
  idPrefix: string;
}) {
  const t = useTranslations(messages);
  const selectedCount = countSelectedValues(AFFILIATIONS, selected);

  return (
    <FilterAccordionSection
      title={t('affiliation')}
      countLabel={`${selectedCount}/${AFFILIATIONS.length}`}
      className="c-filter-group--affiliation"
      defaultOpen={false}
      actions={
        <>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(AFFILIATIONS))} disabled={selectedCount === AFFILIATIONS.length}>
            {t('selectAll')}</PillButton>
          <PillButton type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</PillButton>
        </>
      }
    >
      <FieldGroup className="c-filter-group__realm-list">
        {AFFILIATION_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="c-filter-group__realm-block" key={t(group.title)}>
              {index > 0 ? <Separator className="c-filter-group__realm-separator" /> : null}
              <FieldSet className="c-filter-group__realm-subgroup" aria-label={t(group.title)} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="c-filter-group__realm-subgroup-title">
                  {t(group.title)}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FilterOptionGrid className="c-filter-group__realm-options">
                  {group.values.map((value) => {
                    const id = `${idPrefix}-${value}`;
                    return (
                      <Field className="c-filter-option" data-disabled={!enabled} orientation="horizontal" key={value}>
                        <Checkbox id={id} checked={selected.has(value)} disabled={!enabled} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
                        <FieldContent>
                          <FieldLabel htmlFor={id}>{value}</FieldLabel>
                        </FieldContent>
                      </Field>
                    );
                  })}
                </FilterOptionGrid>
              </FieldSet>
            </div>
          );
        })}
      </FieldGroup>
    </FilterAccordionSection>
  );
}
