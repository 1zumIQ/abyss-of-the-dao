import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createScriptReviewAgentAnalysis,
  type ScriptReviewAgentAnalysisRuntime,
} from '@daoyuan/script-review/agent/analysis';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopRuntimeDatabaseExecutor } from '@/platform/database';
import { workshopSubmissionReplacementOriginals } from '@/platform/replacements/runtime';

/**
 * Configured Script Review analysis for one Workflow run: Script Review's
 * analysis over Workshop's database and private bucket, with the Sandbox,
 * classifier, settings and Agent the Workflow binds.
 */
export function createWorkshopScriptReviewAnalysis(runtime: Omit<
  ScriptReviewAgentAnalysisRuntime<WorkshopDatabaseTransaction>,
  'persistence' | 'runTransaction' | 'reportStore'
>) {
  // A Workflow step must release its Neon WebSocket before its callback
  // settles, so each transaction opens its own operation-scoped session.
  const runDatabaseOperation = createWorkshopRuntimeDatabaseExecutor();
  const persistence = createDrizzleScriptReviewAttemptPersistence({
    entryContent: (packageRecordId) => createEntryContentResolver({
      privateStore: createWorkshopBlobPlatform().privateStore,
      packageRecordId,
    }),
    replacementOriginals: workshopSubmissionReplacementOriginals,
  });
  const runTransaction = <Result>(operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>) => (
    runDatabaseOperation((workshopDatabase) => workshopDatabase.transaction(operation))
  );
  return createScriptReviewAgentAnalysis<WorkshopDatabaseTransaction>({
    ...runtime,
    persistence,
    runTransaction,
    reportStore: createWorkshopBlobPlatform().privateStore,
  });
}
