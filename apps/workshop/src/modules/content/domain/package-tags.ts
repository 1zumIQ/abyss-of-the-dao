import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { contentPresentationMessages } from './presentation-messages';

import {
  WORKSHOP_PACKAGE_TAG_IDS,
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  isWorkshopPackageTagId,
  workshopPackageTagIdSchema,
  workshopPackageTagsSchema,
  type WorkshopPackageTagId,
} from '@daoyuan/catalog/embed/protocol/workshop-package-tags';

export {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  isWorkshopPackageTagId,
  workshopPackageTagIdSchema,
  workshopPackageTagsSchema,
};
export type { WorkshopPackageTagId };

/**
 * The Workshop presentation catalog for public PackageRelease theme tags.
 * Stable IDs belong to the shared release contract; labels remain UI metadata.
 */
export const WORKSHOP_PACKAGE_TAG_DEFINITIONS = Object.freeze([
  ...WORKSHOP_PACKAGE_TAG_IDS.map((id) => Object.freeze({
    id,
    label: workshopPackageTagLabel(id),
  })),
]);

export function orderWorkshopPackageTags(
  tags: Iterable<WorkshopPackageTagId>,
): WorkshopPackageTagId[] {
  const selected = new Set(tags);
  return WORKSHOP_PACKAGE_TAG_DEFINITIONS
    .filter(({ id }) => selected.has(id))
    .map(({ id }) => id);
}

export function workshopPackageTagLabel(tag: WorkshopPackageTagId, locale: Locale = DEFAULT_LOCALE): string {
  return translate(contentPresentationMessages, locale, `tag.${tag}`);
}

export function getWorkshopPackageTagDefinitions(locale: Locale = DEFAULT_LOCALE) {
  return WORKSHOP_PACKAGE_TAG_IDS.map((id) => ({ id, label: workshopPackageTagLabel(id, locale) }));
}
