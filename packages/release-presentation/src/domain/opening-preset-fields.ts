import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { contentPresentationMessages } from './content-presentation-messages';

import {
  OPENING_PARAGRAPH_MAX_LENGTH,
  companionFieldsSchema,
  openingFieldMaxLength,
  protagonistFieldsSchema,
  type Mode,
} from '@daoyuan/domain/opening/contracts';

const PROTAGONIST_FIELDS = ['name', 'gender', 'race', 'realm', 'spiritRoot', 'identity', 'appearance'] as const;
const COMPANION_FIELDS = [
  'name', 'gender', 'race', 'age', 'realm', 'appearance', 'clothing', 'personality', 'abilities', 'backstory',
] as const;

export type OpeningTextFieldDefinition<Key extends string> = Readonly<{
  key: Key;
  label: string;
  maxLength: number;
  paragraph: boolean;
}>;

export function openingModeLabel(mode: Mode, locale: Locale = DEFAULT_LOCALE): string {
  return translate(contentPresentationMessages, locale, `mode.${mode}`);
}

export function openingValueLabel(key: string, locale: Locale = DEFAULT_LOCALE): string {
  const messageKey = `field.${key}` as keyof typeof contentPresentationMessages.en;
  return messageKey in contentPresentationMessages.en
    ? translate(contentPresentationMessages, locale, messageKey)
    : key;
}

/** The schema owns each limit; a paragraph-sized field is edited as a paragraph. */
function textField<Key extends string>(key: Key, maxLength: number, locale: Locale): OpeningTextFieldDefinition<Key> {
  return { key, label: openingValueLabel(key, locale), maxLength, paragraph: maxLength >= OPENING_PARAGRAPH_MAX_LENGTH };
}

export function getProtagonistFields(locale: Locale = DEFAULT_LOCALE): readonly OpeningTextFieldDefinition<typeof PROTAGONIST_FIELDS[number]>[] {
  return PROTAGONIST_FIELDS.map((key) => textField(key, openingFieldMaxLength(protagonistFieldsSchema.shape[key]), locale));
}

export function getCompanionFields(locale: Locale = DEFAULT_LOCALE): readonly OpeningTextFieldDefinition<typeof COMPANION_FIELDS[number]>[] {
  return COMPANION_FIELDS.map((key) => textField(key, openingFieldMaxLength(companionFieldsSchema.shape[key]), locale));
}
