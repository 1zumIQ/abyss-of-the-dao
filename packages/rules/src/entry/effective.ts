import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  createWorkshopEntryPatchMerger,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import * as z from 'zod';

import { workshopPatchedEntryContentSchema, type PublishedReplacement, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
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

type PublishedMerge<K extends WorkshopEntryKind> =
  | Exclude<WorkshopEntryMergeResult, { status: 'merged' }>
  | (Omit<Extract<WorkshopEntryMergeResult, { status: 'merged' }>, 'content'> & PublishedReplacement<K>);

/** Both runtime consumers derive the same effective body from independently verified evidence. */
export function createPublishedReplacementMerger<K extends WorkshopEntryKind>(
  kind: K,
  original: WorkshopEntryPatchJson,
  history?: Pick<Parameters<typeof createWorkshopEntryPatchMerger>[0], 'historicalOriginal' | 'bodyHashes'>,
) {
  const merge = createWorkshopEntryPatchMerger({
    original,
    ...history,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: effectiveReplacementSchema(kind, 'published'),
  });
  return (declarations: Parameters<typeof merge>[0]): PublishedMerge<K> => {
    const result = merge(declarations);
    // The original is verified and the merger checks edits and combinations with this kind's schema.
    return result.status === 'merged' ? { ...result, kind } as PublishedMerge<K> : result;
  };
}
