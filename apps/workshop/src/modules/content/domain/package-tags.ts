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

const WORKSHOP_PACKAGE_TAG_LABELS = {
  story: '剧情',
  character: '角色',
  gameplay: '玩法',
  utility: '工具',
  visual: '美化',
  other: '其它',
} as const satisfies Record<WorkshopPackageTagId, string>;

/**
 * The Workshop presentation catalog for public PackageRelease theme tags.
 * Stable IDs belong to the shared release contract; labels remain UI metadata.
 */
export const WORKSHOP_PACKAGE_TAG_DEFINITIONS = Object.freeze([
  ...WORKSHOP_PACKAGE_TAG_IDS.map((id) => Object.freeze({
    id,
    label: WORKSHOP_PACKAGE_TAG_LABELS[id],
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

export function workshopPackageTagLabel(tag: WorkshopPackageTagId): string {
  return WORKSHOP_PACKAGE_TAG_LABELS[tag];
}
