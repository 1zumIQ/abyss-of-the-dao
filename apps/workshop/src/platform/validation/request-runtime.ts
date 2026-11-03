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
} from '@daoyuan/validation/server/request-service';
import {
  createDrizzleValidationPorts,
} from '@daoyuan/validation/server/drizzle-service-dependencies';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from '@daoyuan/rules/submission/ruleset-version';
import { createWorkshopValidationRequestOperations } from '@daoyuan/validation/server/service';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { deferWorkshopScriptReviewAdmission } from '@/platform/script-review/admission';

import { workshopValidationBindings } from './bindings';

export function createWorkshopValidationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopValidationRequestService {
  return createWorkshopValidationRequestService(
    requestIdentity,
    // Requests admit and promote by ruleset version; only Workflow runs rules.
    createWorkshopValidationRequestOperations({
      ...createDrizzleValidationPorts(environment, workshopValidationBindings),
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
    deferWorkshopCleanupOutbox,
    deferWorkshopScriptReviewAdmission,
  );
}
