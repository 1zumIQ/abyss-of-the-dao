import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopWorkflowDispatchMaintenanceSummarySchemaV1,
  type WorkshopWorkflowDispatchMaintenanceExecution,
  type WorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch';
import { runWorkshopMaintenanceTargets } from '#workshop/provider/maintenance-targets';

import type { WorkshopMaintenanceFailureReporter } from '../../_lib/failure-reporting';
import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
} from '../../_lib/transport';
import type {
  WorkshopPreviewWorkflowDispatchMaintenanceRelay,
} from './preview-relay';

const maintenanceErrorSchemaV1 = createEnvelopeSchema(1, z.strictObject({
  code: z.enum([
    'INVALID_REQUEST',
    'UNAUTHORIZED',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
  message: z.string().min(1).max(256),
}));

const errorMessages = Object.freeze({
  INVALID_REQUEST: 'The Workshop workflow dispatch request is invalid',
  UNAUTHORIZED: 'The Workshop workflow dispatch request is unauthorized',
  NOT_FOUND: 'The requested Workshop maintenance endpoint does not exist',
  SERVICE_UNAVAILABLE: 'Workshop workflow dispatch is temporarily unavailable',
} as const);

type MaintenanceErrorCode = keyof typeof errorMessages;

function errorResponse(code: MaintenanceErrorCode, status: number): Response {
  return createPrivateWorkshopMaintenanceJsonResponse(
    maintenanceErrorSchemaV1,
    { schemaVersion: 1, data: { code, message: errorMessages[code] } },
    status,
  );
}

export type WorkshopWorkflowDispatchMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  getService: () => WorkshopWorkflowDispatchService;
  relayPreviewMaintenance: WorkshopPreviewWorkflowDispatchMaintenanceRelay;
  reportFailure: WorkshopMaintenanceFailureReporter;
}>;

export function createWorkshopWorkflowDispatchMaintenanceHttpHandlers(
  dependencies: WorkshopWorkflowDispatchMaintenanceHandlerDependencies,
) {
  async function runMaintenance(request: Request): Promise<Response> {
    const authorization = authorizeWorkshopMaintenanceRequest(
      request,
      dependencies.environment,
    );
    if (!authorization.ok) {
      return errorResponse(authorization.code, authorization.status);
    }
    try {
      const targets = await runWorkshopMaintenanceTargets(
        authorization.executionEnvironment,
        () => dependencies.getService().runMaintenance(),
        dependencies.relayPreviewMaintenance,
      );
      return createPrivateWorkshopMaintenanceJsonResponse(
        workshopWorkflowDispatchMaintenanceSummarySchemaV1,
        {
          schemaVersion: 1,
          data: {
            environment: authorization.executionEnvironment,
            local: targets.local,
            relayedPreview: targets.relayedPreview,
          },
        },
      );
    } catch (error) {
      dependencies.reportFailure(request, error);
      return errorResponse('SERVICE_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ runMaintenance });
}

export type { WorkshopWorkflowDispatchMaintenanceExecution };
