import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createScriptReviewAgentAnalysis,
  type ScriptReviewAgentAnalysisRuntime,
} from '@daoyuan/script-review/agent/analysis';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopTransactionRunner } from '@/platform/database';
import { workshopScriptReviewOriginals } from '@/platform/replacements/runtime';

/**
 * Configured Script Review analysis for one Workflow run: Script Review's
 * analysis over Workshop's database and private bucket, with the Sandbox,
 * classifier, settings and Agent the Workflow binds.
 */
export function createWorkshopScriptReviewAnalysis(runtime: Omit<
  ScriptReviewAgentAnalysisRuntime<WorkshopDatabaseTransaction>,
  'persistence' | 'runTransaction' | 'reportStore'
>) {
  const persistence = createDrizzleScriptReviewAttemptPersistence({
    entryContent: (packageRecordId) => createEntryContentResolver({
      privateStore: createWorkshopBlobPlatform().privateStore,
      packageRecordId,
    }),
    replacementOriginals: workshopScriptReviewOriginals,
  });
  return createScriptReviewAgentAnalysis<WorkshopDatabaseTransaction>({
    ...runtime,
    persistence,
    // A Workflow step must release its database session before its callback settles.
    runTransaction: createWorkshopTransactionRunner(),
    reportStore: createWorkshopBlobPlatform().privateStore,
  });
}
