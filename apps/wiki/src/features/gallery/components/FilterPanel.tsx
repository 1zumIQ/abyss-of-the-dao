'use client';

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
import { memo, type ComponentProps, type ReactNode, useId, useState, useEffect } from 'react';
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
import { GALLERY_ORDER_MODES, type GalleryOrderMode, type GalleryPackage } from '@/features/gallery/gallery';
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
} from '@daoyuan/content/character/domain';
import type { AlternatePortraitVariant, PortraitPreferences } from '@/features/preferences/preferences';
import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from "./GalleryQuickToggles";
import { GalleryFilterPanelToggle } from "./GalleryFilterPanelToggle";

/** The Workshop gallery's package filter: its packages by title. */
export type GalleryPackageFilter = Readonly<{
  packages: readonly GalleryPackage[];
  selected: ReadonlySet<string>;
  onChange: (value: Set<string>) => void;
}>;

export interface FilterPanelProps {
  /** Shown first when the gallery filters by package. */
  packageFilter?: GalleryPackageFilter;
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

export type GalleryFilterControlsProps = Pick<
  FilterPanelProps,
  | 'packageFilter'
  | 'genders'
  | 'onGendersChange'
  | 'worlds'
  | 'onWorldsChange'
  | 'realms'
  | 'onRealmsChange'
  | 'affiliations'
  | 'onAffiliationsChange'
>;

function toggleSetValue<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function countSelectedValues<T>(values: readonly T[], selected: ReadonlySet<T>): number {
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
        className={cn('c-filter-panel', 'c-grid-reflow-sidebar', 'c-app-entrance__sidebar', isPinned && 'is-pinned', isCollapsed && 'is-collapsed')}
        aria-label={t('characterFilters')}
      >
        <div className="c-filter-panel__toolbar">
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
          <FilterGroups idPrefix="desktop" packageFilter={props.packageFilter}
            genders={props.genders} onGendersChange={props.onGendersChange}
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

/** Mobile facets keep large grouped selections separate from the compact basic controls. */
export function GalleryFilterControls(props: GalleryFilterControlsProps) {
  const t = useTranslations(messages);
  const [affiliationQuery, setAffiliationQuery] = useState('');
  const query = affiliationQuery.normalize('NFC').trim().toLocaleLowerCase();
  const affiliationGroups = AFFILIATION_GROUPS.map((group) => ({
    ...group,
    matches: group.values.filter((value) => value.toLocaleLowerCase().includes(query)),
  })).filter((group) => group.matches.length > 0);
  return (
    <Tabs defaultValue="basic" className="c-gallery-filter-controls">
      <TabsList aria-label={t('filterSections')} className="c-gallery-filter-controls__tabs">
        <TabsTrigger value="basic">{t('basicFilters')}</TabsTrigger>
        <TabsTrigger value="realms">{t('realm')}</TabsTrigger>
        <TabsTrigger value="affiliations">{t('affiliation')}</TabsTrigger>
      </TabsList>
      <TabsContent value="basic" className="c-gallery-filter-controls__panel">
        {props.packageFilter ? <PackageChoices filter={props.packageFilter} /> : null}
        <MobileChoices label={t('gender')} values={FILTER_GENDERS} allValues={GENDERS} selected={props.genders} onChange={props.onGendersChange} />
        <MobileChoices label={t('world')} values={FILTER_WORLDS} allValues={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} />
      </TabsContent>
      <TabsContent value="realms" className="c-gallery-filter-controls__panel">
        {REALM_GROUPS.map((group) => (
          <MobileChoices key={group.world} label={t(group.title)} values={group.values} selected={props.realms} onChange={props.onRealmsChange} disabled={!props.worlds.has(group.world)} />
        ))}
      </TabsContent>
      <TabsContent value="affiliations" className="c-gallery-filter-controls__panel">
        <InputGroup>
          <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput type="search" aria-label={t('searchFactions')} placeholder={t('searchFactions')} value={affiliationQuery} onChange={(event) => setAffiliationQuery(event.currentTarget.value)} />
        </InputGroup>
        {affiliationGroups.map((group) => (
          <MobileChoices key={group.world} label={t(group.title)} values={group.matches} allValues={group.values} selected={props.affiliations} onChange={props.onAffiliationsChange} disabled={!props.worlds.has(group.world)} />
        ))}
        {query && affiliationGroups.length === 0 ? <p role="status" className="c-gallery-filter-controls__empty">{t('noMatchingFactions')}</p> : null}
      </TabsContent>
    </Tabs>
  );
}

/** Labels an option by its value unless a gallery names it otherwise, as its Unknown option. */
function optionText<T extends string>(value: T): string {
  return value;
}

function MobileChoices<T extends string>({ label, values, allValues = values, selected, onChange, disabled = false, optionLabel = optionText }: {
  label: string;
  values: readonly T[];
  allValues?: readonly T[];
  selected: ReadonlySet<T>;
  onChange: (value: Set<T>) => void;
  disabled?: boolean;
  optionLabel?: (value: T) => string;
}) {
  const t = useTranslations(messages);
  const countValues = allValues.filter((value) => value !== '未知');
  const selectedCount = countSelectedValues(countValues, selected);
  function updateGroup(select: boolean) {
    const next = new Set(selected);
    for (const value of allValues) {
      if (select) next.add(value);
      else next.delete(value);
    }
    onChange(next);
  }
  return (
    <FilterSheetSection label={`${label} · ${selectedCount}/${countValues.length}`} actions={<>
        <Button type="button" variant="ghost" size="xs" disabled={disabled || selectedCount === countValues.length} onClick={() => updateGroup(true)}>{t('selectAll')}</Button>
        <Button type="button" variant="ghost" size="xs" disabled={disabled || selectedCount === 0} onClick={() => updateGroup(false)}>{t('clear')}</Button>
      </>}>
      <div className="c-filter-choices">
        {values.map((value) => <button type="button" key={value} className="c-filter-choices__item" aria-pressed={selected.has(value)} disabled={disabled} onClick={() => onChange(toggleSetValue(selected, value))}>{optionLabel(value)}</button>)}
      </div>
    </FilterSheetSection>
  );
}

function usePackageLabels(packages: readonly GalleryPackage[]) {
  const t = useTranslations(messages);
  const titles = new Map(packages.map(({ packageId, title }) => [packageId, title]));
  return {
    title: t('package'),
    values: packages.map(({ packageId }) => packageId),
    optionLabel: (packageId: string) => titles.get(packageId) ?? packageId,
  };
}

function PackageChoices({ filter }: { filter: GalleryPackageFilter }) {
  const { title, values, optionLabel } = usePackageLabels(filter.packages);
  return <MobileChoices label={title} values={values} selected={filter.selected} onChange={filter.onChange} optionLabel={optionLabel} />;
}

function PackageCheckboxGroup({ filter, idPrefix }: { filter: GalleryPackageFilter; idPrefix: string }) {
  const { title, values, optionLabel } = usePackageLabels(filter.packages);
  return <CheckboxGroup title={title} values={values} selected={filter.selected} onChange={filter.onChange} idPrefix={idPrefix} optionLabel={optionLabel} />;
}

const FilterGroups = memo(function FilterGroups(props: GalleryFilterControlsProps & { idPrefix: string }) {
  const t = useTranslations(messages);
  return (
    <div className="c-filter-panel__groups">
      {props.packageFilter ? <PackageCheckboxGroup filter={props.packageFilter} idPrefix={`${props.idPrefix}-package`} /> : null}
      <CheckboxGroup title={t('gender')} values={FILTER_GENDERS} allValues={GENDERS} selected={props.genders} onChange={props.onGendersChange} idPrefix={`${props.idPrefix}-gender`} />
      <CheckboxGroup title={t('world')} values={FILTER_WORLDS} allValues={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} idPrefix={`${props.idPrefix}-world`} />
      <WorldGroupedCheckboxGroup title={t('realm')} groups={REALM_GROUPS} values={FILTER_REALM_TIERS} allValues={REALM_TIERS} className="c-filter-group--realm" selected={props.realms} onChange={props.onRealmsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-realm`} />
      <WorldGroupedCheckboxGroup title={t('affiliation')} groups={AFFILIATION_GROUPS} values={AFFILIATIONS} className="c-filter-group--affiliation" defaultOpen={false} selected={props.affiliations} onChange={props.onAffiliationsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-affiliation`} />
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
        <Button type="button" variant="ghost" size="sm" className="c-filter-group__accordion-trigger" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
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
          aria-label={open ? t('collapseFilterGroup') : t('expandFilterGroup')}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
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
  optionLabel = optionText,
}: {
  title: string;
  values: readonly T[];
  allValues?: readonly T[];
  selected: ReadonlySet<T>;
  onChange: (value: Set<T>) => void;
  idPrefix: string;
  optionLabel?: (value: T) => string;
}) {
  const t = useTranslations(messages);
  const selectedCount = countSelectedValues(values, selected);

  return (
    <FilterAccordionSection
      title={title}
      countLabel={`${selectedCount}/${values.length}`}
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set(allValues))} disabled={selectedCount === values.length}>
            {t('selectAll')}</Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</Button>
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
                <FieldLabel htmlFor={id}>{optionLabel(value)}</FieldLabel>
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

function WorldGroupedCheckboxGroup<T extends string>({
  title,
  groups,
  values,
  allValues = values,
  className,
  defaultOpen,
  selected,
  onChange,
  worlds,
  idPrefix,
}: {
  title: string;
  groups: readonly { title: keyof typeof messages.en; world: World; values: readonly T[] }[];
  values: readonly T[];
  allValues?: readonly T[];
  className: string;
  defaultOpen?: boolean;
  selected: Set<T>;
  onChange: (value: Set<T>) => void;
  worlds: Set<World>;
  idPrefix: string;
}) {
  const t = useTranslations(messages);
  const selectedCount = countSelectedValues(values, selected);

  return (
    <FilterAccordionSection
      title={title}
      countLabel={`${selectedCount}/${values.length}`}
      className={className}
      defaultOpen={defaultOpen}
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set(allValues))} disabled={selectedCount === values.length}>
            {t('selectAll')}</Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            {t('clear')}</Button>
        </>
      }
    >
      <FieldGroup className="c-filter-group__realm-list">
        {groups.map((group, index) => {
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
