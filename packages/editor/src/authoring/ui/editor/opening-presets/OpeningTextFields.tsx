'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  type CompanionFields,
  type ProtagonistFields,
} from '@daoyuan/domain/opening/contracts';
import { getCompanionFields, getProtagonistFields } from '@daoyuan/release-presentation/domain/opening-preset-fields';

import { messages } from './messages';
import { IncludeBox } from './opening-ui';

type TextFieldDefinition = Readonly<{ key: string; label: string; maxLength?: number; paragraph?: boolean }>;

/** One labelled text field. In a partial combination its include box decides whether the field is shared. */
function OpeningTextField({ field, id, value, partial, disabled, multiline, placeholder, onChange }: Readonly<{
  field: TextFieldDefinition;
  multiline: boolean;
  id: string;
  value: string | undefined;
  partial: boolean;
  disabled: boolean;
  placeholder?: string;
  onChange: (value: string | undefined) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const limit = codePointLimit(field.maxLength ?? (field.paragraph ? OPENING_PARAGRAPH_MAX_LENGTH : OPENING_LINE_MAX_LENGTH));
  const props = {
    id,
    value: value ?? '',
    placeholder: placeholder ?? field.label,
    disabled: disabled || (partial && value === undefined),
    ...limit,
  };
  return (
    <div className="c-opening-field">
      <div className="c-opening-label">
        {partial ? (
          <IncludeBox label={translateCopy('openinglistpresence.includes', { value1: field.label })} checked={value !== undefined} disabled={disabled} onChange={(included) => onChange(included ? '' : undefined)} />
        ) : null}
        <label htmlFor={id}>{field.label}</label>
      </div>
      {multiline
        ? <Textarea {...props} rows={2} onChange={(event) => onChange(event.currentTarget.value)} />
        : <Input {...props} title={value || undefined} onChange={(event) => onChange(event.currentTarget.value)} />}
    </div>
  );
}

function setField<Fields extends Record<string, unknown>>(fields: Fields, key: string, next: string | undefined): Fields {
  const updated: Record<string, unknown> = { ...fields };
  if (next === undefined) delete updated[key];
  else updated[key] = next;
  return updated as Fields;
}

/** Character fields: six one-line fields in three columns, then the appearance paragraph. */
export function OpeningCharacterFields({ value, partial, disabled, idPrefix, rolledMode, onChange }: Readonly<{
  value: ProtagonistFields;
  partial: boolean;
  disabled: boolean;
  idPrefix: string;
  /** The mode label when the selected mode makes the player roll the spiritual root. */
  rolledMode: string | null;
  onChange: (value: ProtagonistFields) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const fields: readonly TextFieldDefinition[] = getProtagonistFields(locale);
  const field = (definition: TextFieldDefinition) => {
    const rolled = definition.key === 'spiritRoot' && rolledMode !== null;
    return (
      <OpeningTextField
        key={definition.key}
        field={definition}
        id={`${idPrefix}-${definition.key}`}
        value={value[definition.key as keyof ProtagonistFields] as string | undefined}
        partial={partial}
        multiline={definition.key === 'appearance'}
        disabled={disabled || rolled}
        placeholder={rolled ? translateCopy('rolledByPlayer', { value1: rolledMode }) : undefined}
        onChange={(next) => onChange(setField(value, definition.key, next))}
      />
    );
  };
  return (
    <>
      <div className="c-opening-grid-3">{fields.filter(({ key }) => key !== 'appearance').map(field)}</div>
      {fields.filter(({ key }) => key === 'appearance').map(field)}
    </>
  );
}

/** A partial combination's changes to the companion the player has selected. */
export function OpeningCurrentCompanionFields({ value, disabled, idPrefix, onChange }: Readonly<{
  value: CompanionFields;
  disabled: boolean;
  idPrefix: string;
  onChange: (value: CompanionFields) => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const fields: readonly TextFieldDefinition[] = getCompanionFields(locale);
  const headingId = `${idPrefix}-heading`;
  const field = (definition: TextFieldDefinition) => (
    <OpeningTextField
      key={definition.key}
      field={definition}
      id={`${idPrefix}-${definition.key}`}
      value={value[definition.key as keyof CompanionFields]}
      partial
      multiline={definition.paragraph === true}
      disabled={disabled}
      onChange={(next) => onChange(setField(value, definition.key, next))}
    />
  );
  return (
    <section className="c-opening-sec" aria-labelledby={headingId}>
      <div className="c-opening-sec__head">
        <h4 id={headingId}>{translateCopy('partialCurrentCompanionDetails')}</h4>
        <HelpHint label={translateCopy('partialCurrentCompanionDetails')} size="compact">{translateCopy('currentCompanionHelp')}</HelpHint>
      </div>
      <div className="c-opening-grid-3">{fields.filter(({ paragraph }) => !paragraph).map(field)}</div>
      {fields.filter(({ paragraph }) => paragraph).map(field)}
    </section>
  );
}
