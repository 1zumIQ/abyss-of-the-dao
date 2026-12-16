import { z } from 'zod';

import { workshopPatchedEntryContentSchema, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { effectiveContentFindings } from './kinds/effective';

/** Combinations can invalidate triggers or exceed Tavern limits even when each patch passes alone. */
export function effectiveReplacementSchema(kind: WorkshopEntryKind, form: 'authored' | 'published') {
  return workshopPatchedEntryContentSchema(kind, form).pipe(z.unknown().superRefine((value, context) => {
    for (const { path, message } of effectiveContentFindings(kind, value)) {
      context.addIssue({ code: 'custom', path: path.slice(1), message });
    }
  }));
}
