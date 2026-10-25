import 'server-only';

import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';
import {
  createDrizzleWorkshopReviewDecisionStep,
  createWorkshopReviewDecisionSubmission,
} from '@daoyuan/review/server/decision-operation';
import { getWorkshopPublicationPlanSelection } from '@/platform/publication/runtime-configuration';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';

export const submitWorkshopReviewDecision = createWorkshopReviewDecisionSubmission(
  createDrizzleWorkshopReviewDecisionStep({
    catalog: createDrizzleWorkshopValidationCatalogPort(resolveWorkshopDatabaseCacheNamespace),
    readPublicationPlanSelection: getWorkshopPublicationPlanSelection,
  }),
  startCommittedPublicationWorkflow,
);
