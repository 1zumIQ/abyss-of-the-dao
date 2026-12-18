import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  mergeWorkshopEntryPatches,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import { z } from 'zod';

import { workshopPatchedEntryContentSchema, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { effectiveContentFindings } from './kinds/effective';

const effectiveSchemas = new Map<string, z.ZodType>();

/** Combinations can invalidate triggers or exceed Tavern limits even when each patch passes alone. */
export function effectiveReplacementSchema(kind: WorkshopEntryKind, form: 'authored' | 'published') {
  const key = `${form}:${kind}`;
  const existing = effectiveSchemas.get(key);
  if (existing) return existing;
  const schema: z.ZodType = workshopPatchedEntryContentSchema(kind, form);
  const effective = schema.pipe(z.unknown().superRefine((value, context) => {
    for (const { path, message } of effectiveContentFindings(kind, value)) {
      context.addIssue({ code: 'custom', path: path.slice(1), message });
    }
  }));
  effectiveSchemas.set(key, effective);
  return effective;
}

/** Both runtime consumers derive the same effective body from independently verified evidence. */
export function mergePublishedReplacements(
  kind: WorkshopEntryKind,
  original: WorkshopEntryPatchJson,
  declarations: readonly WorkshopEntryPatchDeclaration[],
  history?: Pick<Parameters<typeof mergeWorkshopEntryPatches>[0], 'historicalOriginal' | 'bodyHashes'>,
) {
  return mergeWorkshopEntryPatches({
    original,
    declarations,
    ...history,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: effectiveReplacementSchema(kind, 'published'),
  });
}
