import * as z from 'zod';

import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1, packageTitleSchema } from '@daoyuan/domain/mod-content/primitives';

/** A package's moderation state. A release has its own: yanked, not withdrawn. */
export const workshopPackageAvailabilitySchema = z.enum(['available', 'withdrawn']);
export const workshopPackageAvailabilityRevisionSchema = z.number().int().nonnegative().safe();
export const workshopPackageAvailabilityUpdatedAtSchema = z.iso.datetime({ offset: true });

/** Each transition adds one to the revision of a package or release that starts available at zero. */
export function isAvailableRevision(revision: number): boolean {
  return revision % 2 === 0;
}

/**
 * One published work as every administration read model names it: by its latest
 * release, with the availability token its moderation needs.
 */
export const publishedWorkShape = {
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  /** The display name of the latest release. */
  title: packageTitleSchema,
  latestVersion: packageVersionSchema,
  releaseCount: z.number().int().positive().safe(),
  availability: workshopPackageAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
} as const;

export function addPublishedWorkIssues(
  work: Pick<z.infer<z.ZodObject<typeof publishedWorkShape>>,
    'packageId' | 'packageType' | 'availability' | 'availabilityRevision'>,
  context: z.core.$RefinementCtx<unknown>,
): void {
  if (workshopPackageTypeOf(work.packageId) !== work.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageId'],
      message: 'Published work identity must match its package type',
    });
  }
  if (isAvailableRevision(work.availabilityRevision) !== (work.availability === 'available')) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available package revisions must be even and withdrawn revisions odd',
    });
  }
}
