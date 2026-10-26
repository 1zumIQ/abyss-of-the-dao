import { z } from 'zod';

export const WORKSHOP_PACKAGE_TAG_MAX_COUNT = 5;

/**
 * Stable IDs shared by Workshop publication and Tavern's ReleaseDocument
 * verifier. Presentation labels remain owned by Workshop.
 */
export const WORKSHOP_PACKAGE_TAG_IDS = Object.freeze([
  'story',
  'character',
  'gameplay',
  'utility',
  'visual',
  'other',
] as const);

export type WorkshopPackageTagId = (typeof WORKSHOP_PACKAGE_TAG_IDS)[number];

const tagOrderById = new Map<WorkshopPackageTagId, number>(
  WORKSHOP_PACKAGE_TAG_IDS.map((id, index) => [id, index]),
);

export function isWorkshopPackageTagId(value: unknown): value is WorkshopPackageTagId {
  return typeof value === 'string' && tagOrderById.has(value as WorkshopPackageTagId);
}

export const workshopPackageTagIdSchema = z.enum(WORKSHOP_PACKAGE_TAG_IDS);

export const workshopPackageTagsSchema = z.array(workshopPackageTagIdSchema)
  .max(WORKSHOP_PACKAGE_TAG_MAX_COUNT)
  .superRefine((tags, context) => {
    const seen = new Set<WorkshopPackageTagId>();
    let previousOrder = -1;
    tags.forEach((tag, index) => {
      if (seen.has(tag)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Workshop package tags must be unique',
        });
      }
      seen.add(tag);

      const order = tagOrderById.get(tag);
      if (order === undefined || order <= previousOrder) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Workshop package tags must use catalog order',
        });
      }
      previousOrder = order ?? previousOrder;
    });
  });
