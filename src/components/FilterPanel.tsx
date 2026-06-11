import { type ReactNode, useId, useState, useEffect, useRef } from 'react';
import { ChevronDown, Image, RotateCcw, Search, SlidersHorizontal, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { VERSION_LABELS, type VersionKey } from '../../shared/version';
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
} from '../domain/character';

interface FilterPanelProps {
  query: string;
  onQueryChange: (value: string) => void;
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
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  totalCount: number;
  resultCount: number;
  onResetFilters: () => void;
}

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

function hasAllValues<T>(values: readonly T[], selected: Set<T>): boolean {
  return countSelectedValues(values, selected) === values.length;
}

function getActiveFilterCount(props: FilterPanelProps): number {
  return [
    props.query.trim().length > 0,
    !hasAllValues(FILTER_GENDERS, props.genders),
    !hasAllValues(FILTER_WORLDS, props.worlds),
    !hasAllValues(FILTER_REALM_TIERS, props.realms),
    !hasAllValues(AFFILIATIONS, props.affiliations),
    props.favoritesOnly,
  ].filter(Boolean).length;
}

const FILTER_GENDERS = GENDERS.filter((value) => value !== '未知') as readonly Gender[];
const FILTER_WORLDS = WORLDS.filter((value) => value !== '未知') as readonly World[];
const FILTER_REALM_TIERS = [...XUANTIAN_REALM_TIERS, ...IMMORTAL_REALM_TIERS] as readonly RealmTier[];
const VERSION_SELECTOR_ORDER = ['latest', 'v51', 'v50', 'v49'] as const satisfies readonly VersionKey[];

const REALM_GROUPS = [
  { title: '玄天界境界', world: '玄天界', values: XUANTIAN_REALM_TIERS },
  { title: '仙界境界', world: '仙界', values: IMMORTAL_REALM_TIERS },
] as const satisfies readonly { title: string; world: World; values: readonly RealmTier[] }[];

const AFFILIATION_GROUPS = [
  { title: '玄天界势力', world: '玄天界', values: XUANTIAN_AFFILIATIONS },
  { title: '仙界势力', world: '仙界', values: IMMORTAL_AFFILIATIONS },
] as const satisfies readonly { title: string; world: World; values: readonly Affiliation[] }[];

export function FilterPanel(props: FilterPanelProps) {
  const activeFilterCount = getActiveFilterCount(props);
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScroll = () => {
      setIsPinned(window.scrollY > 20);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  return (
    <section className={`filter-panel ${isPinned ? 'is-pinned' : ''}`} aria-label="人物筛选">
      <div className="filter-toolbar">
        <SearchField query={props.query} onQueryChange={props.onQueryChange} />

        <div className="filter-toolbar-status" aria-label="筛选状态与快捷操作">
          <div className="filter-toolbar-meta" aria-label="筛选状态">
            <Badge variant="secondary">
              {props.resultCount}/{props.totalCount} 位
            </Badge>
            {activeFilterCount > 0 ? (
              <Badge variant="outline" className="filter-toolbar-active-count">
                {activeFilterCount} 项筛选
              </Badge>
            ) : null}
          </div>

          <div className="filter-toolbar-actions">
            <FavoritesToggle id="toolbar-favorites-only" favoritesOnly={props.favoritesOnly} onFavoritesOnlyChange={props.onFavoritesOnlyChange} />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={props.onResetFilters}
              disabled={activeFilterCount === 0}
              aria-label="重置"
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          </div>

          <div className="filter-actions">
            <MobileFilterSheet {...props} activeFilterCount={activeFilterCount} />
          </div>
        </div>
      </div>

      <div className="filter-desktop">
        <FilterGroups {...props} idPrefix="desktop" />
      </div>
    </section>
  );
}

function SearchField({ query, onQueryChange }: { query: string; onQueryChange: (value: string) => void }) {
  return (
    <InputGroup className="filter-search">
      <InputGroupInput
        role="searchbox"
        aria-label="搜索人物"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="搜索姓名、别名、宗门/势力、设定..."
      />
      <InputGroupAddon align="inline-start" className="filter-search-icon">
        <Search aria-hidden="true" />
      </InputGroupAddon>
    </InputGroup>
  );
}

function MobileFilterSheet(props: FilterPanelProps & { activeFilterCount: number }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="mobile-filter-trigger">
          <SlidersHorizontal data-icon="inline-start" />
          筛选
          {props.activeFilterCount > 0 ? <Badge variant="secondary">{props.activeFilterCount}</Badge> : null}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" showCloseButton={false} className="filter-sheet">
        <SheetHeader>
          <SheetTitle>人物筛选</SheetTitle>
          <SheetDescription>
            当前显示 {props.resultCount} / {props.totalCount} 位人物
          </SheetDescription>
        </SheetHeader>
        <div className="filter-sheet-body">
          <VersionControl version={props.version} onVersionChange={props.onVersionChange} />
          <FilterGroups {...props} idPrefix="mobile" />
        </div>
        <SheetFooter className="filter-sheet-footer">
          <Button type="button" variant="ghost" onClick={props.onResetFilters} disabled={props.activeFilterCount === 0}>
            <RotateCcw data-icon="inline-start" />
            重置筛选
          </Button>
          <SheetClose asChild>
            <Button type="button">应用筛选</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function VersionControl({
  version,
  onVersionChange,
  label = '版本',
}: {
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  label?: string;
}) {
  const labelId = useId();
  const selectId = useId();

  return (
    <div className="image-version-control">
      <label className="control-heading" htmlFor={selectId} id={labelId}>
        <Image aria-hidden="true" />
        <span>{label}</span>
      </label>
      <Select
        value={version}
        onValueChange={(value) => {
          onVersionChange(value as VersionKey);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="image-version-select" size="sm">
          <SelectValue>{VERSION_LABELS[version]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {VERSION_SELECTOR_ORDER.map((item) => (
              <SelectItem key={item} value={item}>
                {VERSION_LABELS[item]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function FilterGroups(props: FilterPanelProps & { idPrefix: string }) {
  return (
    <div className="filter-groups">
      <CheckboxGroup title="性别" values={FILTER_GENDERS} allValues={GENDERS} selected={props.genders} onChange={props.onGendersChange} idPrefix={`${props.idPrefix}-gender`} />
      <CheckboxGroup title="世界" values={FILTER_WORLDS} allValues={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} idPrefix={`${props.idPrefix}-world`} />
      <RealmCheckboxGroup selected={props.realms} onChange={props.onRealmsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-realm`} />
      <AffiliationCheckboxGroup selected={props.affiliations} onChange={props.onAffiliationsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-affiliation`} />
    </div>
  );
}

function FavoritesToggle({
  id,
  favoritesOnly,
  onFavoritesOnlyChange,
}: {
  id: string;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
}) {
  return (
    <Button
      id={id}
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`toolbar-favorites ${favoritesOnly ? 'is-active' : ''}`}
      onClick={() => onFavoritesOnlyChange(!favoritesOnly)}
      aria-pressed={favoritesOnly}
      aria-label="收藏"
    >
      <Star aria-hidden="true" fill={favoritesOnly ? "currentColor" : "none"} />
    </Button>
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
  const panelId = useId();
  const [open, setOpen] = useState(defaultOpen);

  return (
    <FieldSet className={className ? `filter-group-card ${className}` : 'filter-group-card'} aria-label={title}>
      <FieldLegend className="sr-only">{title}</FieldLegend>
      <div className="filter-group-head">
        <Button type="button" variant="ghost" size="sm" className="filter-accordion-trigger" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
          <span className="filter-accordion-label">
            <span>{title}</span>
            <span>{countLabel}</span>
          </span>
        </Button>
        <div className="filter-group-actions">{actions}</div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="filter-accordion-toggle"
          aria-label={open ? '收起筛选组' : '展开筛选组'}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </div>
      <div id={panelId} className="filter-accordion-panel" hidden={!open}>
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
  const selectedCount = countSelectedValues(values, selected);

  return (
    <FilterAccordionSection
      title={title}
      countLabel={`${selectedCount}/${values.length}`}
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(allValues))} disabled={selectedCount === values.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </>
      }
    >
      <Separator className="filter-accordion-separator" />
      <FieldGroup data-slot="checkbox-group" className="filter-options">
        {values.map((value) => {
          const id = `${idPrefix}-${value}`;
          return (
            <Field className="filter-option" orientation="horizontal" key={value}>
              <Checkbox id={id} checked={selected.has(value)} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
              <FieldContent>
                <FieldLabel htmlFor={id}>{value}</FieldLabel>
              </FieldContent>
            </Field>
          );
        })}
      </FieldGroup>
    </FilterAccordionSection>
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
  const selectedCount = countSelectedValues(FILTER_REALM_TIERS, selected);

  return (
    <FilterAccordionSection
      title="境界"
      countLabel={`${selectedCount}/${FILTER_REALM_TIERS.length}`}
      className="realm-filter"
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(REALM_TIERS))} disabled={selectedCount === FILTER_REALM_TIERS.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </>
      }
    >
      <FieldGroup className="realm-group-list">
        {REALM_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="realm-group-block" key={group.title}>
              {index > 0 ? <Separator className="realm-separator" /> : null}
              <FieldSet className="realm-subgroup" aria-label={group.title} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="realm-subgroup-title">
                  {group.title}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FieldGroup data-slot="checkbox-group" className="filter-options realm-options">
                  {group.values.map((value) => {
                    const id = `${idPrefix}-${value}`;
                    return (
                      <Field className="filter-option" data-disabled={!enabled} orientation="horizontal" key={value}>
                        <Checkbox id={id} checked={selected.has(value)} disabled={!enabled} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
                        <FieldContent>
                          <FieldLabel htmlFor={id}>{value}</FieldLabel>
                        </FieldContent>
                      </Field>
                    );
                  })}
                </FieldGroup>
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
  const selectedCount = countSelectedValues(AFFILIATIONS, selected);

  return (
    <FilterAccordionSection
      title="宗门/势力"
      countLabel={`${selectedCount}/${AFFILIATIONS.length}`}
      className="realm-filter"
      defaultOpen={false}
      actions={
        <>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(AFFILIATIONS))} disabled={selectedCount === AFFILIATIONS.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </>
      }
    >
      <FieldGroup className="realm-group-list">
        {AFFILIATION_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="realm-group-block" key={group.title}>
              {index > 0 ? <Separator className="realm-separator" /> : null}
              <FieldSet className="realm-subgroup" aria-label={group.title} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="realm-subgroup-title">
                  {group.title}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FieldGroup data-slot="checkbox-group" className="filter-options realm-options">
                  {group.values.map((value) => {
                    const id = `${idPrefix}-${value}`;
                    return (
                      <Field className="filter-option" data-disabled={!enabled} orientation="horizontal" key={value}>
                        <Checkbox id={id} checked={selected.has(value)} disabled={!enabled} onCheckedChange={() => onChange(toggleSetValue(selected, value))} />
                        <FieldContent>
                          <FieldLabel htmlFor={id}>{value}</FieldLabel>
                        </FieldContent>
                      </Field>
                    );
                  })}
                </FieldGroup>
              </FieldSet>
            </div>
          );
        })}
      </FieldGroup>
    </FilterAccordionSection>
  );
}
