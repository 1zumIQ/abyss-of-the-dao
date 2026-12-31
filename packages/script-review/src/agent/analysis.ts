import 'server-only';

import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import type { AgentWorkflowStep } from '@daoyuan/agent-runtime/conversation';
import type { AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import { promptWithDeadline, type AgentPromptSubmissions } from '@daoyuan/agent-runtime/prompt-deadline';
import type { ScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/persistence';
import type { ScriptReviewReportStore } from '@daoyuan/script-review/server/report-storage';
import { createScriptReviewAgentStage, type ScriptReviewAgentRuntime } from '@daoyuan/script-review/workflow/agent-stage';
import {
  createScriptReviewAnalysis,
  type ScriptReviewAnalysisOutcome,
} from '@daoyuan/script-review/workflow/analysis';
import { createScriptReviewClassificationStage } from '@daoyuan/script-review/workflow/classification-stage';
import { SCRIPT_REVIEW_MODELS, type ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';
import {
  SCRIPT_REVIEW_TOOLS,
  type ScriptReviewDerivedViewStore,
  type ScriptReviewSandbox,
} from '@daoyuan/script-review/workflow/sandbox';
import type { ScriptReviewStageInput } from '@daoyuan/script-review/workflow/stages';
import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import { createScriptReviewToolStages } from '@daoyuan/script-review/workflow/tool-stages';

import type { ScriptReviewAgent } from './agent';

/** The attempt's Agent as its Workflow reaches it, through the Agent's stub. */
export type ScriptReviewAgentStub = Pick<
  ScriptReviewAgent<Cloudflare.Env & AgentModelEnv>,
  | 'clearDerivedViews' | 'writeDerivedView' | 'readDerivedView' | 'prepareReview' | 'clearMessages' | 'readModelUsage'
  | 'readConversationBudget' | 'releaseReview' | 'cancelSubmission'
>;

/** What the App binds for one analysis run. */
export type ScriptReviewAgentAnalysisRuntime<Transaction> = Readonly<{
  persistence: ScriptReviewAttemptPersistence<Transaction>;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
  reportStore: ScriptReviewReportStore;
  openSandbox: (input: ScriptReviewStageInput, stage: ScriptReviewToolStage) => ScriptReviewSandbox;
  classifier: ScriptReviewClassifier;
  /** The operator-edited settings, this Worker's credentials and the published review SDK. */
  settings: Omit<ScriptReviewAgentRuntime, 'prepare' | 'clearTurn' | 'readModelUsage' | 'readConversationBudget'>;
  agent: ScriptReviewAgentStub;
}>;

/**
 * Analysis step results are plain data, so the core's step drops only the
 * SDK's compile-time serializability constraint. The runtime's step is an RPC
 * stub, whose methods can only be called, never bound. The Agent's submission
 * is cancelled only once the review's deadline has passed.
 */
function analysisStep(
  step: ThinkWorkflowStep,
  agent: AgentPromptSubmissions,
  workflowRunId: string,
): AgentWorkflowStep {
  // Each step callback is an invocation of its own, whose start record names the step and run.
  const stepDo = (name: string, policy: Parameters<AgentWorkflowStep['do']>[1], callback: (...context: unknown[]) => Promise<never>) => (
    step.do(name, policy, markWorkflowStep({ operation: name, executionId: workflowRunId }, callback))
  );
  return Object.freeze({
    do: stepDo as AgentWorkflowStep['do'],
    prompt: (name, options) => promptWithDeadline(step, agent, name, options),
  });
}

/**
 * The analysis of one Workflow run through the attempt's Agent: the Sandbox
 * tool stages, classification and the Agent review, whose provider and model
 * come from the operator-edited settings each attempt snapshots. Derived views
 * live in the Agent's review workspace, the Agent prepares and clears the
 * review turn, and the core releases it once the attempt is settled.
 */
export function createScriptReviewAgentAnalysis<Transaction>(runtime: ScriptReviewAgentAnalysisRuntime<Transaction>): (
  run: Readonly<{ payload: unknown; workflowRunId: string }>,
  step: ThinkWorkflowStep,
) => Promise<ScriptReviewAnalysisOutcome> {
  const { persistence, runTransaction, agent } = runtime;
  const derivedViews: ScriptReviewDerivedViewStore = Object.freeze({
    clear: () => agent.clearDerivedViews(),
    write: (view, code) => agent.writeDerivedView(view, code),
    read: (view) => agent.readDerivedView(view),
  });
  const analyse = createScriptReviewAnalysis<Transaction>({
    configuration: { tools: [...SCRIPT_REVIEW_TOOLS], models: [...SCRIPT_REVIEW_MODELS], references: [] },
    persistence,
    runTransaction,
    reportStore: runtime.reportStore,
    stages: {
      ...createScriptReviewToolStages({ persistence, runTransaction, openSandbox: runtime.openSandbox, derivedViews }),
      ...createScriptReviewClassificationStage({ persistence, runTransaction, classifier: runtime.classifier }),
      ...createScriptReviewAgentStage({
        persistence,
        runTransaction,
        derivedViews,
        runtime: {
          ...runtime.settings,
          prepare: (input) => agent.prepareReview(input),
          clearTurn: () => agent.clearMessages(),
          readModelUsage: () => agent.readModelUsage(),
          readConversationBudget: () => agent.readConversationBudget(),
        },
      }),
    },
    releaseAgent: () => agent.releaseReview(),
  });
  return (run, step) => analyse(run, analysisStep(step, agent, run.workflowRunId));
}
