import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import type { CompanionFields, ProtagonistFields } from '@daoyuan/catalog/opening/contracts';
import type { ChangeEvent } from 'react';
import { COMPANION_FIELDS, PROTAGONIST_FIELDS } from '@/modules/content/domain/opening-preset-fields';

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
  const provided = value !== undefined;
  const inputProps = {
    id,
    'aria-label': label,
    disabled: disabled || (optional && !provided),
    value: value ?? '',
    maxLength: maxLength ?? (paragraph ? 8192 : 512),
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
              aria-label={`包含${label}`}
              onCheckedChange={(checked) => onChange(checked === true ? '' : undefined)}
            />
            <span>包含</span>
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
  return (
    <div className="c-opening-fields">
      {PROTAGONIST_FIELDS.map((field) => (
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
  return (
    <div className="c-opening-fields">
      {COMPANION_FIELDS.map((field) => (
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
