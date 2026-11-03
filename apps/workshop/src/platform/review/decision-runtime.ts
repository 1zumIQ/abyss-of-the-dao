import 'server-only';

import {
  createDrizzleWorkshopReviewDecisionStep,
  createWorkshopReviewDecisionSubmission,
} from '@daoyuan/review/server/decision-operation';
import { createDrizzleScriptReviewDecisionParticipant } from '@daoyuan/script-review/server/decision-participant';
import { getWorkshopPublicationPlanSelection } from '@/platform/publication/runtime-configuration';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const submitWorkshopReviewDecision = createWorkshopReviewDecisionSubmission(
  createDrizzleWorkshopReviewDecisionStep({
    catalog: workshopValidationCatalog,
    readPublicationPlanSelection: getWorkshopPublicationPlanSelection,
    // Script Review records the analysis view the reviewer saw in the decision's transaction.
    analysis: createDrizzleScriptReviewDecisionParticipant(),
  }),
  startCommittedPublicationWorkflow,
);
