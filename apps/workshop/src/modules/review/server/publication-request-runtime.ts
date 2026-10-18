import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  getWorkshopPublicationAdministrationService,
} from '@/modules/publication/server/administration-runtime';
import {
  getWorkshopPublicationPlanSelection,
} from '@/modules/publication/server/runtime-configuration';
import {
  getWorkshopPublicationAdministrationMutationService,
  getWorkshopPublicationRequestDispatchService,
} from '@/modules/publication/server/request-orchestration-runtime';
import {
  createVercelWorkshopPublicationWorkflowDispatcher,
} from '@/modules/publication/workflow';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server/published-catalog';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createWorkshopApprovalPublicationPlanFactory,
} from './approval-publication';
import {
  createWorkshopLegacyPublicationRetryConfiguration,
} from './legacy-publication';
import {
  createWorkshopPublicationRequestService,
  type WorkshopPublicationRequestService,
} from './publication-request-service';

let requestService: WorkshopPublicationRequestService | undefined;

/**
 * Database, catalog, and Workflow adapters are composed lazily after the
 * route's enablement boundary. App Router owns no publication orchestration.
 */
export function getWorkshopPublicationRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPublicationRequestService {
  if (requestService) return requestService;
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  requestService = createWorkshopPublicationRequestService<WorkshopDatabaseTransaction>({
    identity: requestIdentity,
    administration: getWorkshopPublicationAdministrationService(),
    administrationMutation:
      getWorkshopPublicationAdministrationMutationService(),
    legacyConfiguration: createWorkshopLegacyPublicationRetryConfiguration({
      catalog: createPublishedWorkshopValidationCatalogPort(
        trustedPackages.loadTrustedPackages,
      ),
      approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory(
        getWorkshopPublicationPlanSelection(),
      ),
    }),
    dispatcher: createVercelWorkshopPublicationWorkflowDispatcher(
      getWorkshopPublicationRequestDispatchService(),
    ),
  });
  return requestService;
}
