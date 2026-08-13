import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST,
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  WORKSHOP_PUBLICATION_CLEANUP_WORK_WINDOW_MS,
  workshopPublicationCleanupBatchResultSchemaV1,
  workshopPublicationCleanupExecutionSchemaV1,
  workshopPublicationCleanupSummarySchemaV1,
  type WorkshopPublicationCleanupBatchResult,
  type WorkshopPublicationCleanupExecution,
} from './contracts';
import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
} from '../../_lib/transport';
import {
  runWorkshopMaintenanceTargets,
} from '#workshop/provider/maintenance-targets';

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
    budget: Readonly<{
      deadlineAt: number;
      signal?: AbortSignal;
    }>,
  ) => Promise<WorkshopPublicationCleanupBatchResult>;
}>;

export type WorkshopPublicationCleanupMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  getMaintenanceService: () => WorkshopPublicationCleanupMaintenanceService;
  relayPreviewMaintenance: () => Promise<WorkshopPublicationCleanupExecution>;
  now?: () => number;
}>;

function errorResponse(code: MaintenanceErrorCode, status: number): Response {
  return createPrivateWorkshopMaintenanceJsonResponse(maintenanceErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
    data: { code, message: errorMessages[code] },
  }, status);
}

async function runFairBoundedBatches(
  service: WorkshopPublicationCleanupMaintenanceService,
  budget: Readonly<{ deadlineAt: number; signal?: AbortSignal }>,
): Promise<WorkshopPublicationCleanupExecution> {
  let batchesRun = 0;
  let claimedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let hasMore = false;

  for (
    let batch = 0;
    batch < WORKSHOP_PUBLICATION_CLEANUP_BATCH_PASSES_PER_REQUEST;
    batch += 1
  ) {
    const result = workshopPublicationCleanupBatchResultSchemaV1.parse(
      await service.runCleanupBatch(
        WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
        budget,
      ),
    );
    batchesRun += 1;
    claimedCount += result.claimedCount;
    completedCount += result.completedCount;
    failedCount += result.failedCount;
    hasMore = result.hasMore;
    if (
      result.deadlineReached
      || !result.hasMore
      || result.claimedCount === 0
    ) break;
  }

  return workshopPublicationCleanupExecutionSchemaV1.parse({
    batchesRun,
    claimedCount,
    completedCount,
    failedCount,
    hasMore,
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
      const startedAt = dependencies.now?.() ?? Date.now();
      const budget = Object.freeze({
        deadlineAt: startedAt + WORKSHOP_PUBLICATION_CLEANUP_WORK_WINDOW_MS,
        signal: request.signal,
      });
      const runLocal = () => runFairBoundedBatches(
        dependencies.getMaintenanceService(),
        budget,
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
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'publication',
        'run_publication_cleanup',
        () => ({
          response: errorResponse('SERVICE_UNAVAILABLE', 503),
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
        }),
        request,
      );
    }
  }

  return Object.freeze({ runMaintenance });
}

export {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  workshopPublicationCleanupSummarySchemaV1,
} from './contracts';
