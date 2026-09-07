import type { OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import { OPENING_VALUE_LABELS as VALUE_LABELS } from '@/modules/content/domain/opening-preset-fields';

import './opening-preset-values.css';

export function OpeningValuePreview({ value }: Readonly<{ value: unknown }>) {
  if (typeof value === 'string' || typeof value === 'number') return <p className="c-opening-values__text">{value}</p>;
  if (!value || typeof value !== 'object') return null;
  if ('kind' in value) {
    const text = value.kind === 'fixed' && 'text' in value ? value.text : 'scene' in value ? value.scene : '';
    return <p className="c-opening-values__text">{typeof text === 'string' && text ? text : '根据人物配置生成开场'}</p>;
  }
  return (
    <dl className="c-opening-values__fields">
      {Object.entries(value).flatMap(([key, text]) => {
        const label = VALUE_LABELS[key];
        if (!label || (typeof text !== 'string' && typeof text !== 'number') || text === '') return [];
        return [<div key={key}><dt>{label}</dt><dd>{text}</dd></div>];
      })}
    </dl>
  );
}

/** Read-only preset body shared with the authoring preview's field renderer. */
export function OpeningPresetDetails({ preset }: Readonly<{ preset: OpeningPresetContent }>) {
  const { protagonist, companions, opening } = preset.values;
  const companion = preset.scope === 'partial' ? preset.values.companion : undefined;
  return (
    <div className="c-opening-values">
      {protagonist ? <section><h2>人物资料</h2><OpeningValuePreview value={protagonist} /></section> : null}
      {protagonist?.techniques?.length ? (
        <section><h2>功法</h2>{protagonist.techniques.map(({ name, ...values }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={values} /></section>
        ))}</section>
      ) : null}
      {protagonist?.fortunes?.length ? (
        <section><h2>气运</h2>{protagonist.fortunes.map(({ name, description }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={description} /></section>
        ))}</section>
      ) : null}
      {companion ? <section><h2>当前道侣资料</h2><OpeningValuePreview value={companion} /></section> : null}
      {companions?.length ? (
        <section><h2>同行道侣</h2>{companions.map(({ name, ...values }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={values} /></section>
        ))}</section>
      ) : null}
      {opening ? <section><h2>{opening.kind === 'fixed' ? '固定开场' : '开场情景'}</h2><OpeningValuePreview value={opening} /></section> : null}
    </div>
  );
}
