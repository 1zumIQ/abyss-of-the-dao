import { useId } from 'react';
import { Image, RotateCcw, Search, SlidersHorizontal, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
  AFFILIATIONS,
  GENDERS,
  IMMORTAL_AFFILIATIONS,
  IMMORTAL_REALM_TIERS,
  REALM_TIERS,
  UNKNOWN_REALM_TIERS,
  WORLDS,
  XUANTIAN_AFFILIATIONS,
  XUANTIAN_REALM_TIERS,
  type Affiliation,
  type Gender,
  type ImageVersion,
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
  imageVersion: ImageVersion;
  onImageVersionChange: (value: ImageVersion) => void;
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

function getActiveFilterCount(props: FilterPanelProps): number {
  return [
    props.query.trim().length > 0,
    props.genders.size !== GENDERS.length,
    props.worlds.size !== WORLDS.length,
    props.realms.size !== REALM_TIERS.length,
    props.affiliations.size !== AFFILIATIONS.length,
    props.favoritesOnly,
  ].filter(Boolean).length;
}

const IMAGE_VERSION_LABELS: Record<ImageVersion, string> = {
  v50: '5.0',
  v49: '4.9',
};

const REALM_GROUPS = [
  { title: '玄天界境界', world: '玄天界', values: XUANTIAN_REALM_TIERS },
  { title: '仙界境界', world: '仙界', values: IMMORTAL_REALM_TIERS },
  { title: '未知境界', world: '未知', values: UNKNOWN_REALM_TIERS },
] as const satisfies readonly { title: string; world: World; values: readonly RealmTier[] }[];

const AFFILIATION_GROUPS = [
  { title: '玄天界势力', world: '玄天界', values: XUANTIAN_AFFILIATIONS },
  { title: '仙界势力', world: '仙界', values: IMMORTAL_AFFILIATIONS },
] as const satisfies readonly { title: string; world: World; values: readonly Affiliation[] }[];

export function FilterPanel(props: FilterPanelProps) {
  const activeFilterCount = getActiveFilterCount(props);

  return (
    <section className="filter-panel" aria-label="人物筛选">
      <div className="filter-toolbar">
        <SearchField query={props.query} onQueryChange={props.onQueryChange} />

        <div className="filter-toolbar-meta" aria-label="筛选状态">
          <Badge variant="secondary">
            {props.resultCount}/{props.totalCount} 位
          </Badge>
          {activeFilterCount > 0 ? <Badge variant="outline">{activeFilterCount} 项筛选</Badge> : null}
        </div>

        <div className="filter-actions">
          <Button type="button" variant="ghost" size="sm" onClick={props.onResetFilters} disabled={activeFilterCount === 0}>
            <RotateCcw data-icon="inline-start" />
            重置
          </Button>
          <MobileFilterSheet {...props} activeFilterCount={activeFilterCount} />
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
          <ImageVersionControl imageVersion={props.imageVersion} onImageVersionChange={props.onImageVersionChange} />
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

export function ImageVersionControl({ imageVersion, onImageVersionChange }: { imageVersion: ImageVersion; onImageVersionChange: (value: ImageVersion) => void }) {
  const labelId = useId();
  const selectId = useId();

  return (
    <div className="image-version-control">
      <label className="control-heading" htmlFor={selectId} id={labelId}>
        <Image aria-hidden="true" />
        <span>图片版本</span>
      </label>
      <Select
        value={imageVersion}
        onValueChange={(value) => {
          onImageVersionChange(value as ImageVersion);
        }}
      >
        <SelectTrigger id={selectId} aria-labelledby={labelId} className="image-version-select" size="sm">
          <SelectValue>{IMAGE_VERSION_LABELS[imageVersion]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="v50">5.0</SelectItem>
            <SelectItem value="v49">4.9</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function FilterGroups(props: FilterPanelProps & { idPrefix: string }) {
  return (
    <div className="filter-groups">
      <CheckboxGroup title="性别" values={GENDERS} selected={props.genders} onChange={props.onGendersChange} idPrefix={`${props.idPrefix}-gender`} />
      <CheckboxGroup title="世界" values={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} idPrefix={`${props.idPrefix}-world`} />
      <RealmCheckboxGroup selected={props.realms} onChange={props.onRealmsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-realm`} />
      <AffiliationCheckboxGroup selected={props.affiliations} onChange={props.onAffiliationsChange} worlds={props.worlds} idPrefix={`${props.idPrefix}-affiliation`} />
      <FieldSet className="filter-group-card favorites-filter">
        <FieldLegend>收藏</FieldLegend>
        <Field orientation="horizontal">
          <Checkbox id={`${props.idPrefix}-favorites-only`} checked={props.favoritesOnly} onCheckedChange={(checked) => props.onFavoritesOnlyChange(checked === true)} />
          <FieldContent>
            <FieldLabel htmlFor={`${props.idPrefix}-favorites-only`}>
              <Star aria-hidden="true" />
              只看收藏
            </FieldLabel>
          </FieldContent>
        </Field>
      </FieldSet>
    </div>
  );
}

function CheckboxGroup<T extends string>({
  title,
  values,
  selected,
  onChange,
  idPrefix,
}: {
  title: string;
  values: readonly T[];
  selected: Set<T>;
  onChange: (value: Set<T>) => void;
  idPrefix: string;
}) {
  const selectedCount = selected.size;

  return (
    <FieldSet className="filter-group-card" aria-label={title}>
      <div className="filter-group-head">
        <FieldLegend>
          {title}
          <span>{selectedCount}/{values.length}</span>
        </FieldLegend>
        <div className="filter-group-actions">
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(values))} disabled={selectedCount === values.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </div>
      </div>
      <Separator />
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
    </FieldSet>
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
  const selectedCount = selected.size;

  return (
    <FieldSet className="filter-group-card realm-filter" aria-label="境界">
      <div className="filter-group-head">
        <FieldLegend>
          境界
          <span>{selectedCount}/{REALM_TIERS.length}</span>
        </FieldLegend>
        <div className="filter-group-actions">
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(REALM_TIERS))} disabled={selectedCount === REALM_TIERS.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </div>
      </div>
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
    </FieldSet>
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
  const selectedCount = selected.size;

  return (
    <FieldSet className="filter-group-card realm-filter" aria-label="宗门/势力">
      <div className="filter-group-head">
        <FieldLegend>
          宗门/势力
          <span>{selectedCount}/{AFFILIATIONS.length}</span>
        </FieldLegend>
        <div className="filter-group-actions">
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(setAllValues(AFFILIATIONS))} disabled={selectedCount === AFFILIATIONS.length}>
            全选
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(new Set())} disabled={selectedCount === 0}>
            清空
          </Button>
        </div>
      </div>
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
    </FieldSet>
  );
}
