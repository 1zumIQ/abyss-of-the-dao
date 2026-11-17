import 'server-only';

import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createDrizzleScriptReviewReportCleanupPersistence } from '@daoyuan/script-review/server/drizzle-report-cleanup-persistence';
import {
  createScriptReviewReportCleanup,
  type ScriptReviewReportCleanupService,
} from '@daoyuan/script-review/server/report-cleanup';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { resolveWorkshopRuntimeDatabaseConfig, withWorkshopDb } from '@/platform/database';

function createWorkshopScriptReviewReportCleanup(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ScriptReviewReportCleanupService {
  // The ledger keeps no environment, so its database and bucket must belong to one deployment.
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopR2RuntimeConfig(environment);
  if (database.environment !== blob.environment) {
    throw new Error('Workshop Script Review report cleanup environment isolation is invalid');
  }
  return createScriptReviewReportCleanup<WorkshopDatabaseTransaction>({
    persistence: createDrizzleScriptReviewReportCleanupPersistence(),
    store: createWorkshopBlobPlatform(blob).privateStore,
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    onBlocked: (error, item) => reportWorkshopFailure(error, {
      boundary: 'maintenance',
      subsystem: 'script_review',
      operation: 'cleanup_script_review_report',
      actionId: item.attemptId,
      workItemId: item.packageRecordId,
      retryable: false,
      errorProjection: { kind: 'ScriptReviewReportCleanupFailure', code: 'REPORT_IDENTITY_CONFLICT' },
    }),
  });
}

let reportCleanup: ScriptReviewReportCleanupService | undefined;

/** Report cleanup stays lazy behind its Queue consumer. */
export function getWorkshopScriptReviewReportCleanup(): ScriptReviewReportCleanupService {
  reportCleanup ??= createWorkshopScriptReviewReportCleanup();
  return reportCleanup;
}
