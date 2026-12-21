import type { WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

/** Normalize a Draft body. The released schema checks it after integer conversion. */
export type SubmissionEntryKind<Kind extends WorkshopEntryKind> = (
  content: WorkshopEntryContent<Kind, 'draft'>,
) => unknown;
