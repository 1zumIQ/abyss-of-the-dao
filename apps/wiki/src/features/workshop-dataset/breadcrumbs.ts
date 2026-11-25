import { translate, type Locale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';

import { messages } from './messages';

type WorkshopBreadcrumb = Readonly<{ label: string; href?: string }>;

/** A Workshop list's title: its kind's heading. */
export function workshopListTitle(locale: Locale, kind: WikiEntryKind): string {
  return translate(messages, locale, kind === 'character' ? 'workshopCharacters' : 'workshopLore');
}

/** A standalone Workshop character links back to the Workshop gallery. */
export function workshopCharacterBreadcrumbs(locale: Locale, title: string): readonly WorkshopBreadcrumb[] {
  return [
    { label: workshopListTitle(locale, 'character'), href: workshopListPath('character') },
    { label: title },
  ];
}
