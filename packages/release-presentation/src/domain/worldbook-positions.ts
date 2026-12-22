import { translate, type Locale } from '@daoyuan/i18n/core';

import { contentPresentationMessages } from './content-presentation-messages';

const POSITION_KEYS = [
  'position.0', 'position.1', 'position.2', 'position.3', 'position.4', 'position.5', 'position.6', 'position.7',
] as const;

/** The Worldbook insertion positions by `extensions.position`, 0 to 7. */
export function worldbookPositionLabels(locale: Locale): readonly string[] {
  return POSITION_KEYS.map((key) => translate(contentPresentationMessages, locale, key));
}
