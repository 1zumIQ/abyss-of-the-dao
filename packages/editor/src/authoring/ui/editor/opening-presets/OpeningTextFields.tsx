'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  type CompanionFields,
  type ProtagonistFields,
} from '@daoyuan/domain/opening/contracts';
import type { ChangeEvent } from 'react';
import { getCompanionFields, getProtagonistFields } from '@daoyuan/release-presentation/domain/opening-preset-fields';

export function OpeningTextField({
  disabled, id, label, maxLength, onChange, optional = false, paragraph = false, value,
}: Readonly<{
  disabled: boolean;
  id: string;
  label: string;
  maxLength?: number;
  onChange: (value: string | undefined) => void;
  optional?: boolean;
  paragraph?: boolean;
  value: string | undefined;
}>) {
  const translateCopy = useTranslations(messages);
  const provided = value !== undefined;
  const inputProps = {
    id,
    'aria-label': label,
    disabled: disabled || (optional && !provided),
    value: value ?? '',
    ...codePointLimit(maxLength ?? (paragraph ? OPENING_PARAGRAPH_MAX_LENGTH : OPENING_LINE_MAX_LENGTH)),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.currentTarget.value),
  };
  return (
    <Field className={paragraph ? 'c-opening-field c-opening-field--wide' : 'c-opening-field'}>
      <div className="c-opening-field__label">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {optional ? (
          <label className="c-opening-field__include">
            <Checkbox
              checked={provided}
              disabled={disabled}
              aria-label={translateCopy("openinglistpresence.includes", { value1: String(label) })}
              onCheckedChange={(checked) => onChange(checked === true ? '' : undefined)}
            />
            <span>{translateCopy("includes")}</span>
          </label>
        ) : null}
      </div>
      {paragraph ? <Textarea {...inputProps} rows={3} /> : <Input {...inputProps} />}
    </Field>
  );
}

export function OpeningProtagonistFields({ value, onChange, disabled, partial, idPrefix }: Readonly<{
  value: ProtagonistFields;
  onChange: (value: ProtagonistFields) => void;
  disabled: boolean;
  partial: boolean;
  idPrefix: string;
}>) {
  const { locale } = useLocale();
  return (
    <div className="c-opening-fields">
      {getProtagonistFields(locale).map((field) => (
        <OpeningTextField
          {...field}
          key={field.key}
          id={`${idPrefix}-${field.key}`}
          disabled={disabled}
          optional={partial}
          value={value[field.key]}
          onChange={(next) => {
            const updated = { ...value };
            if (next === undefined) delete updated[field.key];
            else updated[field.key] = next;
            onChange(updated);
          }}
        />
      ))}
    </div>
  );
}

export function OpeningCompanionFields({ value, onChange, disabled, partial, idPrefix }: Readonly<{
  value: CompanionFields;
  onChange: (value: CompanionFields) => void;
  disabled: boolean;
  partial: boolean;
  idPrefix: string;
}>) {
  const { locale } = useLocale();
  return (
    <div className="c-opening-fields">
      {getCompanionFields(locale).map((field) => (
        <OpeningTextField
          {...field}
          key={field.key}
          id={`${idPrefix}-${field.key}`}
          disabled={disabled}
          optional={partial}
          value={value[field.key]}
          onChange={(next) => {
            const updated = { ...value };
            if (next === undefined) delete updated[field.key];
            else updated[field.key] = next;
            onChange(updated);
          }}
        />
      ))}
    </div>
  );
}
