import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch/runtime';

import {
  createWorkshopValidationRequestService,
  type WorkshopValidationRequestService,
} from './request-service';
import {
  createDrizzleValidationPorts,
} from './drizzle-service-dependencies';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from '@daoyuan/rules/submission/ruleset-version';
import { createWorkshopValidationRequestOperations } from './service';

export function createWorkshopValidationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopValidationRequestService {
  return createWorkshopValidationRequestService(
    requestIdentity,
    // Requests admit and promote by ruleset version; only Workflow runs rules.
    createWorkshopValidationRequestOperations({
      ...createDrizzleValidationPorts(environment),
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
