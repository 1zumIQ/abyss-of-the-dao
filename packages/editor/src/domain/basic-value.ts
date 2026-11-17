import { workshopPackageTagsSchema } from '@daoyuan/domain/dymod/package-tags';
import {
  packageSummaryInputSchema,
  packageTitleInputSchema,
} from '@daoyuan/domain/mod-content/primitives';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

/** Author-editable package metadata shown and saved by the basic section. */
export const workshopAuthoringBasicValueSchemaV1 = z.strictObject({
  version: normalizedTextSchema,
  displayName: packageTitleInputSchema,
  summary: packageSummaryInputSchema,
  tags: workshopPackageTagsSchema,
});

export type WorkshopAuthoringBasicValueV1 = z.infer<
  typeof workshopAuthoringBasicValueSchemaV1
>;
