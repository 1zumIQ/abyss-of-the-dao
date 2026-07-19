import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  getWorkshopPublicationRuntime,
} from '@/modules/publication/server';
import { createDrizzleWorkshopTrustedPackageCatalogReadPort } from '@/modules/resolution/server';
import {
  createVercelWorkshopPublicationWorkflowDispatcher,
} from '@/modules/publication/workflow';
import {
  createWorkshopApprovalPublicationPlanFactory,
  createWorkshopLegacyPublicationRetryConfiguration,
} from '@/modules/review/server';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server';

import {
  createWorkshopPublicationHttpHandlers,
  type WorkshopPublicationRouteService,
} from './handlers';
import { createWorkshopPublicationRequestService } from './request-service';

let requestService: WorkshopPublicationRouteService | undefined;

function getWorkshopPublicationRequestService(): WorkshopPublicationRouteService {
  if (requestService) return requestService;
  const runtime = getWorkshopPublicationRuntime();
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  requestService = createWorkshopPublicationRequestService<WorkshopDatabaseTransaction>({
    identity: workshopRequestIdentity,
    administration: runtime.administrationService,
    administrationMutation: runtime.administrationMutationService,
    legacyConfiguration: createWorkshopLegacyPublicationRetryConfiguration({
      catalog: createPublishedWorkshopValidationCatalogPort(
        trustedPackages.loadTrustedPackages,
      ),
      approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory(
        runtime.planSelection,
      ),
    }),
    dispatcher: createVercelWorkshopPublicationWorkflowDispatcher(
      runtime.dispatchService,
    ),
  });
  return requestService;
}

export const workshopPublicationHttpHandlers = createWorkshopPublicationHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopPublicationRequestService,
});
