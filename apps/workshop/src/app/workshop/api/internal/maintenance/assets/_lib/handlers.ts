import 'server-only';

import type {
  WorkshopImageAssetMaintenanceService,
} from '@/modules/assets/server/runtime';
import type {
  WorkshopImageMaintenanceBatchResult,
} from '@/modules/assets/server/service';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE,
  WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  workshopAssetMaintenanceBatchSummarySchemaV1,
  workshopAssetMaintenanceExecutionSchemaV1,
  workshopAssetMaintenanceSummarySchemaV1,
  type WorkshopAssetMaintenanceBatchSummary,
  type WorkshopAssetMaintenanceExecution,
} from './contracts';
import type { WorkshopPreviewMaintenanceRelay } from './preview-relay';
import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
} from '../../_lib/transport';
import {
  runWorkshopMaintenanceTargets,
} from '#workshop/provider/maintenance-targets';

export {
  WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE,
  WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  workshopAssetMaintenanceSummarySchemaV1,
} from './contracts';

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

export type WorkshopAssetMaintenanceHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  getMaintenanceService: () => WorkshopImageAssetMaintenanceService;
  relayPreviewMaintenance: WorkshopPreviewMaintenanceRelay;
}>;

type MaintenanceErrorCode = z.infer<typeof maintenanceErrorCodeSchema>;

const errorMessages = Object.freeze({
  INVALID_REQUEST: 'The Workshop asset maintenance request is invalid',
  UNAUTHORIZED: 'The Workshop asset maintenance request is unauthorized',
  NOT_FOUND: 'The requested Workshop maintenance endpoint does not exist',
  SERVICE_UNAVAILABLE: 'Workshop asset maintenance is temporarily unavailable',
} satisfies Readonly<Record<MaintenanceErrorCode, string>>);

function errorResponse(code: MaintenanceErrorCode, status: number): Response {
  return createPrivateWorkshopMaintenanceJsonResponse(maintenanceErrorSchemaV1, {
    schemaVersion: 1,
    data: { code, message: errorMessages[code] },
  }, status);
}

const maintenanceBatchResultSchema = z.strictObject({
  claimedCount: z.number().int().min(0).max(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE),
  completedCount: z.number().int().min(0).max(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE),
  failedCount: z.number().int().min(0).max(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE),
}).superRefine((value, context) => {
  if (value.completedCount + value.failedCount !== value.claimedCount) {
    context.addIssue({
      code: 'custom',
      message: 'Completed and failed maintenance counts must equal claimed count',
    });
  }
});

type MutableMaintenanceSummary = {
  batchesRun: number;
  claimedCount: number;
  completedCount: number;
  failedCount: number;
  lastClaimedCount: number;
};

function addBatchResult(
  summary: MutableMaintenanceSummary,
  result: WorkshopImageMaintenanceBatchResult,
): void {
  const parsed = maintenanceBatchResultSchema.parse(result);
  summary.batchesRun += 1;
  summary.claimedCount += parsed.claimedCount;
  summary.completedCount += parsed.completedCount;
  summary.failedCount += parsed.failedCount;
  summary.lastClaimedCount = parsed.claimedCount;
}

function finalizeBatchSummary(
  summary: MutableMaintenanceSummary,
): WorkshopAssetMaintenanceBatchSummary {
  return workshopAssetMaintenanceBatchSummarySchemaV1.parse({
    batchesRun: summary.batchesRun,
    claimedCount: summary.claimedCount,
    completedCount: summary.completedCount,
    failedCount: summary.failedCount,
    hasMore: summary.lastClaimedCount === WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE,
  });
}

async function runFairBoundedBatches(
  service: WorkshopImageAssetMaintenanceService,
): Promise<WorkshopAssetMaintenanceExecution> {
  const expiry: MutableMaintenanceSummary = {
    batchesRun: 0,
    claimedCount: 0,
    completedCount: 0,
    failedCount: 0,
    lastClaimedCount: 0,
  };
  const garbageCollection: MutableMaintenanceSummary = { ...expiry };
  for (let round = 0; round < WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES; round += 1) {
    const [expiryResult, garbageCollectionResult] = await Promise.allSettled([
      service.runExpiryBatch(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE),
      service.runGcBatch(WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE),
    ]);
    if (
      expiryResult.status === 'rejected'
      || garbageCollectionResult.status === 'rejected'
    ) {
      throw new Error('Workshop asset maintenance batch failed');
    }
    addBatchResult(expiry, expiryResult.value);
    addBatchResult(garbageCollection, garbageCollectionResult.value);
    if (
      expiryResult.value.claimedCount < WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE
      && garbageCollectionResult.value.claimedCount < WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE
    ) break;
  }
  return workshopAssetMaintenanceExecutionSchemaV1.parse({
    expiry: finalizeBatchSummary(expiry),
    garbageCollection: finalizeBatchSummary(garbageCollection),
  });
}

export function createWorkshopAssetMaintenanceHttpHandlers(
  dependencies: WorkshopAssetMaintenanceHandlerDependencies,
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
      const runLocal = async () => runFairBoundedBatches(service);
      const { local, relayedPreview } = await runWorkshopMaintenanceTargets(
        authorization.executionEnvironment,
        runLocal,
        dependencies.relayPreviewMaintenance,
      );
      return createPrivateWorkshopMaintenanceJsonResponse(
        workshopAssetMaintenanceSummarySchemaV1,
        {
          schemaVersion: 1,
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
        'assets',
        'run_asset_maintenance',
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
