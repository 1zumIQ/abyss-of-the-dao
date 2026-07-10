import { type ReactNode, useId, useState, useEffect } from 'react';
import { ArrowUpToLine, ChevronDown, Flame, Image as ImageIcon, RotateCcw, Search, SlidersHorizontal, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER, type VersionKey } from '../config/versions';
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
  type PortraitVariant,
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
  weeklySortEnabled: boolean;
  weeklySortState: 'idle' | 'loading' | 'ready' | 'failed';
  onWeeklySortEnabledChange: (value: boolean) => void;
  defaultPortraitVariant: PortraitVariant;
  onDefaultPortraitVariantChange: (value: PortraitVariant) => void;
  hasPortraitVariants: boolean;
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
  const hasNonDefaultView = activeFilterCount > 0 || props.weeklySortEnabled;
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

  function handleScrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <section className={`c-filter-panel ${isPinned ? 'is-pinned' : ''}`} aria-label="人物筛选">
      <div className="c-filter-panel__toolbar">
        <SearchField
          query={props.query}
          onQueryChange={props.onQueryChange}
          onReset={props.onResetFilters}
          showReset={activeFilterCount > 0}
        />

        <div className="c-filter-panel__toolbar-status" aria-label="筛选状态与快捷操作">
          <div className="c-filter-panel__toolbar-meta" aria-label="筛选状态">
            <Badge variant="secondary">
              {props.resultCount}/{props.totalCount} 位
            </Badge>
            {activeFilterCount > 0 ? (
              <Badge variant="outline" className="c-filter-panel__active-count">
                {activeFilterCount} 项筛选
              </Badge>
            ) : null}
          </div>

          <div className="c-filter-panel__toolbar-actions">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="c-filter-panel__scroll-top"
              onClick={handleScrollToTop}
              aria-label="返回顶部"
              title="返回顶部"
            >
              <ArrowUpToLine aria-hidden="true" />
            </Button>
            <PortraitDefaultToggle
              defaultPortraitVariant={props.defaultPortraitVariant}
              onDefaultPortraitVariantChange={props.onDefaultPortraitVariantChange}
              disabled={!props.hasPortraitVariants}
            />
            <WeeklySortToggle
              enabled={props.weeklySortEnabled}
              state={props.weeklySortState}
              onEnabledChange={props.onWeeklySortEnabledChange}
            />
            <FavoritesToggle id="toolbar-favorites-only" favoritesOnly={props.favoritesOnly} onFavoritesOnlyChange={props.onFavoritesOnlyChange} />
          </div>

          <div className="c-filter-panel__actions">
            <MobileFilterSheet {...props} activeFilterCount={activeFilterCount} hasNonDefaultView={hasNonDefaultView} />
          </div>
        </div>
      </div>

      <div className="c-filter-panel__desktop">
        <FilterGroups {...props} idPrefix="desktop" />
      </div>
    </section>
  );
}

interface SearchFieldProps {
  query: string;
  onQueryChange: (value: string) => void;
  onReset: () => void;
  showReset: boolean;
}

function SearchField({ query, onQueryChange, onReset, showReset }: SearchFieldProps) {
  return (
    <InputGroup className="c-filter-panel__search">
      <InputGroupInput
        role="searchbox"
        aria-label="搜索人物"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="搜索姓名、别名、宗门/势力、设定..."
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
            aria-label="重置"
            title="重置筛选和搜索"
          >
            <RotateCcw aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

function MobileFilterSheet(props: FilterPanelProps & { activeFilterCount: number; hasNonDefaultView: boolean }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="c-filter-panel__mobile-filter-trigger">
          <SlidersHorizontal data-icon="inline-start" />
          筛选
          {props.activeFilterCount > 0 ? <Badge variant="secondary">{props.activeFilterCount}</Badge> : null}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" showCloseButton={false} className="c-filter-sheet">
        <SheetHeader>
          <SheetTitle>人物筛选</SheetTitle>
          <SheetDescription>
            当前显示 {props.resultCount} / {props.totalCount} 位人物
          </SheetDescription>
        </SheetHeader>
        <div className="c-filter-sheet__body">
          <VersionControl version={props.version} onVersionChange={props.onVersionChange} />
          <FilterGroups {...props} idPrefix="mobile" />
        </div>
        <SheetFooter className="c-filter-sheet__footer">
          <Button type="button" variant="ghost" onClick={props.onResetFilters} disabled={!props.hasNonDefaultView}>
            <RotateCcw data-icon="inline-start" />
            重置条件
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
    <div className="c-image-version-control">
      <label className="c-image-version-control__heading" htmlFor={selectId} id={labelId}>
        <ImageIcon aria-hidden="true" />
        <span>{label}</span>
      </label>
      <Select
        value={version}
        onValueChange={(value) => {
          onVersionChange(value as VersionKey);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="c-image-version-control__select" size="sm">
          <SelectValue>{VERSION_LABELS[version]}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" className="min-w-0 w-(--radix-select-trigger-width)">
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
    <div className="c-filter-panel__groups">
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
      className={`c-filter-panel__favorites ${favoritesOnly ? 'is-active' : ''}`}
      onClick={() => onFavoritesOnlyChange(!favoritesOnly)}
      aria-pressed={favoritesOnly}
      aria-label="收藏"
    >
      <Star aria-hidden="true" fill={favoritesOnly ? "currentColor" : "none"} />
    </Button>
  );
}

function WeeklySortToggle({
  enabled,
  state,
  onEnabledChange,
}: {
  enabled: boolean;
  state: FilterPanelProps['weeklySortState'];
  onEnabledChange: (value: boolean) => void;
}) {
  const statusId = useId();
  const status = !enabled
    ? ''
    : state === 'loading'
      ? '本周热度加载中'
      : state === 'failed'
        ? '本周热度暂不可用'
        : '已按本周热度排序';

  return (
    <>
      <Button
        id="toolbar-weekly-sort"
        type="button"
        role="switch"
        variant="ghost"
        size="icon-sm"
        className={[
          'c-filter-panel__weekly-sort',
          enabled ? 'is-active' : '',
          enabled && state === 'failed' ? 'is-unavailable' : '',
        ].filter(Boolean).join(' ')}
        onClick={() => onEnabledChange(!enabled)}
        aria-checked={enabled}
        aria-busy={enabled && state === 'loading'}
        aria-describedby={status ? statusId : undefined}
        aria-label="按本周热度排序"
        title={status || '按本周热度排序'}
      >
        <Flame aria-hidden="true" fill={enabled ? 'currentColor' : 'none'} />
      </Button>
      {status ? <span id={statusId} className="sr-only" aria-live="polite">{status}</span> : null}
    </>
  );
}

function PortraitDefaultToggle({
  defaultPortraitVariant,
  onDefaultPortraitVariantChange,
  disabled,
}: {
  defaultPortraitVariant: PortraitVariant;
  onDefaultPortraitVariantChange: (value: PortraitVariant) => void;
  disabled: boolean;
}) {
  const prefersFemale = defaultPortraitVariant === 'female';
  const label = disabled
    ? '当前版本暂无女版立绘'
    : prefersFemale
      ? '立绘默认显示女版'
      : '立绘默认显示男版';

  return (
    <Button
      id="toolbar-portrait-default"
      type="button"
      variant="ghost"
      size="icon-sm"
      className={`c-filter-panel__portrait-default ${prefersFemale ? 'is-active' : ''}`}
      onClick={() => onDefaultPortraitVariantChange(prefersFemale ? 'male' : 'female')}
      aria-pressed={prefersFemale}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      <span className="c-filter-panel__portrait-default-flip" aria-hidden="true">
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--male">♂</span>
        <span className="c-filter-panel__portrait-default-face c-filter-panel__portrait-default-face--female">♀</span>
      </span>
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
          aria-label={open ? '收起筛选组' : '展开筛选组'}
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
      <Separator className="c-filter-group__accordion-separator" />
      <FieldGroup data-slot="checkbox-group" className="c-filter-group__options">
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
      className="c-filter-group--realm"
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
      <FieldGroup className="c-filter-group__realm-list">
        {REALM_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="c-filter-group__realm-block" key={group.title}>
              {index > 0 ? <Separator className="c-filter-group__realm-separator" /> : null}
              <FieldSet className="c-filter-group__realm-subgroup" aria-label={group.title} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="c-filter-group__realm-subgroup-title">
                  {group.title}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FieldGroup data-slot="checkbox-group" className="c-filter-group__options c-filter-group__realm-options">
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
      className="c-filter-group--affiliation"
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
      <FieldGroup className="c-filter-group__realm-list">
        {AFFILIATION_GROUPS.map((group, index) => {
          const enabled = worlds.has(group.world);
          const groupSelectedCount = countSelectedValues(group.values, selected);

          return (
            <div className="c-filter-group__realm-block" key={group.title}>
              {index > 0 ? <Separator className="c-filter-group__realm-separator" /> : null}
              <FieldSet className="c-filter-group__realm-subgroup" aria-label={group.title} data-disabled={!enabled} disabled={!enabled}>
                <FieldLegend variant="label" className="c-filter-group__realm-subgroup-title">
                  {group.title}
                  <span>{groupSelectedCount}/{group.values.length}</span>
                </FieldLegend>
                <FieldGroup data-slot="checkbox-group" className="c-filter-group__options c-filter-group__realm-options">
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
                </FieldGroup>
              </FieldSet>
            </div>
          );
        })}
      </FieldGroup>
    </FilterAccordionSection>
  );
}
