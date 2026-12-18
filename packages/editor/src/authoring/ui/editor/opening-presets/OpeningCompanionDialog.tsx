'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  type Companion,
} from '@daoyuan/domain/opening/contracts';
import { getCompanionFields } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';

import { messages } from './messages';
import { Tip } from './opening-ui';

/** The one-line fields in the order of the dialog's first row. */
const LINE_FIELDS = ['name', 'gender', 'race', 'age', 'realm'] as const;
const PLACEHOLDER_KEYS = {
  name: 'companion.placeholder.name',
  gender: 'companion.placeholder.gender',
  race: 'companion.placeholder.race',
  age: 'companion.placeholder.age',
  realm: 'companion.placeholder.realm',
} as const satisfies Record<typeof LINE_FIELDS[number], keyof typeof messages.en>;

/** Edits every field of one traveling companion. Empty optional fields are left out of the preset. */
export function OpeningCompanionDialog({ value, index, count, disabled, idPrefix, onChange, onMove, onCopy, onDelete, onClose }: Readonly<{
  value: Companion;
  index: number;
  count: number;
  disabled: boolean;
  idPrefix: string;
  onChange: (value: Companion) => void;
  onMove: (direction: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
  onClose: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const fields: readonly Readonly<{ key: keyof Companion; label: string; maxLength?: number; paragraph?: boolean }>[] = getCompanionFields(locale);
  const lines = LINE_FIELDS.map((key) => fields.find((field) => field.key === key)!);
  const paragraphs = fields.filter((field) => field.paragraph);
  function change(key: keyof Companion, next: string) {
    const updated: Companion = { ...value, name: key === 'name' ? next : value.name };
    if (key !== 'name') {
      if (next === '') delete updated[key];
      else updated[key] = next;
    }
    onChange(updated);
  }
  const id = (key: string) => `${idPrefix}-${index}-${key}`;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="c-opening-dialog" closeLabel={translateCopy('companion.close')}>
        <div className="c-opening-dialog__head">
          <div className="c-opening-dialog__title">
            <DialogTitle>{value.name || translateCopy('companion.title')}</DialogTitle>
            <HelpHint label={translateCopy('companion.fields')} size="compact">{translateCopy('companion.fieldsHelp')}</HelpHint>
          </div>
          <DialogDescription>{translateCopy('companion.position', { value1: String(index + 1), value2: String(count) })}</DialogDescription>
        </div>
        <div className="c-opening-dialog__body">
          <div className="c-opening-dialog__grid">
            {lines.map((field) => (
              <div key={field.key} className="c-opening-field">
                <label className="c-opening-label" htmlFor={id(field.key)}>{field.label}</label>
                <Input id={id(field.key)} value={value[field.key] ?? ''} placeholder={translateCopy(PLACEHOLDER_KEYS[field.key as typeof LINE_FIELDS[number]])} disabled={disabled} {...codePointLimit(field.maxLength ?? OPENING_LINE_MAX_LENGTH)} onChange={(event) => change(field.key, event.currentTarget.value)} />
              </div>
            ))}
          </div>
          {paragraphs.map((field) => (
            <div key={field.key} className="c-opening-field">
              <label className="c-opening-label" htmlFor={id(field.key)}>{field.label}</label>
              <Textarea id={id(field.key)} className="c-opening-dialog__para" rows={2} value={value[field.key] ?? ''} placeholder={field.label} disabled={disabled} {...codePointLimit(OPENING_PARAGRAPH_MAX_LENGTH)} onChange={(event) => change(field.key, event.currentTarget.value)} />
            </div>
          ))}
        </div>
        <div className="c-opening-dialog__foot">
          <span className="c-opening-dialog__actions">
            <Tip label={translateCopy('presetlist.moveUp')}>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('companion.moveUp')} disabled={disabled || index === 0} onClick={() => onMove(-1)}><ChevronUp aria-hidden="true" /></Button>
            </Tip>
            <Tip label={translateCopy('presetlist.moveDown')}>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('companion.moveDown')} disabled={disabled || index === count - 1} onClick={() => onMove(1)}><ChevronDown aria-hidden="true" /></Button>
            </Tip>
            <Tip label={translateCopy('copy')}>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('companion.copy')} disabled={disabled} onClick={onCopy}><Copy aria-hidden="true" /></Button>
            </Tip>
            <Button type="button" variant="ghost" size="sm" className="c-opening-danger" disabled={disabled} onClick={onDelete}><Trash2 aria-hidden="true" />{translateCopy('companion.delete')}</Button>
          </span>
          <Button type="button" onClick={onClose}>{translateCopy('companion.done')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
