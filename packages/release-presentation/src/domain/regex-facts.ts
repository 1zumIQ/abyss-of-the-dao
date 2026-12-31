import type { RegexEntryV1, RegexPlacementV1 } from '@daoyuan/domain/entry-content/kind-content';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { contentPresentationMessages } from './content-presentation-messages';

/** One text a Regex applies to. */
export function regexPlacementLabel(placement: RegexPlacementV1, locale: Locale): string {
  return translate(contentPresentationMessages, locale, `placement.${placement}`);
}

/**
 * What a Regex changes. Tavern applies a Regex with neither limit to the
 * message itself and saves the result; either limit, or both, leaves the
 * saved message alone.
 */
export function regexEffectLabel(
  { markdownOnly, promptOnly }: Pick<RegexEntryV1, 'markdownOnly' | 'promptOnly'>,
  locale: Locale,
): string {
  return translate(contentPresentationMessages, locale, markdownOnly
    ? promptOnly ? 'effect.displayAndPrompt' : 'effect.display'
    : promptOnly ? 'effect.prompt' : 'effect.saved');
}
