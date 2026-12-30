import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { ReviewEntryKind } from './behavior';
import { entityReviewKind } from './entity';
import { regexReviewKind } from './regex';
import { scriptReviewKind } from './script';

export type { ReviewEntryKind } from './behavior';

const REVIEW_ENTRY_KINDS = {
  worldbook: entityReviewKind('worldbook'),
  character: entityReviewKind('character'),
  regex: regexReviewKind,
  script: scriptReviewKind,
} satisfies Record<WorkshopEntryKind, ReviewEntryKind>;

export function reviewEntryKind(kind: WorkshopEntryKind): ReviewEntryKind {
  return REVIEW_ENTRY_KINDS[kind];
}
