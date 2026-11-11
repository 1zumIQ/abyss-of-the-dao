import { translate, type Locale } from '@daoyuan/i18n/core';
import { workshopListPath, type WorkshopEntryRouteKind } from '@daoyuan/content/wiki-dataset/routes';

import { messages } from './messages';

type WorkshopBreadcrumb = Readonly<{ label: string; href?: string }>;

/** A Workshop list's title: its kind's heading. */
export function workshopListTitle(locale: Locale, kind: WorkshopEntryRouteKind): string {
  return translate(messages, locale, kind === 'character' ? 'workshopCharacters' : 'workshopLore');
}

/**
 * Breadcrumbs below the Wiki root: the Workshop list of the kind, then the
 * entry where the page is one. The last crumb is the page and no link.
 */
export function workshopBreadcrumbs(
  locale: Locale,
  kind: WorkshopEntryRouteKind,
  entryTitle?: string,
): readonly WorkshopBreadcrumb[] {
  const list = workshopListTitle(locale, kind);
  return entryTitle === undefined
    ? [{ label: list }]
    : [{ label: list, href: workshopListPath(kind) }, { label: entryTitle }];
}
