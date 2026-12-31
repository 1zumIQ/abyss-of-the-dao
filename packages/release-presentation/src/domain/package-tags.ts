import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { contentPresentationMessages } from './content-presentation-messages';

import {
  WORKSHOP_PACKAGE_TAG_IDS,
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';

export function orderWorkshopPackageTags(
  tags: Iterable<WorkshopPackageTagId>,
): WorkshopPackageTagId[] {
  const selected = new Set(tags);
  return WORKSHOP_PACKAGE_TAG_IDS.filter((id) => selected.has(id));
}

/** Labels are UI metadata; the stable IDs and their order belong to the shared release contract. */
export function workshopPackageTagLabel(tag: WorkshopPackageTagId, locale: Locale = DEFAULT_LOCALE): string {
  return translate(contentPresentationMessages, locale, `tag.${tag}`);
}

export function getWorkshopPackageTagDefinitions(locale: Locale = DEFAULT_LOCALE) {
  return WORKSHOP_PACKAGE_TAG_IDS.map((id) => ({ id, label: workshopPackageTagLabel(id, locale) }));
}
