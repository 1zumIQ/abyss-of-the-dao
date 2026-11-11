import { translate, type Locale } from '@daoyuan/i18n/core';
import {
  workshopPackageLoreCategoryPath,
  workshopPackageLorePath,
  workshopPackagePath,
} from '@daoyuan/content/wiki-dataset/routes';

import { messages } from './messages';

type WorkshopBreadcrumb = Readonly<{ label: string; href?: string }>;

/**
 * Breadcrumbs below the Wiki root: the package, then Lore and its category
 * where the page is one, then the page itself. The last crumb is the page.
 */
export function workshopBreadcrumbs(
  locale: Locale,
  workshopPackage: Readonly<{ packageId: string; title: string }>,
  page: Readonly<{ lore?: boolean; category?: string; entryTitle?: string }> = {},
): readonly WorkshopBreadcrumb[] {
  const trail: WorkshopBreadcrumb[] = [
    { label: workshopPackage.title, href: workshopPackagePath(workshopPackage.packageId) },
  ];
  if (page.lore || page.category !== undefined) {
    trail.push({ label: translate(messages, locale, 'lore'), href: workshopPackageLorePath(workshopPackage.packageId) });
  }
  if (page.category !== undefined) {
    trail.push({
      label: page.category,
      href: workshopPackageLoreCategoryPath(workshopPackage.packageId, page.category),
    });
  }
  if (page.entryTitle !== undefined) trail.push({ label: page.entryTitle });
  // The page itself is not a link.
  const last = trail.at(-1)!;
  trail[trail.length - 1] = { label: last.label };
  return trail;
}
