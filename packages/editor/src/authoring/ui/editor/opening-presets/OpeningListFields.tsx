'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  OPENING_PROFICIENCY_MAX,
  OPENING_PROFICIENCY_MIN,
  openingNameKey,
  type Companion,
  type Fortune,
  type Technique,
} from '@daoyuan/domain/opening/contracts';
import { Button } from '@daoyuan/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@daoyuan/ui/dropdown-menu';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { ChevronDown, ChevronUp, Copy, Plus, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';

import { messages } from './messages';
import { IncludeBox, initialOf, insertAfter, moveItem, nextOpeningItemName, Tip } from './opening-ui';

/** The section head of a list: the include box of a partial combination, the title, then a note and the count. */
function ListSectionHead({ headingId, title, count, note, include }: Readonly<{
  headingId: string;
  title: string;
  count: number;
  note?: string | null;
  include: ReactNode;
}>) {
  return (
    <div className="c-opening-sec__head">
      {include}
      <h4 id={headingId}>{title}</h4>
      <span className="c-opening-sec__aside">{note ? <span>{note}</span> : null}{count}</span>
    </div>
  );
}

function ItemActions({ name, index, count, disabled, onMove, onCopy, onDelete }: Readonly<{
  name: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (direction: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const deleteLabel = translateCopy('openingitemactions.delete', { value1: name });
  return (
    <span className="c-opening-item__actions">
      <Tip label={translateCopy('presetlist.moveUp')}>
        <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === 0} aria-label={translateCopy('openingitemactions.moveUp', { value1: name })} onClick={() => onMove(-1)}><ChevronUp aria-hidden="true" /></Button>
      </Tip>
      <Tip label={translateCopy('presetlist.moveDown')}>
        <Button type="button" variant="ghost" size="icon-sm" disabled={disabled || index === count - 1} aria-label={translateCopy('openingitemactions.moveDown', { value1: name })} onClick={() => onMove(1)}><ChevronDown aria-hidden="true" /></Button>
      </Tip>
      <Tip label={translateCopy('copy')}>
        <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label={translateCopy('openingitemactions.copy', { value1: name })} onClick={onCopy}><Copy aria-hidden="true" /></Button>
      </Tip>
      <Tip label={deleteLabel}>
        <Button type="button" variant="ghost" size="icon-sm" className="c-opening-danger" disabled={disabled} aria-label={deleteLabel} onClick={onDelete}><Trash2 aria-hidden="true" /></Button>
      </Tip>
    </span>
  );
}

function AddRow({ label, disabled, onClick }: Readonly<{ label: string; disabled: boolean; onClick: () => void }>) {
  return <button type="button" className="c-opening-table__add" disabled={disabled} onClick={onClick}><Plus aria-hidden="true" />{label}</button>;
}

function optionalLine(value: string): string | undefined {
  return value === '' ? undefined : value;
}

export function OpeningTechniqueFields({ value, included, partial, disabled, idPrefix, onInclude, onChange }: Readonly<{
  value: readonly Technique[];
  included: boolean;
  partial: boolean;
  disabled: boolean;
  idPrefix: string;
  onInclude: (included: boolean) => void;
  onChange: (value: Technique[]) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const locked = disabled || !included;
  function update(index: number, change: Partial<Technique>) {
    onChange(value.map((candidate, itemIndex) => {
      if (itemIndex !== index) return candidate;
      const next: Technique = { ...candidate, ...change };
      for (const key of ['type', 'realm', 'proficiency'] as const) if (key in change && change[key] === undefined) delete next[key];
      return next;
    }));
  }
  return (
    <section className="c-opening-sec" aria-labelledby={`${idPrefix}-heading`}>
      <ListSectionHead
        headingId={`${idPrefix}-heading`}
        title={translateCopy('techniques')}
        count={value.length}
        include={partial ? <IncludeBox label={translateCopy('openinglistpresence.includes', { value1: translateCopy('techniques') })} checked={included} disabled={disabled} onChange={onInclude} /> : null}
      />
      <div className="c-opening-table">
        {value.map((item, index) => {
          const label = translateCopy('openingtechniquefields.technique', { value1: String(index + 1) });
          const name = item.name || label;
          const id = (field: string) => `${idPrefix}-${index}-${field}`;
          return (
            <div key={index} className="c-opening-item" role="group" aria-label={label}>
              <div className="c-opening-item__head">
                <span className="c-opening-item__n">{index + 1}</span>
                <Input id={id('name')} className="c-opening-item__name" value={item.name} placeholder={translateCopy('techniqueName')} aria-label={translateCopy('openingtechniquefields.techniqueName', { value1: String(index + 1) })} disabled={locked} {...codePointLimit(OPENING_NAME_MAX_LENGTH)} onChange={(event) => update(index, { name: event.currentTarget.value })} />
                <ItemActions name={name} index={index} count={value.length} disabled={locked}
                  onMove={(direction) => onChange(moveItem(value, index, direction))}
                  onCopy={() => onChange(insertAfter(value, index, { ...item, name: nextOpeningItemName(translateCopy('openingpresetsworkspace.copy', { value1: item.name }), value) }))}
                  onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))} />
              </div>
              <div className="c-opening-tech">
                <label className="c-opening-tech__field">
                  <span>{translateCopy('techniqueType')}</span>
                  <Input id={id('type')} value={item.type ?? ''} placeholder={translateCopy('techniqueTypeExample')} aria-label={translateCopy('openingtechniquefields.techniqueType', { value1: String(index + 1) })} disabled={locked} {...codePointLimit(OPENING_LINE_MAX_LENGTH)} onChange={(event) => update(index, { type: optionalLine(event.currentTarget.value) })} />
                </label>
                <label className="c-opening-tech__field">
                  <span>{translateCopy('techniqueRealm')}</span>
                  <Input id={id('realm')} value={item.realm ?? ''} placeholder={translateCopy('techniqueRealmExample')} aria-label={translateCopy('openingtechniquefields.techniqueRealm', { value1: String(index + 1) })} disabled={locked} {...codePointLimit(OPENING_LINE_MAX_LENGTH)} onChange={(event) => update(index, { realm: optionalLine(event.currentTarget.value) })} />
                </label>
                <label className="c-opening-tech__field c-opening-tech__field--num">
                  <span>{translateCopy('proficiency')}</span>
                  <Input id={id('proficiency')} type="number" min={OPENING_PROFICIENCY_MIN} max={OPENING_PROFICIENCY_MAX} step="any" value={item.proficiency ?? ''} aria-label={translateCopy('openingtechniquefields.techniqueProficiency', { value1: String(index + 1) })} disabled={locked} onChange={(event) => {
                    const proficiency = event.currentTarget.valueAsNumber;
                    update(index, { proficiency: Number.isFinite(proficiency) ? Math.min(OPENING_PROFICIENCY_MAX, Math.max(OPENING_PROFICIENCY_MIN, proficiency)) : undefined });
                  }} />
                  <small>{translateCopy('proficiencyMax')}</small>
                </label>
              </div>
              <Textarea id={id('description')} className="c-opening-item__effect" rows={3} value={item.description} placeholder={translateCopy('techniqueDescription')} aria-label={translateCopy('openingtechniquefields.techniqueDescription', { value1: String(index + 1) })} disabled={locked} {...codePointLimit(OPENING_PARAGRAPH_MAX_LENGTH)} onChange={(event) => update(index, { description: event.currentTarget.value })} />
            </div>
          );
        })}
        {value.length === 0 ? <p className="c-opening-table__empty">{translateCopy('noTechniques')}</p> : null}
        <AddRow label={translateCopy('addTechnique')} disabled={locked} onClick={() => onChange([...value, { name: nextOpeningItemName(translateCopy('openingtechniquefields.newTechnique'), value), description: '', proficiency: 0 }])} />
      </div>
    </section>
  );
}

export function OpeningFortuneFields({ value, included, partial, disabled, lockedMode, idPrefix, onInclude, onChange }: Readonly<{
  value: readonly Fortune[];
  included: boolean;
  partial: boolean;
  disabled: boolean;
  /** The mode label when the preset's mode keeps custom fortunes out. */
  lockedMode: string | null;
  idPrefix: string;
  onInclude: (included: boolean) => void;
  onChange: (value: Fortune[]) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const locked = disabled || !included;
  const fieldsLocked = locked || lockedMode !== null;
  function update(index: number, change: Partial<Fortune>) {
    onChange(value.map((candidate, itemIndex) => itemIndex === index ? { ...candidate, ...change } : candidate));
  }
  return (
    <section className="c-opening-sec" aria-labelledby={`${idPrefix}-heading`}>
      <ListSectionHead
        headingId={`${idPrefix}-heading`}
        title={translateCopy('fortunes')}
        count={value.length}
        note={lockedMode === null ? null : translateCopy('fortunesLocked', { value1: lockedMode })}
        include={partial ? <IncludeBox label={translateCopy('openinglistpresence.includes', { value1: translateCopy('fortunes') })} checked={included} disabled={disabled} onChange={onInclude} /> : null}
      />
      <div className="c-opening-table">
        {value.map((item, index) => {
          const label = translateCopy('openingfortunefields.fortune', { value1: String(index + 1) });
          const name = item.name || label;
          return (
            <div key={index} className="c-opening-item" role="group" aria-label={label}>
              <div className="c-opening-item__head">
                <span className="c-opening-item__n">{index + 1}</span>
                <Input id={`${idPrefix}-${index}-name`} className="c-opening-item__name" value={item.name} placeholder={translateCopy('fortuneName')} aria-label={translateCopy('openingfortunefields.fortuneName', { value1: String(index + 1) })} disabled={fieldsLocked} {...codePointLimit(OPENING_NAME_MAX_LENGTH)} onChange={(event) => update(index, { name: event.currentTarget.value })} />
                <ItemActions name={name} index={index} count={value.length} disabled={locked}
                  onMove={(direction) => onChange(moveItem(value, index, direction))}
                  onCopy={() => onChange(insertAfter(value, index, { ...item, name: nextOpeningItemName(translateCopy('openingpresetsworkspace.copy', { value1: item.name }), value) }))}
                  onDelete={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))} />
              </div>
              <Textarea id={`${idPrefix}-${index}-description`} className="c-opening-item__effect" rows={3} value={item.description} placeholder={translateCopy('fortuneEffect')} aria-label={translateCopy('openingfortunefields.fortuneEffect', { value1: String(index + 1) })} disabled={fieldsLocked} {...codePointLimit(OPENING_PARAGRAPH_MAX_LENGTH)} onChange={(event) => update(index, { description: event.currentTarget.value })} />
            </div>
          );
        })}
        {value.length === 0 ? <p className="c-opening-table__empty">{translateCopy('noFortunes')}</p> : null}
        <AddRow label={translateCopy('addFortune')} disabled={fieldsLocked} onClick={() => onChange([...value, { name: nextOpeningItemName(translateCopy('openingfortunefields.newFortune'), value), description: '' }])} />
      </div>
    </section>
  );
}

/** The labels of the Draft's character entries, or that they could not be read. */
export type CompanionEntryNames = readonly string[] | 'unavailable';

export type CompanionSource = Readonly<{ sub: string; companion: Companion }>;

export function OpeningCompanionList({ value, included, partial, disabled, lockedMode, idPrefix, entryNames, otherCompanions, onLoadEntries, onInclude, onChange, onEdit }: Readonly<{
  value: readonly Companion[];
  included: boolean;
  partial: boolean;
  disabled: boolean;
  /** The mode label when the preset's mode allows no companions. */
  lockedMode: string | null;
  idPrefix: string;
  /** Character entry names in this draft; null until they load. */
  entryNames: CompanionEntryNames;
  /** Companions of the other presets, labelled with the preset they come from. */
  otherCompanions: readonly CompanionSource[];
  onLoadEntries: () => void;
  onInclude: (included: boolean) => void;
  onChange: (value: Companion[]) => void;
  onEdit: (index: number) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const locked = disabled || !included;
  const addLocked = locked || lockedMode !== null;
  const takenNames = new Set(value.map((companion) => openingNameKey(companion.name)));
  const taken = (name: string) => takenNames.has(openingNameKey(name));
  function add(companion: Companion) {
    onChange([...value, companion]);
    onEdit(value.length);
  }
  return (
    <section className="c-opening-sec" aria-labelledby={`${idPrefix}-heading`}>
      <ListSectionHead
        headingId={`${idPrefix}-heading`}
        title={translateCopy('travellingCompanions')}
        count={value.length}
        note={lockedMode === null ? null : translateCopy('companionsLocked', { value1: lockedMode })}
        include={partial ? <IncludeBox label={translateCopy('openinglistpresence.includes', { value1: translateCopy('travellingCompanions') })} checked={included} disabled={disabled} onChange={onInclude} /> : null}
      />
      <div className="c-opening-companions">
        {value.map((companion, index) => {
          const sub = [companion.realm, companion.race, companion.gender].filter(Boolean).join(' · ') || translateCopy('companion.detailsNotSet');
          const removeLabel = translateCopy('companion.remove', { value1: companion.name });
          return (
            <div key={index} className="c-opening-companion">
              <button type="button" className="c-opening-companion__open" aria-label={translateCopy('companion.edit', { value1: companion.name })} disabled={locked} onClick={() => onEdit(index)}>
                <span className="c-opening-avatar">{initialOf(companion.name)}</span>
                <span className="c-opening-companion__text"><b>{companion.name}</b><small>{sub}</small></span>
              </button>
              <Tip label={removeLabel}>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={removeLabel} disabled={locked} onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}><X aria-hidden="true" /></Button>
              </Tip>
            </div>
          );
        })}
        <DropdownMenu onOpenChange={(open) => { if (open) onLoadEntries(); }}>
          <DropdownMenuTrigger asChild disabled={addLocked}>
            <button type="button" className="c-opening-companion c-opening-companion--add" disabled={addLocked}><Plus aria-hidden="true" />{translateCopy('addDaoCompanion')}<ChevronDown aria-hidden="true" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="c-opening-menu c-opening-menu--options c-opening-menu--companions">
            <DropdownMenuItem onSelect={() => add({ name: nextOpeningItemName(translateCopy('companion.newCompanion'), value) })}>
              <span className="c-opening-menu__option"><b>{translateCopy('companion.newCompanion')}</b><small>{translateCopy('companion.newCompanionHint')}</small></span>
            </DropdownMenuItem>
            {entryNames === 'unavailable' ? (
              <p className="c-opening-menu__label" role="status">{translateCopy('companion.entriesUnavailable')}</p>
            ) : entryNames.length > 0 ? (
              <>
                <div role="separator" className="c-opening-menu__separator" />
                <p className="c-opening-menu__label">{translateCopy('companion.fromEntry')}</p>
                {entryNames.map((name) => (
                  <DropdownMenuItem key={name} disabled={taken(name)} onSelect={() => add({ name })}>
                    <span className="c-opening-menu__option"><b>{name}</b><small>{translateCopy('companion.fromEntryHint')}</small></span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
            {otherCompanions.length > 0 ? (
              <>
                <div role="separator" className="c-opening-menu__separator" />
                <p className="c-opening-menu__label">{translateCopy('companion.fromPreset')}</p>
                {otherCompanions.map((source, index) => (
                  <DropdownMenuItem key={index} disabled={taken(source.companion.name)} onSelect={() => add(structuredClone(source.companion))}>
                    <span className="c-opening-menu__option"><b>{source.companion.name}</b><small>{source.sub}</small></span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </section>
  );
}
