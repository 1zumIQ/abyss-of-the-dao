import { workshopWorldbookTitle } from '@daoyuan/domain/tavern';
import type { CardSourceType } from '@daoyuan/domain/card-manifest';

/** Presentation-only comparison for current and historical diagnostic details. */
export function matchesCardEntrySourceName(
  sourceType: CardSourceType,
  localName: string | null,
  expectedName: string,
): boolean {
  if (localName === null) return false;
  const name = sourceType === 'worldbook'
    ? workshopWorldbookTitle(localName)
    : localName;
  return name === expectedName;
}
