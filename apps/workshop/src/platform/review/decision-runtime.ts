import 'server-only';

import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';

import {
  createDrizzleWorkshopReviewDecisionStep,
  createWorkshopReviewDecisionSubmission,
} from '@daoyuan/review/server/decision-operation';
import { createDrizzleScriptReviewDecisionParticipant } from '@daoyuan/script-review/server/decision-participant';
import { getWorkshopPublicationPlanSelection } from '@/platform/publication/runtime-configuration';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const submitWorkshopReviewDecision = createWorkshopReviewDecisionSubmission(
  createDrizzleWorkshopReviewDecisionStep({
    catalog: workshopValidationCatalog,
    // Rejection feedback may point into a Regex/script body, read from the
    // submission's own private resources.
    entryContent: (packageRecordId) => createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId,
    }),
    readPublicationPlanSelection: getWorkshopPublicationPlanSelection,
    // Script Review records the analysis view the reviewer saw in the decision's transaction.
    analysis: createDrizzleScriptReviewDecisionParticipant(),
  }),
  startCommittedPublicationWorkflow,
);
