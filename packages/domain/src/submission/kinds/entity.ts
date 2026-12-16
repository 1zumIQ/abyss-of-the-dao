import { normalizeDraftEntityContent } from '@daoyuan/domain/entry-content/draft-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { SubmissionEntryKind } from './behavior';

/** Worldbook and Character entries share the entity body and its images. */
export const entitySubmissionKind: SubmissionEntryKind<WorkshopEntityEntryKind> = {
  releasedEntry: entry => ({ type: entry.type, content: normalizeDraftEntityContent(entry.content) }),
};
