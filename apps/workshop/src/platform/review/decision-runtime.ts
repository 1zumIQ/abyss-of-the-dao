import 'server-only';

import {
  createDrizzleWorkshopReviewDecisionStep,
  createWorkshopReviewDecisionSubmission,
} from '@daoyuan/review/server/decision-operation';
import { getWorkshopPublicationPlanSelection } from '@/platform/publication/runtime-configuration';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const submitWorkshopReviewDecision = createWorkshopReviewDecisionSubmission(
  createDrizzleWorkshopReviewDecisionStep({
    catalog: workshopValidationCatalog,
    readPublicationPlanSelection: getWorkshopPublicationPlanSelection,
  }),
  startCommittedPublicationWorkflow,
);
