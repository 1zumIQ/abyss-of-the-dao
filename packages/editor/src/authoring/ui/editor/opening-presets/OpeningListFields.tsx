'use client';
import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import {
  OPENING_NAME_MAX_LENGTH,
  type Companion,
  type Fortune,
  type Technique,
} from '@daoyuan/domain/opening/contracts';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';

import { OpeningCompanionFields, OpeningTextField } from './OpeningTextFields';

function nextOpeningItemName(label: string, existing: readonly { name: string }[]): string {
  const names = new Set(existing.map((item) => item.name.trim()));
  const base = truncateCodePoints(label, OPENING_NAME_MAX_LENGTH).trimEnd();
  let suffix = 1;
  let name = base;
  while (names.has(name)) {
    const ending = ` ${++suffix}`;
    name = truncateCodePoints(base, OPENING_NAME_MAX_LENGTH - codePointLength(ending)).trimEnd() + ending;
  }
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
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-opening-item__actions">
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === 0} aria-label={translateCopy("openingitemactions.moveUp", { value1: String(name) })} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === count - 1} aria-label={translateCopy("openingitemactions.moveDown", { value1: String(name) })} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={translateCopy("openingitemactions.copy", { value1: String(name) })} onClick={onCopy}><Copy aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={translateCopy("openingitemactions.delete", { value1: String(name) })} onClick={onDelete}><Trash2 aria-hidden="true" /></Button>
    </div>
  );
}

export function OpeningListPresence({ title, included, disabled, onChange }: Readonly<{
  title: string;
  included: boolean;
  disabled: boolean;
  onChange: (included: boolean) => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <label className="c-opening-field__include">
      <Checkbox aria-label={translateCopy("openinglistpresence.includes", { value1: String(title) })} checked={included} disabled={disabled} onCheckedChange={(checked) => onChange(checked === true)} />
      <span>{translateCopy("openinglistpresence.includes", { value1: title })}</span>
    </label>
  );
}

export function OpeningFortuneFields({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Fortune[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Fortune[]) => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-opening-items">
      {value.map((item, index) => (
        <section key={index} className="c-opening-item" aria-label={translateCopy("openingfortunefields.fortune", { value1: String(index + 1) })}>
          <div className="c-opening-item__head">
            <h4>{translateCopy("openingfortunefields.fortune", { value1: String(index + 1) })}</h4>
            <OpeningItemActions name={translateCopy("openingfortunefields.fortune", { value1: String(index + 1) })} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(translateCopy("openingpresetsworkspace.copy", { value1: String(item.name) }), value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <OpeningTextField id={`${idPrefix}-${index}-name`} label={translateCopy("openingfortunefields.fortuneName", { value1: String(index + 1) })} maxLength={OPENING_NAME_MAX_LENGTH} value={item.name} disabled={disabled} onChange={(name) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...candidate, name: name ?? '' } : candidate))} />
          <OpeningTextField id={`${idPrefix}-${index}-description`} label={translateCopy("openingfortunefields.fortuneEffect", { value1: String(index + 1) })} value={item.description} paragraph disabled={disabled} onChange={(description) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...candidate, description: description ?? '' } : candidate))} />
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName(translateCopy("openingfortunefields.newFortune"), value), description: '' }])}>{translateCopy("addFortune")}</Button>
    </div>
  );
}

export function OpeningTechniqueFields({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Technique[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Technique[]) => void;
}>) {
  const translateCopy = useTranslations(messages);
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
        <section key={index} className="c-opening-item" aria-label={translateCopy("openingtechniquefields.technique", { value1: String(index + 1) })}>
          <div className="c-opening-item__head">
            <h4>{translateCopy("openingtechniquefields.technique", { value1: String(index + 1) })}</h4>
            <OpeningItemActions name={translateCopy("openingtechniquefields.technique", { value1: String(index + 1) })} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(translateCopy("openingpresetsworkspace.copy", { value1: String(item.name) }), value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <div className="c-opening-fields">
            <OpeningTextField id={`${idPrefix}-${index}-name`} label={translateCopy("openingtechniquefields.techniqueName", { value1: String(index + 1) })} maxLength={OPENING_NAME_MAX_LENGTH} value={item.name} disabled={disabled} onChange={(name) => update(index, { name: name ?? '' })} />
            <OpeningTextField id={`${idPrefix}-${index}-type`} label={translateCopy("openingtechniquefields.techniqueType", { value1: String(index + 1) })} value={item.type} optional disabled={disabled} onChange={(type) => update(index, type === undefined ? {} : { type }, type === undefined ? 'type' : undefined)} />
            <OpeningTextField id={`${idPrefix}-${index}-realm`} label={translateCopy("openingtechniquefields.techniqueRealm", { value1: String(index + 1) })} value={item.realm} optional disabled={disabled} onChange={(realm) => update(index, realm === undefined ? {} : { realm }, realm === undefined ? 'realm' : undefined)} />
            <Field>
              <div className="c-opening-field__label">
                <FieldLabel htmlFor={`${idPrefix}-${index}-proficiency`}>{translateCopy("proficiency")}</FieldLabel>
                <OpeningListPresence title={translateCopy("openingtechniquefields.techniqueProficiency", { value1: String(index + 1) })} included={item.proficiency !== undefined} disabled={disabled} onChange={(included) => update(index, included ? { proficiency: 0 } : {}, included ? undefined : 'proficiency')} />
              </div>
              <Input id={`${idPrefix}-${index}-proficiency`} aria-label={translateCopy("openingtechniquefields.techniqueProficiency", { value1: String(index + 1) })} type="number" min={0} max={100} step="any" value={item.proficiency ?? ''} disabled={disabled || item.proficiency === undefined} onChange={(event) => {
                const proficiency = event.currentTarget.valueAsNumber;
                if (Number.isFinite(proficiency)) update(index, { proficiency });
              }} />
            </Field>
            <OpeningTextField id={`${idPrefix}-${index}-description`} label={translateCopy("openingtechniquefields.techniqueDescription", { value1: String(index + 1) })} value={item.description} paragraph disabled={disabled} onChange={(description) => update(index, { description: description ?? '' })} />
          </div>
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName(translateCopy("openingtechniquefields.newTechnique"), value), description: '' }])}>{translateCopy("addTechnique")}</Button>
    </div>
  );
}

export function OpeningCompanionList({ value, disabled, idPrefix, onChange }: Readonly<{
  value: readonly Companion[];
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Companion[]) => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-opening-items">
      {value.map((item, index) => (
        <section key={index} className="c-opening-item" aria-label={translateCopy("openingcompanionlist.daoCompanion", { value1: String(index + 1) })}>
          <div className="c-opening-item__head">
            <h4>{translateCopy("openingcompanionlist.daoCompanion", { value1: String(index + 1) })}</h4>
            <OpeningItemActions name={translateCopy("openingcompanionlist.daoCompanion", { value1: String(index + 1) })} index={index} count={value.length} disabled={disabled}
              onMove={(direction) => onChange(moveItem(value, index, direction))}
              onCopy={() => onChange([...value, { ...item, name: nextOpeningItemName(translateCopy("openingpresetsworkspace.copy", { value1: String(item.name) }), value) }])}
              onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            />
          </div>
          <OpeningCompanionFields idPrefix={`${idPrefix}-${index}`} value={item} disabled={disabled} partial={false} onChange={(next) => onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...next, name: next.name ?? '' } : candidate))} />
        </section>
      ))}
      <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...value, { name: nextOpeningItemName(translateCopy("openingcompanionlist.newDaoCompanion"), value) }])}>{translateCopy("addDaoCompanion")}</Button>
    </div>
  );
}
