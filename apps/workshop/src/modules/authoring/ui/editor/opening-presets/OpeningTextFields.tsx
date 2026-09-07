import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import type { CompanionFields, ProtagonistFields } from '@daoyuan/catalog/opening/contracts';
import type { ChangeEvent } from 'react';

export const PROTAGONIST_FIELDS = [
  { key: 'name', label: '姓名', maxLength: 128 },
  { key: 'gender', label: '性别' },
  { key: 'race', label: '种族' },
  { key: 'realm', label: '境界' },
  { key: 'spiritRoot', label: '灵根', paragraph: true },
  { key: 'identity', label: '身份', paragraph: true },
  { key: 'appearance', label: '容貌', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof ProtagonistFields>[];

export const COMPANION_FIELDS = [
  { key: 'name', label: '姓名', maxLength: 128 },
  { key: 'gender', label: '性别' },
  { key: 'race', label: '种族' },
  { key: 'realm', label: '境界' },
  { key: 'age', label: '年龄' },
  { key: 'appearance', label: '容貌', paragraph: true },
  { key: 'clothing', label: '衣着', paragraph: true },
  { key: 'personality', label: '性格', paragraph: true },
  { key: 'abilities', label: '能力', paragraph: true },
  { key: 'backstory', label: '背景', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof CompanionFields>[];

type TextFieldDefinition<Key extends string> = Readonly<{
  key: Key;
  label: string;
  maxLength?: number;
  paragraph?: boolean;
}>;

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
