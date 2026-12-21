import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { contentPresentationMessages } from './content-presentation-messages';

import {
  OPENING_NAME_MAX_LENGTH,
  type CompanionFields,
  type ProtagonistFields,
} from '@daoyuan/domain/opening/contracts';

export const OPENING_MODE_LABELS = { simple: 'Simple', normal: 'Normal', hard: 'Hard' } as const;

const PROTAGONIST_FIELDS = [
  { key: 'name', label: 'Name', maxLength: OPENING_NAME_MAX_LENGTH },
  { key: 'gender', label: 'Gender' },
  { key: 'race', label: 'Race' },
  { key: 'realm', label: 'Realm' },
  { key: 'spiritRoot', label: 'Spiritual root', paragraph: true },
  { key: 'identity', label: 'Identity', paragraph: true },
  { key: 'appearance', label: 'Appearance', paragraph: true },
] as const satisfies readonly OpeningTextFieldDefinition<keyof ProtagonistFields>[];

const COMPANION_FIELDS = [
  { key: 'name', label: 'Name', maxLength: OPENING_NAME_MAX_LENGTH },
  { key: 'gender', label: 'Gender' },
  { key: 'race', label: 'Race' },
  { key: 'age', label: 'Age' },
  { key: 'realm', label: 'Realm' },
  { key: 'appearance', label: 'Appearance', paragraph: true },
  { key: 'clothing', label: 'Clothing', paragraph: true },
  { key: 'personality', label: 'Personality', paragraph: true },
  { key: 'abilities', label: 'Abilities', paragraph: true },
  { key: 'backstory', label: 'Backstory', paragraph: true },
] as const satisfies readonly OpeningTextFieldDefinition<keyof CompanionFields>[];

export type OpeningTextFieldDefinition<Key extends string> = Readonly<{
  key: Key;
  label: string;
  maxLength?: number;
  paragraph?: boolean;
}>;

export function openingModeLabel(mode: keyof typeof OPENING_MODE_LABELS, locale: Locale = DEFAULT_LOCALE): string {
  return translate(contentPresentationMessages, locale, `mode.${mode}`);
}

export function openingValueLabel(key: string, locale: Locale = DEFAULT_LOCALE): string {
  const messageKey = `field.${key}` as keyof typeof contentPresentationMessages.en;
  return messageKey in contentPresentationMessages.en
    ? translate(contentPresentationMessages, locale, messageKey)
    : key;
}

export function getProtagonistFields(locale: Locale = DEFAULT_LOCALE): readonly OpeningTextFieldDefinition<typeof PROTAGONIST_FIELDS[number]['key']>[] {
  return PROTAGONIST_FIELDS.map((field) => ({ ...field, label: openingValueLabel(field.key, locale) }));
}

export function getCompanionFields(locale: Locale = DEFAULT_LOCALE): readonly OpeningTextFieldDefinition<typeof COMPANION_FIELDS[number]['key']>[] {
  return COMPANION_FIELDS.map((field) => ({ ...field, label: openingValueLabel(field.key, locale) }));
}
