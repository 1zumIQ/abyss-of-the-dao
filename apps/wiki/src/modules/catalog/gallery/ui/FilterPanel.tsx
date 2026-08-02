import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@daoyuan/ui/field';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@daoyuan/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@daoyuan/ui/select';
import { Separator } from '@daoyuan/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@daoyuan/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import { cn } from '@daoyuan/ui/cn';
import { type ReactNode, useId, useState, useEffect } from 'react';
import {
  ArrowUpToLine,
  ChevronDown,
  Flame,
  ImageIcon,
  ListOrdered,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { VERSION_LABELS } from '@daoyuan/catalog/versioning/registry';
import { VERSION_SELECTOR_ORDER, type VersionKey } from '@daoyuan/catalog/versioning/policy';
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

export interface FilterPanelProps {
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
  version: VersionKey;
  onVersionChange: (value: VersionKey) => void;
  totalCount: number;
  resultCount: number;
  resultStatusLabel?: string;
  activeFilterCount: number;
  onResetFilters: () => void;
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
  { title: '玄天界境界', world: '玄天界', values: XUANTIAN_REALM_TIERS },
  { title: '仙界境界', world: '仙界', values: IMMORTAL_REALM_TIERS },
] as const satisfies readonly { title: string; world: World; values: readonly RealmTier[] }[];

const AFFILIATION_GROUPS = [
  { title: '玄天界势力', world: '玄天界', values: XUANTIAN_AFFILIATIONS },
  { title: '仙界势力', world: '仙界', values: IMMORTAL_AFFILIATIONS },
] as const satisfies readonly { title: string; world: World; values: readonly Affiliation[] }[];

export function FilterPanel(props: FilterPanelProps) {
  const { activeFilterCount } = props;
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
    <section
      className={`c-filter-panel ${isPinned ? 'is-pinned' : ''}`}
      aria-label="人物筛选"
    >
      <div className="c-filter-panel__toolbar">
        <SearchField
          query={props.query}
          onQueryChange={props.onQueryChange}
          onSearchIntent={props.onSearchIntent}
          onReset={props.onResetFilters}
          showReset={activeFilterCount > 0}
        />

        <div className="c-filter-panel__toolbar-status" aria-label="筛选状态与快捷操作">
          <div className="c-filter-panel__toolbar-meta" aria-label="筛选状态">
            <Badge variant="secondary">
              {props.resultStatusLabel
                ?? `${props.resultCount}/${props.totalCount} 位`}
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
        <FilterGroups {...props} idPrefix="desktop" />
      </div>
    </section>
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
  return (
    <InputGroup className="c-filter-panel__search">
      <InputGroupInput
        id="character-search"
        role="searchbox"
        aria-label="搜索人物"
        value={query}
        onFocus={onSearchIntent}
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

function MobileFilterSheet(props: FilterPanelProps & { canResetFilters: boolean }) {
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
            {props.resultStatusLabel
              ?? `当前显示 ${props.resultCount} / ${props.totalCount} 位人物`}
          </SheetDescription>
        </SheetHeader>
        <div className="c-filter-sheet__body c-scroll-region">
          <VersionControl version={props.version} onVersionChange={props.onVersionChange} />
          <FilterGroups {...props} idPrefix="mobile" />
        </div>
        <SheetFooter className="c-filter-sheet__footer">
          <Button type="button" variant="ghost" onClick={props.onResetFilters} disabled={!props.canResetFilters}>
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

/**
 * 画廊筛选面板内容:供移动端筛选 Sheet 复用,
 * 与桌面 FilterPanel 共享同一组内部控件实现。
 * 版本/排序/收藏/立绘等高频选项位于移动端折叠菜单,不在此处重复。
 */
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
  return (
    <SheetFooter className="c-filter-sheet__footer c-filter-sheet__footer--gallery">
      <Button type="button" variant="ghost" onClick={onReset} disabled={!canReset}>
        <RotateCcw data-icon="inline-start" />
        重置条件
      </Button>
      <SheetClose asChild>
        <Button type="button">完成</Button>
      </SheetClose>
    </SheetFooter>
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
        name="gallery-version"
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

function FilterGroups(props: GalleryFilterControlsProps & { idPrefix: string }) {
  return (
    <div className="c-filter-panel__groups">
      <CheckboxGroup title="性别" values={FILTER_GENDERS} allValues={GENDERS} selected={props.genders} onChange={props.onGendersChange} idPrefix={`${props.idPrefix}-gender`} />
      <CheckboxGroup title="世界" values={FILTER_WORLDS} allValues={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} idPrefix={`${props.idPrefix}-world`} />
      <RealmCheckboxGroup selected={props.realms} onChange={props.onRealmsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-realm`} />
      <AffiliationCheckboxGroup selected={props.affiliations} onChange={props.onAffiliationsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-affiliation`} />
    </div>
  );
}

const SORT_OPTIONS = [
  {
    value: 'legacy',
    label: '传统排序',
    title: '传统排序：搜索相关性、境界和中文名',
    icon: ListOrdered,
  },
  {
    value: 'discovery',
    label: '随机排序',
    title: '随机排序：稳定随机展示人物',
    icon: Shuffle,
  },
  {
    value: 'ranked',
    label: '热度周榜排序',
    title: '热度周榜排序：搜索相关性、本周热度、境界和中文名',
    icon: Flame,
  },
] as const satisfies readonly {
  value: GalleryOrderMode;
  label: string;
  title: string;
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
  const statusId = useId();
  const isPending = rankingState === 'idle' || rankingState === 'loading';
  const status = mode !== 'ranked'
    ? ''
    : isPending
      ? '热度周榜准备中'
      : rankingState === 'failed'
        ? '本周热度暂不可用'
        : '已启用热度周榜排序';

  return (
    <>
      <ToggleGroup
        type="single"
        value={mode}
        variant="outline"
        size="sm"
        spacing={0}
        className="c-filter-panel__sort-control"
        aria-label="人物排序方式"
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
          const title = isWeekly && isSelected && status ? status : option.title;

          return (
            <ToggleGroupItem
              key={option.value}
              value={option.value}
              className={cn(
                'c-filter-panel__sort-option',
                isWeekly && rankingState === 'failed' && 'is-unavailable',
              )}
              aria-label={option.label}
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
