import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch/runtime';

import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import {
  createDrizzleWorkshopValidationServiceDependencies,
} from './drizzle-service-dependencies';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from './ruleset-version';
import { createWorkshopValidationRequestOperations } from './service';

export function createWorkshopValidationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopValidationRequestService {
  return createWorkshopValidationRequestService(
    requestIdentity,
    // Requests admit and promote by ruleset version; only Workflow runs rules.
    createWorkshopValidationRequestOperations({
      ...createDrizzleWorkshopValidationServiceDependencies(environment),
      registry: Object.freeze({
        rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
      }),
    }),
    Object.freeze({
      async enqueueValidationRun(validationRunId: string) {
        await getWorkshopWorkflowDispatchService().dispatch({
          kind: 'validation',
          validationRunId,
        });
      },
    }),
  );
}
