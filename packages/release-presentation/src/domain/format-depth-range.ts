import { translate, type Locale } from '@daoyuan/i18n/core';

import { contentPresentationMessages } from './content-presentation-messages';

/** The chat depths a Regex applies to. Tavern reads a negative minimum as no minimum. */
export function formatDepthRange(
  { minDepth, maxDepth }: Readonly<{ minDepth: number | null; maxDepth: number | null }>,
  locale: Locale,
): string {
  const unlimited = translate(contentPresentationMessages, locale, 'depth.unlimited');
  return `${minDepth === null || minDepth < 0 ? unlimited : minDepth} ~ ${maxDepth ?? unlimited}`;
}
