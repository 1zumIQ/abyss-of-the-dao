import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  workshopPublicationCleanupBatchResultSchemaV1,
  workshopPublicationCleanupEnvironmentSchema,
  workshopPublicationCleanupExecutionSchemaV1,
  workshopPublicationCleanupSummarySchemaV1,
  type WorkshopPublicationCleanupBatchResult,
  type WorkshopPublicationCleanupExecution,
} from './contracts';
import { workshopPublicationCleanupMaintenanceSecretSchema } from './preview-relay';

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
  return Response.json(maintenanceErrorSchemaV1.parse({
    schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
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
  return new Set([expectedSecret, ...otherSecrets]).size === otherSecrets.length + 1;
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
    const executionEnvironment = workshopPublicationCleanupEnvironmentSchema.safeParse(
      dependencies.environment.VERCEL_ENV,
    );
    const secret = executionEnvironment.success && executionEnvironment.data === 'preview'
      ? workshopPublicationCleanupMaintenanceSecretSchema.safeParse(
        dependencies.environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET,
      )
      : workshopPublicationCleanupMaintenanceSecretSchema.safeParse(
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
      const runLocal = () => runFairBoundedBatches(
        dependencies.getMaintenanceService(),
      );
      let local: WorkshopPublicationCleanupExecution;
      let relayedPreview: WorkshopPublicationCleanupExecution | null = null;
      if (executionEnvironment.data === 'production') {
        const [localResult, relayResult] = await Promise.allSettled([
          runLocal(),
          dependencies.relayPreviewMaintenance(),
        ]);
        if (localResult.status === 'rejected' || relayResult.status === 'rejected') {
          throw new Error('Workshop publication cleanup did not complete');
        }
        local = localResult.value;
        relayedPreview = relayResult.value;
      } else {
        local = await runLocal();
      }
      return Response.json(workshopPublicationCleanupSummarySchemaV1.parse({
        schemaVersion: WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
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

export {
  WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  workshopPublicationCleanupSummarySchemaV1,
} from './contracts';
