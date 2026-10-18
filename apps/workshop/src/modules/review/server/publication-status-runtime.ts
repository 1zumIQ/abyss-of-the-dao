import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  getWorkshopPublicationAdministrationService,
} from '@/modules/publication/server/administration-runtime';

import {
  createWorkshopPublicationRequestService,
  type WorkshopPublicationRequestService,
} from './publication-request-service';

function retryRuntimeRequired(): never {
  throw new Error('Workshop publication retry requires the Workflow runtime');
}

let requestService: WorkshopPublicationRequestService | undefined;

export function getWorkshopPublicationStatusRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPublicationRequestService {
  requestService ??= createWorkshopPublicationRequestService({
    identity: requestIdentity,
    administration: getWorkshopPublicationAdministrationService(),
    administrationMutation: Object.freeze({
      registerManualRetry: async () => retryRuntimeRequired(),
    }),
    legacyConfiguration: Object.freeze({
      configureForRetry: async () => retryRuntimeRequired(),
    }),
    dispatcher: Object.freeze({
      dispatchRegisteredAttempt: async () => retryRuntimeRequired(),
    }),
  });
  return requestService;
}
