import {
  translate,
  type Locale,
  type LocalizedMessages,
  type MessageParameters,
} from '@daoyuan/i18n/core';

/**
 * Accessible names from the owning catalog, so a copy edit changes no spec and
 * a removed key fails typechecking.
 */
export function copy<Key extends string>(messages: LocalizedMessages<Key>, locale: Locale = 'en') {
  return (key: Key, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
}
