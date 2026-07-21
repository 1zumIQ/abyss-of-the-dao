import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  workshopPublicationCleanupBatchResultSchemaV1,
  workshopPublicationCleanupExecutionSchemaV1,
  workshopPublicationCleanupSummarySchemaV1,
  type WorkshopPublicationCleanupBatchResult,
  type WorkshopPublicationCleanupExecution,
} from './contracts';
import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
  runWorkshopMaintenanceTargets,
} from '../../_lib/transport';

const maintenanceErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);

const maintenanceErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  z.object({
    code: maintenanceErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type MaintenanceErrorCode = z.infer<typeof maintenanceErrorCodeSchema>;

const errorMessages = Object.freeze({
  INVALID_REQUEST: 'The Workshop publication cleanup request is invalid',
  UNAUTHORIZED: 'The Workshop publication cleanup request is unauthorized',
  NOT_FOUND: 'The requested Workshop maintenance endpoint does not exist',
  SERVICE_UNAVAILABLE: 'Workshop publication cleanup is temporarily unavailable',
} satisfies Readonly<Record<MaintenanceErrorCode, string>>);

export type WorkshopPublicationCleanupMaintenanceService = Readonly<{
  runCleanupBatch: (
    batchSize: number,
  ) => Promise<WorkshopPublicationCleanupBatchResult>;
}>;

export type WorkshopPublicationCleanupMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  getMaintenanceService: () => WorkshopPublicationCleanupMaintenanceService;
  relayPreviewMaintenance: () => Promise<WorkshopPublicationCleanupExecution>;
}>;

function errorResponse(code: MaintenanceErrorCode, status: number): Response {
  return createPrivateWorkshopMaintenanceJsonResponse(maintenanceErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
    data: { code, message: errorMessages[code] },
  }, status);
}

async function runFairBoundedBatches(
  service: WorkshopPublicationCleanupMaintenanceService,
): Promise<WorkshopPublicationCleanupExecution> {
  let batchesRun = 0;
  let claimedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let lastClaimedCount = 0;

  for (
    let batch = 0;
    batch < WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES;
    batch += 1
  ) {
    const result = workshopPublicationCleanupBatchResultSchemaV1.parse(
      await service.runCleanupBatch(WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE),
    );
    batchesRun += 1;
    claimedCount += result.claimedCount;
    completedCount += result.completedCount;
    failedCount += result.failedCount;
    lastClaimedCount = result.claimedCount;
    if (result.claimedCount < WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE) break;
  }

  return workshopPublicationCleanupExecutionSchemaV1.parse({
    batchesRun,
    claimedCount,
    completedCount,
    failedCount,
    hasMore: lastClaimedCount === WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  });
}

export function createWorkshopPublicationCleanupMaintenanceHttpHandlers(
  dependencies: WorkshopPublicationCleanupMaintenanceHandlerDependencies,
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
      const runLocal = () => runFairBoundedBatches(
        dependencies.getMaintenanceService(),
      );
      const { local, relayedPreview } = await runWorkshopMaintenanceTargets(
        authorization.executionEnvironment,
        runLocal,
        dependencies.relayPreviewMaintenance,
      );
      return createPrivateWorkshopMaintenanceJsonResponse(
        workshopPublicationCleanupSummarySchemaV1,
        {
          schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
          data: {
            environment: authorization.executionEnvironment,
            local,
            relayedPreview,
          },
        },
      );
    } catch {
      return errorResponse('SERVICE_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ runMaintenance });
}

export {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  workshopPublicationCleanupSummarySchemaV1,
} from './contracts';
