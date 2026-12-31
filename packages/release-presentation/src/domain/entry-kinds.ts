import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { contentPresentationMessages } from './content-presentation-messages';

/** The order lists group entries in, by kind. */
export { WORKSHOP_ENTRY_KINDS as ENTRY_KIND_ORDER } from '@daoyuan/domain/entry-content/kinds';

/** What a release previews: an entry of any kind, a style file or an opening preset. */
export type ReleasePreviewKind = WorkshopEntryKind | 'style' | 'openingPreset';

export function entryKindLabel(kind: ReleasePreviewKind, locale: Locale): string {
  return translate(contentPresentationMessages, locale, `kind.${kind}`);
}
