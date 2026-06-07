import { Image, Search } from 'lucide-react';
import { GENDERS, REALM_TIERS, WORLDS, type Gender, type ImageVersion, type RealmTier, type World } from '../domain/character';

interface FilterPanelProps {
  query: string;
  onQueryChange: (value: string) => void;
  genders: Set<Gender>;
  onGendersChange: (value: Set<Gender>) => void;
  worlds: Set<World>;
  onWorldsChange: (value: Set<World>) => void;
  realms: Set<RealmTier>;
  onRealmsChange: (value: Set<RealmTier>) => void;
  favoritesOnly: boolean;
  onFavoritesOnlyChange: (value: boolean) => void;
  imageVersion: ImageVersion;
  onImageVersionChange: (value: ImageVersion) => void;
}

function toggleSetValue<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export function FilterPanel(props: FilterPanelProps) {
  return (
    <section className="filter-panel" aria-label="人物筛选">
      <label className="search-field">
        <Search aria-hidden="true" size={18} />
        <span className="sr-only">搜索人物</span>
        <input
          role="searchbox"
          aria-label="搜索人物"
          value={props.query}
          onChange={(event) => props.onQueryChange(event.target.value)}
          placeholder="搜索姓名、别名、身份、设定..."
        />
      </label>

      <div className="control-row" aria-label="图片版本">
        <Image aria-hidden="true" size={18} />
        <button type="button" className={props.imageVersion === 'v50' ? 'active' : ''} aria-pressed={props.imageVersion === 'v50'} onClick={() => props.onImageVersionChange('v50')}>
          使用 5.0 图片
        </button>
        <button type="button" className={props.imageVersion === 'v49' ? 'active' : ''} aria-pressed={props.imageVersion === 'v49'} onClick={() => props.onImageVersionChange('v49')}>
          使用 4.9 图片
        </button>
      </div>

      <div className="filter-groups">
        <CheckboxGroup title="性别" values={GENDERS} selected={props.genders} onChange={props.onGendersChange} />
        <CheckboxGroup title="世界" values={WORLDS} selected={props.worlds} onChange={props.onWorldsChange} />
        <CheckboxGroup title="境界" values={REALM_TIERS} selected={props.realms} onChange={props.onRealmsChange} />
        <label className="checkbox-pill">
          <input type="checkbox" checked={props.favoritesOnly} onChange={(event) => props.onFavoritesOnlyChange(event.target.checked)} />
          只看收藏
        </label>
      </div>
    </section>
  );
}

function CheckboxGroup<T extends string>({
  title,
  values,
  selected,
  onChange,
}: {
  title: string;
  values: readonly T[];
  selected: Set<T>;
  onChange: (value: Set<T>) => void;
}) {
  return (
    <fieldset className="checkbox-group">
      <legend>{title}</legend>
      {values.map((value) => (
        <label className="checkbox-pill" key={value}>
          <input type="checkbox" checked={selected.has(value)} onChange={() => onChange(toggleSetValue(selected, value))} />
          {value}
        </label>
      ))}
    </fieldset>
  );
}
