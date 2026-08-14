import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import {
  createDrizzleWorkshopValidationManualRestartPersistence,
} from '@/modules/validation/server/manual-restart-persistence';
import {
  createWorkshopValidationManualRestartRequestService,
} from '@/modules/validation/server/manual-restart-request-service';
import { withWorkshopDb } from '@/platform/database/server/client';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';

import {
  createWorkshopValidationManualRestartHttpHandler,
} from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const persistence = createDrizzleWorkshopValidationManualRestartPersistence();
const requestService = createWorkshopValidationManualRestartRequestService({
  identity: requestIdentity,
  generateId: uuidV7,
  administration: Object.freeze({
    registerManualRestart(record) {
      return withWorkshopDb(
        (database) => database.transaction(
          (transaction) => persistence.registerManualRestart(
            transaction,
            record,
          ),
        ),
      );
    },
  }),
  dispatcher: Object.freeze({
    async dispatchValidationRun(validationRunId) {
      await getWorkshopWorkflowDispatchService().dispatch({
        kind: 'validation',
        validationRunId,
      });
    },
  }),
});

export const workshopValidationManualRestartHttpHandler =
  createWorkshopValidationManualRestartHttpHandler({
    environment: process.env,
    getRequestService: () => requestService,
  });
