import type { WorkshopAuthoringDashboardStageV1 } from '@daoyuan/editor/authoring/domain';

/** How far one step of edit, review and publish has come. */
export type StageStepState = 'pending' | 'done' | 'current' | 'failed';

/** The edit, review and publish steps of a work at its stage. */
export function stageStepStates(
  stage: WorkshopAuthoringDashboardStageV1,
): readonly [edit: StageStepState, review: StageStepState, publish: StageStepState] {
  switch (stage) {
    case 'draft':
    case 'validating':
      return ['current', 'pending', 'pending'];
    case 'awaiting_review':
      return ['done', 'current', 'pending'];
    case 'rejected':
      return ['done', 'failed', 'pending'];
    case 'approved':
    case 'publishing':
      return ['done', 'done', 'current'];
    case 'publish_failed':
      return ['done', 'done', 'failed'];
    case 'published':
    case 'removed':
      return ['done', 'done', 'done'];
  }
}
