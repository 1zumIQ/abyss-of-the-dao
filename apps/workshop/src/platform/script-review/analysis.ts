import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createScriptReviewAnalysis } from '@daoyuan/script-review/workflow/analysis';
import { createScriptReviewClassificationStage } from '@daoyuan/script-review/workflow/classification-stage';
import { SCRIPT_REVIEW_MODELS, type ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';
import {
  SCRIPT_REVIEW_TOOLS,
  type ScriptReviewDerivedViewStore,
  type ScriptReviewSandbox,
} from '@daoyuan/script-review/workflow/sandbox';
import {
  createUnconfiguredScriptReviewStages,
  type ScriptReviewStageInput,
  type ScriptReviewToolStage,
} from '@daoyuan/script-review/workflow/stages';
import { createScriptReviewToolStages } from '@daoyuan/script-review/workflow/tool-stages';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { createWorkshopRuntimeDatabaseExecutor } from '@/platform/database';

/**
 * Configured Script Review analysis for one Workflow run. The Sandbox tool
 * stages and classification run; the Agent review has no runtime yet, so
 * every attempt still settles failed with its incomplete checks.
 */
export function createWorkshopScriptReviewAnalysis(runtime: Readonly<{
  openSandbox: (input: ScriptReviewStageInput, stage: ScriptReviewToolStage) => ScriptReviewSandbox;
  derivedViews: ScriptReviewDerivedViewStore;
  classifier: ScriptReviewClassifier;
}>) {
  const { classifier, ...toolRuntime } = runtime;
  // A Workflow step must release its Neon WebSocket before its callback
  // settles, so each transaction opens its own operation-scoped session.
  const runDatabaseOperation = createWorkshopRuntimeDatabaseExecutor();
  const persistence = createDrizzleScriptReviewAttemptPersistence();
  const runTransaction = <Result>(operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>) => (
    runDatabaseOperation((workshopDatabase) => workshopDatabase.transaction(operation))
  );
  return createScriptReviewAnalysis<WorkshopDatabaseTransaction>({
    configuration: { tools: [...SCRIPT_REVIEW_TOOLS], models: [...SCRIPT_REVIEW_MODELS], references: [] },
    persistence,
    runTransaction,
    reportStore: createWorkshopBlobPlatform().privateStore,
    stages: {
      ...createUnconfiguredScriptReviewStages(),
      ...createScriptReviewToolStages({ persistence, runTransaction, ...toolRuntime }),
      ...createScriptReviewClassificationStage({ persistence, runTransaction, classifier }),
    },
  });
}
