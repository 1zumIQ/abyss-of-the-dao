import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  didWorkshopRegistryMaintenanceCommitGeneration,
  type WorkshopRegistryMaintenanceService,
} from '@/modules/registry/server/publication/maintenance';

import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
} from '../../_lib/transport';
import {
  runWorkshopMaintenanceTargets,
} from '#workshop/provider/maintenance-targets';
import type { WorkshopMaintenanceFailureReporter } from '../../_lib/failure-reporting';
import {
  workshopRegistryMaintenanceSummarySchemaV1,
  type WorkshopRegistryMaintenanceExecution,
} from '@/modules/registry/domain';
import type { WorkshopPreviewRegistryMaintenanceRelay } from './preview-relay';

const maintenanceErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);

const maintenanceErrorSchemaV1 = createEnvelopeSchema(
  1,
  z.object({
    code: maintenanceErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type MaintenanceErrorCode = z.infer<typeof maintenanceErrorCodeSchema>;

const errorMessages = Object.freeze({
  INVALID_REQUEST: 'The Workshop Registry maintenance request is invalid',
  UNAUTHORIZED: 'The Workshop Registry maintenance request is unauthorized',
  NOT_FOUND: 'The requested Workshop maintenance endpoint does not exist',
  SERVICE_UNAVAILABLE: 'Workshop Registry maintenance is temporarily unavailable',
} satisfies Readonly<Record<MaintenanceErrorCode, string>>);

export type WorkshopRegistryMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  getMaintenanceService: () => WorkshopRegistryMaintenanceService;
  relayPreviewMaintenance: WorkshopPreviewRegistryMaintenanceRelay;
  refreshConsumerPages: () => void | Promise<void>;
  reportFailure: WorkshopMaintenanceFailureReporter;
}>;

function errorResponse(code: MaintenanceErrorCode, status: number): Response {
  return createPrivateWorkshopMaintenanceJsonResponse(maintenanceErrorSchemaV1, {
    schemaVersion: 1,
    data: { code, message: errorMessages[code] },
  }, status);
}

export function createWorkshopRegistryMaintenanceHttpHandlers(
  dependencies: WorkshopRegistryMaintenanceHandlerDependencies,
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
      const service = dependencies.getMaintenanceService();
      const targets = await runWorkshopMaintenanceTargets(
        authorization.executionEnvironment,
        async () => {
          const execution = await service.runMaintenance();
          if (didWorkshopRegistryMaintenanceCommitGeneration(execution)) {
            await dependencies.refreshConsumerPages();
          }
          return execution;
        },
        dependencies.relayPreviewMaintenance,
      );
      return createPrivateWorkshopMaintenanceJsonResponse(
        workshopRegistryMaintenanceSummarySchemaV1,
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

export type { WorkshopRegistryMaintenanceExecution };
