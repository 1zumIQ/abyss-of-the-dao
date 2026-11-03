import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { ReviewEntryKind } from './behavior';
import { characterReviewKind } from './character';
import { regexReviewKind } from './regex';
import { scriptReviewKind } from './script';
import { worldbookReviewKind } from './worldbook';

export type { ReviewEntryKind } from './behavior';
export { ModalSummaryHead } from './modal-summary-head';

/** Per-kind entry labels, detail views and modals, in entry group order. */
const REVIEW_ENTRY_KINDS = {
  worldbook: worldbookReviewKind,
  character: characterReviewKind,
  regex: regexReviewKind,
  script: scriptReviewKind,
} satisfies Record<WorkshopEntryKind, ReviewEntryKind>;

export const REVIEW_ENTRY_GROUP_ORDER = Object.keys(REVIEW_ENTRY_KINDS) as readonly WorkshopEntryKind[];

export function reviewEntryKind(kind: WorkshopEntryKind): ReviewEntryKind {
  return REVIEW_ENTRY_KINDS[kind];
}
