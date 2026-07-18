import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import type {
  WorkshopImageAssetMaintenanceService,
  WorkshopImageMaintenanceBatchResult,
} from '@/modules/assets/server';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE,
  WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  workshopAssetMaintenanceBatchSummarySchemaV1,
  workshopAssetMaintenanceExecutionSchemaV1,
  workshopAssetMaintenanceSummarySchemaV1,
  workshopMaintenanceEnvironmentSchema,
  type WorkshopAssetMaintenanceBatchSummary,
  type WorkshopAssetMaintenanceExecution,
} from './contracts';
import {
  workshopPreviewMaintenanceSecretSchema,
  type WorkshopPreviewMaintenanceRelay,
} from './preview-relay';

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
  z.strictObject({
    code: maintenanceErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
).strict();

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
  return Response.json(maintenanceErrorSchemaV1.parse({
    schemaVersion: 1,
    data: { code, message: errorMessages[code] },
  }), {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

function digestSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

function hasValidBearerSecret(request: Request, expectedSecret: string): boolean {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return false;
  const candidate = authorization.slice('Bearer '.length);
  if (candidate.length === 0 || candidate.length > 256) return false;
  return timingSafeEqual(digestSecret(candidate), digestSecret(expectedSecret));
}

function hasDistinctMaintenanceSecrets(
  environment: Readonly<Record<string, string | undefined>>,
  expectedSecret: string,
): boolean {
  const otherSecrets = [
    ...(environment.VERCEL_ENV === 'preview'
      ? [environment.CRON_SECRET]
      : [environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET]),
    environment.DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET,
  ].filter((value): value is string => Boolean(value));
  const configuredSecrets = [expectedSecret, ...otherSecrets];
  return new Set(configuredSecrets).size === configuredSecrets.length;
}

function hasValidMaintenanceSecretScope(
  environment: Readonly<Record<string, string | undefined>>,
  executionEnvironment: 'development' | 'preview' | 'production',
): boolean {
  if (executionEnvironment !== 'preview') return true;
  return !environment.CRON_SECRET
    && !environment.DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET;
}

function hasNoRequestBody(request: Request): boolean {
  if (request.body !== null || request.headers.has('transfer-encoding')) return false;
  const contentLength = request.headers.get('content-length');
  return contentLength === null || /^\s*0\s*$/u.test(contentLength);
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
    const executionEnvironment = workshopMaintenanceEnvironmentSchema.safeParse(
      dependencies.environment.VERCEL_ENV,
    );
    const secret = executionEnvironment.success && executionEnvironment.data === 'preview'
      ? workshopPreviewMaintenanceSecretSchema.safeParse(
        dependencies.environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET,
      )
      : workshopPreviewMaintenanceSecretSchema.safeParse(
        dependencies.environment.CRON_SECRET,
      );
    if (
      dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
      || !executionEnvironment.success
      || !secret.success
      || !hasDistinctMaintenanceSecrets(dependencies.environment, secret.data)
      || !hasValidMaintenanceSecretScope(
        dependencies.environment,
        executionEnvironment.data,
      )
    ) {
      return errorResponse('NOT_FOUND', 404);
    }
    if (!hasValidBearerSecret(request, secret.data)) {
      return errorResponse('UNAUTHORIZED', 401);
    }
    if (
      request.method !== 'GET'
      || new URL(request.url).searchParams.size > 0
      || !hasNoRequestBody(request)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }

    try {
      const service = dependencies.getMaintenanceService();
      const runLocal = async () => runFairBoundedBatches(service);
      let local: WorkshopAssetMaintenanceExecution;
      let relayedPreview: WorkshopAssetMaintenanceExecution | null = null;
      if (executionEnvironment.data === 'production') {
        const [localResult, relayResult] = await Promise.allSettled([
          runLocal(),
          dependencies.relayPreviewMaintenance(),
        ]);
        if (localResult.status === 'rejected' || relayResult.status === 'rejected') {
          throw new Error('Workshop asset maintenance did not complete');
        }
        local = localResult.value;
        relayedPreview = relayResult.value;
      } else {
        local = await runLocal();
      }
      return Response.json(workshopAssetMaintenanceSummarySchemaV1.parse({
        schemaVersion: 1,
        data: {
          environment: executionEnvironment.data,
          local,
          relayedPreview,
        },
      }), { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch {
      return errorResponse('SERVICE_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ runMaintenance });
}
