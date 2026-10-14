import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { contentPresentationMessages } from './presentation-messages';

import type { CompanionFields, ProtagonistFields } from '@daoyuan/catalog/opening/contracts';

export const OPENING_MODE_LABELS = { simple: 'Simple', normal: 'Normal', hard: 'Hard' } as const;

export const PROTAGONIST_FIELDS = [
  { key: 'name', label: 'Name', maxLength: 128 },
  { key: 'gender', label: 'Gender' },
  { key: 'race', label: 'Race' },
  { key: 'realm', label: 'Realm' },
  { key: 'spiritRoot', label: 'Spiritual root', paragraph: true },
  { key: 'identity', label: 'Identity', paragraph: true },
  { key: 'appearance', label: 'Appearance', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof ProtagonistFields>[];

export const COMPANION_FIELDS = [
  { key: 'name', label: 'Name', maxLength: 128 },
  { key: 'gender', label: 'Gender' },
  { key: 'race', label: 'Race' },
  { key: 'realm', label: 'Realm' },
  { key: 'age', label: 'Age' },
  { key: 'appearance', label: 'Appearance', paragraph: true },
  { key: 'clothing', label: 'Clothing', paragraph: true },
  { key: 'personality', label: 'Personality', paragraph: true },
  { key: 'abilities', label: 'Abilities', paragraph: true },
  { key: 'backstory', label: 'Backstory', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof CompanionFields>[];

type TextFieldDefinition<Key extends string> = Readonly<{
  key: Key;
  label: string;
  maxLength?: number;
  paragraph?: boolean;
}>;

export const OPENING_VALUE_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...PROTAGONIST_FIELDS, ...COMPANION_FIELDS].map(({ key, label }) => [key, label])),
  description: 'Description', type: 'Type', proficiency: 'Proficiency',
};

export function openingModeLabel(mode: keyof typeof OPENING_MODE_LABELS, locale: Locale = DEFAULT_LOCALE): string {
  return translate(contentPresentationMessages, locale, `mode.${mode}`);
}

export function openingValueLabel(key: string, locale: Locale = DEFAULT_LOCALE): string {
  const messageKey = `field.${key}` as keyof typeof contentPresentationMessages.en;
  return messageKey in contentPresentationMessages.en
    ? translate(contentPresentationMessages, locale, messageKey)
    : key;
}

export function getProtagonistFields(locale: Locale = DEFAULT_LOCALE) {
  return PROTAGONIST_FIELDS.map((field) => ({ ...field, label: openingValueLabel(field.key, locale) }));
}

export function getCompanionFields(locale: Locale = DEFAULT_LOCALE) {
  return COMPANION_FIELDS.map((field) => ({ ...field, label: openingValueLabel(field.key, locale) }));
}
