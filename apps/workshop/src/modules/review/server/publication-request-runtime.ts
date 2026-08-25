import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  getWorkshopPublicationAdministrationService,
} from '@/modules/publication/server/administration-runtime';
import {
  getWorkshopPublicationAdministrationMutationService,
} from '@/modules/publication/server/request-orchestration-runtime';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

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
  requestService = createWorkshopPublicationRequestService<WorkshopDatabaseTransaction>({
    identity: requestIdentity,
    administration: getWorkshopPublicationAdministrationService(),
    administrationMutation:
      getWorkshopPublicationAdministrationMutationService(),
    dispatcher: Object.freeze({
      async dispatchRegisteredAttempt(releasePublicationId: string) {
        return getWorkshopWorkflowDispatchService().dispatch({
          kind: 'publication',
          releasePublicationId,
        });
      },
    }),
  });
  return requestService;
}
