import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';

import { OpeningCompanionFields, OpeningTextField } from './OpeningTextFields';

export function nextOpeningItemName(label: string, existing: readonly { name: string }[]): string {
  const names = new Set(existing.map((item) => item.name.trim()));
  const base = label.slice(0, 128).replace(/[\uD800-\uDBFF]$/u, '');
  let suffix = 1;
  let name = base;
  while (names.has(name)) name = `${base.slice(0, 116).replace(/[\uD800-\uDBFF]$/u, '')} ${++suffix}`;
  return name;
}

function moveItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const result = [...items];
  const destination = index + direction;
  if (destination < 0 || destination >= items.length) return result;
  [result[index], result[destination]] = [result[destination]!, result[index]!];
  return result;
}

function OpeningItemActions({ name, index, count, disabled, onMove, onCopy, onDelete }: Readonly<{
  name: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (direction: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
}>) {
  return (
    <div className="c-opening-item__actions">
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === 0} aria-label={`上移${name}`} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === count - 1} aria-label={`下移${name}`} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={`复制${name}`} onClick={onCopy}><Copy aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={`删除${name}`} onClick={onDelete}><Trash2 aria-hidden="true" /></Button>
    </div>
  );
}

export function OpeningListPresence({ title, included, disabled, onChange }: Readonly<{
  title: string;
  included: boolean;
  disabled: boolean;
  onChange: (included: boolean) => void;
}>) {
  return (
    <label className="c-opening-field__include">
      <Checkbox aria-label={`包含${title}`} checked={included} disabled={disabled} onCheckedChange={(checked) => onChange(checked === true)} />
      <span>包含{title}</span>
    </label>
  );
}

export function OpeningFortuneFields({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Fortune[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Fortune[]) => void;
}>) {
  return (
    <div className="c-opening-items">
      {value.map((item, index) => (
        <section key={index} className="c-opening-item" aria-label={`气运 ${index + 1}`}>
          <div className="c-opening-item__head">
            <h4>气运 {index + 1}</h4>
            <OpeningItemActions name={`气运 ${index + 1}`} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(`${item.name} 副本`, value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <OpeningTextField id={`${idPrefix}-${index}-name`} label={`气运 ${index + 1} 名称`} maxLength={128} value={item.name} disabled={disabled} onChange={(name) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...candidate, name: name ?? '' } : candidate))} />
          <OpeningTextField id={`${idPrefix}-${index}-description`} label={`气运 ${index + 1} 效果`} value={item.description} paragraph disabled={disabled} onChange={(description) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...candidate, description: description ?? '' } : candidate))} />
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName('新气运', value), description: '' }])}>添加气运</Button>
    </div>
  );
}

export function OpeningTechniqueFields({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Technique[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Technique[]) => void;
}>) {
  function update(index: number, change: Partial<Technique>, remove?: 'type' | 'realm' | 'proficiency') {
    onChange(value.map((candidate, itemIndex) => {
      if (itemIndex !== index) return candidate;
      const next = { ...candidate, ...change };
      if (remove) delete next[remove];
      return next;
    }));
  }
  return (
    <div className="c-opening-items">
      {value.map((item, index) => (
        <section key={index} className="c-opening-item" aria-label={`功法 ${index + 1}`}>
          <div className="c-opening-item__head">
            <h4>功法 {index + 1}</h4>
            <OpeningItemActions name={`功法 ${index + 1}`} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(`${item.name} 副本`, value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <div className="c-opening-fields">
            <OpeningTextField id={`${idPrefix}-${index}-name`} label={`功法 ${index + 1} 名称`} maxLength={128} value={item.name} disabled={disabled} onChange={(name) => update(index, { name: name ?? '' })} />
            <OpeningTextField id={`${idPrefix}-${index}-type`} label={`功法 ${index + 1} 类型`} value={item.type} optional disabled={disabled} onChange={(type) => update(index, type === undefined ? {} : { type }, type === undefined ? 'type' : undefined)} />
            <OpeningTextField id={`${idPrefix}-${index}-realm`} label={`功法 ${index + 1} 境界`} value={item.realm} optional disabled={disabled} onChange={(realm) => update(index, realm === undefined ? {} : { realm }, realm === undefined ? 'realm' : undefined)} />
            <Field>
              <div className="c-opening-field__label">
                <FieldLabel htmlFor={`${idPrefix}-${index}-proficiency`}>熟练度</FieldLabel>
                <OpeningListPresence title={`功法 ${index + 1} 熟练度`} included={item.proficiency !== undefined} disabled={disabled} onChange={(included) => update(index, included ? { proficiency: 0 } : {}, included ? undefined : 'proficiency')} />
              </div>
              <Input id={`${idPrefix}-${index}-proficiency`} aria-label={`功法 ${index + 1} 熟练度`} type="number" min={0} max={100} step="any" value={item.proficiency ?? ''} disabled={disabled || item.proficiency === undefined} onChange={(event) => {
                const proficiency = event.currentTarget.valueAsNumber;
                if (Number.isFinite(proficiency)) update(index, { proficiency });
              }} />
            </Field>
            <OpeningTextField id={`${idPrefix}-${index}-description`} label={`功法 ${index + 1} 描述`} value={item.description} paragraph disabled={disabled} onChange={(description) => update(index, { description: description ?? '' })} />
          </div>
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName('新功法', value), description: '' }])}>添加功法</Button>
    </div>
  );
}

export function OpeningCompanionList({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Companion[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Companion[]) => void;
}>) {
  return (
    <div className="c-opening-items">
      {value.map((item, index) => (
        <section key={index} className="c-opening-item" aria-label={`道侣 ${index + 1}`}>
          <div className="c-opening-item__head">
            <h4>道侣 {index + 1}</h4>
            <OpeningItemActions name={`道侣 ${index + 1}`} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(`${item.name} 副本`, value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <OpeningCompanionFields idPrefix={`${idPrefix}-${index}`} value={item} disabled={disabled} partial={false} onChange={(next) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...next, name: next.name ?? '' } : candidate))} />
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName('新道侣', value) }])}>添加道侣</Button>
    </div>
  );
}
