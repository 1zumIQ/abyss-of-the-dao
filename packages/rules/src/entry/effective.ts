import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  mergeWorkshopEntryPatches,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import { z } from 'zod';

import { workshopPatchedEntryContentSchema, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { effectiveContentFindings } from './kinds/effective';

/** Combinations can invalidate triggers or exceed Tavern limits even when each patch passes alone. */
export function effectiveReplacementSchema(kind: WorkshopEntryKind, form: 'authored' | 'published') {
  const schema: z.ZodType = workshopPatchedEntryContentSchema(kind, form);
  return schema.pipe(z.unknown().superRefine((value, context) => {
    for (const { path, message } of effectiveContentFindings(kind, value)) {
      context.addIssue({ code: 'custom', path: path.slice(1), message });
    }
  }));
}

/** Both runtime consumers derive the same effective body from independently verified evidence. */
export function mergePublishedReplacements(
  kind: WorkshopEntryKind,
  original: WorkshopEntryPatchJson,
  declarations: readonly WorkshopEntryPatchDeclaration[],
) {
  return mergeWorkshopEntryPatches({
    original,
    declarations,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: effectiveReplacementSchema(kind, 'published'),
  });
}
