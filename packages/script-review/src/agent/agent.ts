import 'server-only';

import { tool } from 'ai';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { AttemptAgent, type AttemptAgentDelivery } from '@daoyuan/agent-runtime/attempt-agent';
import type { AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import {
  AGENT_ANALYSIS_ROOTS,
  AGENT_COMMAND_OUTPUT_MAX_BYTES,
  AGENT_COMMAND_TOOL,
  AGENT_SDK_SEARCH_TOOL,
} from '@daoyuan/agent-runtime/sandbox';
import { agentWorkspaceRelativePath } from '@daoyuan/agent-runtime/workspace';
import { portStep } from '@daoyuan/effect-kit/ports';
import { SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewWorkflowInputCodec, scriptReviewWorkflowRunId } from '@daoyuan/script-review/domain/attempt';
import {
  SCRIPT_REVIEW_CLASSIFIER_TOOL,
  classifyScriptReviewAgentExcerpt,
  scriptReviewClassifierInputPath,
  scriptReviewClassifierToolInputSchema,
} from '@daoyuan/script-review/workflow/agent-classifier';
import {
  SCRIPT_REVIEW_MATERIAL_ROOTS,
  checkScriptReviewAgentAnswer,
  findScriptReviewDerivedView,
  SCRIPT_REVIEW_ANSWER_CHECK_TOOL,
  scriptReviewAgentSystemPrompt,
  scriptReviewAgentToolOffered,
  scriptReviewSourcePath,
  type ScriptReviewAgentAnswerContext,
  type ScriptReviewAgentPreparation,
  type ScriptReviewAgentViewReader,
} from '@daoyuan/script-review/workflow/agent-review';
import { SCRIPT_REVIEW_RISK_QUESTIONS, type ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';
import {
  SCRIPT_REVIEW_DERIVED_VIEW_ROOT,
  SCRIPT_REVIEW_MATERIALS_ROOT,
  scriptReviewDerivedViewPath,
} from '@daoyuan/script-review/workflow/sandbox';
import type { ScriptReviewDerivedView } from '@daoyuan/script-review/workflow/stages';

/** Where the Agent keeps what its answer is checked against, fixed with the settings. */
const ANSWER_CONTEXT_KEY = 'answer-context';
/** Whether the review turn offers the classifier, fixed with the settings. */
const CLASSIFIES_KEY = 'classifies';
/** The classifier calls the attempt has made, counted through the synchronous API so concurrent calls cannot both take the last one. */
const CLASSIFIER_CALLS_KEY = 'classifier-calls';

const SCRIPT_REVIEW_AGENT_TASK = Object.freeze({
  storagePrefix: 'script-review',
  work: 'review',
  answerNow: 'The review\'s step, token or time budget is spent, so no other tool can run. Give your final answer now from '
    + 'the evidence you gathered. In each script\'s summary, say what you could not inspect: unchecked code never '
    + 'establishes a clean review.',
  /**
   * The input and output tokens the review conversation may spend, its
   * corrections and restart included. No Production telemetry records a
   * review's tokens, so this is set from the turn's shape: a full 80-step turn
   * whose requests average 100,000 input tokens, cache reads included, comes
   * to 8 million, and the conversation's 160 steps to 16 million; twice that
   * leaves room for larger material while bounding a model with a far larger
   * context window, which the step budget alone would not.
   */
  conversationTokens: 32_000_000,
});

/** What the App configures for the Script Review Agent, beyond what every attempt Agent needs. */
export type ScriptReviewAgentDelivery<Env> = AttemptAgentDelivery<Env> & Readonly<{
  // Named explicitly: the SDK otherwise derives the Agent binding from the
  // class name, which bundling need not preserve.
  agentBinding: string;
  workflowBinding: string;
  /** The risk classifier the Agent's classify tool calls. */
  classifier(env: Env): ScriptReviewClassifier;
}>;

/**
 * One Agent per analysis attempt, addressed by the attempt ID. It starts the
 * attempt's analysis Workflow with the Agent context `ThinkWorkflow` needs;
 * the Workflow, not the Agent, runs the stages and settles the attempt. Its
 * workspace holds the attempt's review material: derived views, the verified
 * submission and evidence, and the published SDK's project documents. A review
 * turn may only read and search them, run commands in the attempt's own
 * sandbox and, when classification was left to it, classify chosen lines,
 * with the model, budget and SDK commit the attempt snapshotted when its
 * analysis started. The App's class supplies its bindings and model access.
 */
export abstract class ScriptReviewAgent<Env extends Cloudflare.Env & AgentModelEnv> extends AttemptAgent<Env> {
  /** A review turn waits at most this long, so a turn the object lost within it is recovered, not ended. */
  protected static override submissionRecoveryStaleMs = SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES * 60_000;

  protected override readonly task = SCRIPT_REVIEW_AGENT_TASK;

  protected abstract override readonly delivery: ScriptReviewAgentDelivery<Env>;

  /** Starts the attempt's analysis Workflow under the run ID its attempt ID fixes. */
  startAnalysis(): Promise<void> {
    const attemptId = this.name;
    return this.runAgentEffect(Effect.asVoid(portStep(() => this.startAttemptWorkflow({
      workflowBinding: this.delivery.workflowBinding,
      agentBinding: this.delivery.agentBinding,
      workflowRunId: scriptReviewWorkflowRunId(attemptId),
      params: scriptReviewWorkflowInputCodec.encode({ attemptId }),
      metadata: { attemptId },
    }))));
  }

  clearDerivedViews(): Promise<void> {
    return this.runAgentEffect(portStep(() => this.workspace.fs.rm(SCRIPT_REVIEW_DERIVED_VIEW_ROOT, { recursive: true, force: true })));
  }

  writeDerivedView(view: ScriptReviewDerivedView, code: string): Promise<void> {
    return this.runAgentEffect(portStep(() => this.writeWorkspaceFile(scriptReviewDerivedViewPath(view), code)));
  }

  readDerivedView(view: ScriptReviewDerivedView): Promise<string | null> {
    return this.runAgentEffect(portStep(() => this.readWorkspaceFile(scriptReviewDerivedViewPath(view))));
  }

  /**
   * Replaces the attempt's review materials, copies the published SDK's trusted
   * files into the workspace, fixes the settings and instructions the review
   * turn uses, opens the review conversation's budget and prepares its
   * sandbox. Replays write the same files again and start a new sandbox, and
   * no turn has run before a replay. `false` when this environment runs no
   * containers.
   */
  prepareReview(input: ScriptReviewAgentPreparation): Promise<boolean> {
    return this.runAgentEffect(this.prepareReviewWorkspace(input));
  }

  private readonly prepareReviewWorkspace = Effect.fn('script-review.prepare-workspace')({ self: this }, function* (
    input: ScriptReviewAgentPreparation,
  ) {
    yield* portStep(() => this.replaceMaterials(
      SCRIPT_REVIEW_MATERIALS_ROOT,
      SCRIPT_REVIEW_MATERIAL_ROOTS,
      input.files,
      (path) => `Refusing the Script Review material path ${JSON.stringify(path)}`,
    ));
    const manifest = yield* portStep(() => this.seedTrustedFiles(input.settings.sdkRevision));
    yield* this.storeTurnSettings(input.settings);
    // The attempt's one conversation, corrections and restart included, draws on this budget.
    this.openConversationBudget(input.settings);
    yield* portStep(() => this.ctx.storage.put(this.storageKey(ANSWER_CONTEXT_KEY), input.answerContext));
    this.ctx.storage.kv.put(this.storageKey(CLASSIFIES_KEY), input.classifies);
    // The sandbox holds a copy of the materials and of every listed derived view.
    return yield* this.prepareSandbox(manifest, (write) => Effect.gen({ self: this }, function* () {
      for (const { path, content } of input.files) {
        yield* write(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${path}`, content);
      }
      for (const view of input.answerContext.derivedViews) {
        const code = yield* portStep(() => this.readDerivedView(view));
        if (code === null) return yield* Effect.fail(new Error(`The review workspace is missing ${scriptReviewDerivedViewPath(view)}`));
        yield* write(scriptReviewDerivedViewPath(view), code);
      }
    }));
  });

  /** Releases the attempt's Agent, its workspace and its sandbox once its analysis is settled. */
  releaseReview(): Promise<void> {
    return this.runAgentEffect(this.releaseAttempt());
  }

  /** The tools a review turn adds to the SDK's file tools. */
  override getTools() {
    return {
      ...(this.usesDocumentReader ? this.documentTools(SCRIPT_REVIEW_MATERIALS_ROOT, AGENT_ANALYSIS_ROOTS) : {}),
      [AGENT_COMMAND_TOOL]: this.commandTool(
        'Executes analysis in the sandbox (default /workspace/sdk) on mutable copies. '
          + (this.usesDocumentReader ? 'Use read(path) for documents, references and analysis output. Save scratch files under /workspace/scratch. ' : '')
          + `Returns combined output up to ${AGENT_COMMAND_OUTPUT_MAX_BYTES / 1024} KiB; truncated output is incomplete. Sandbox changes cannot alter cited originals.`,
      ),
      // The Workflow's answer checks, offered so a draft can pass them before it is given.
      [SCRIPT_REVIEW_ANSWER_CHECK_TOOL]: tool({
        description: 'Checks a complete draft against the answer schema and immutable citation text, returning problems or cited code. '
          + 'Does not validate security conclusions.',
        inputSchema: z.object({ answer: z.record(z.string(), z.unknown()).describe('The complete draft answer') }),
        execute: ({ answer }) => this.checkAnswer(answer),
      }),
      // Offered only when classification was left to the Agent; see INDEX.md.
      [SCRIPT_REVIEW_CLASSIFIER_TOOL]: tool({
        description: 'Runs the risk classifier on lines you choose from one view of a script, with that script\'s other evidence, '
          + `returning triage probabilities for the ${SCRIPT_REVIEW_RISK_QUESTIONS.length} risk questions. Calls are limited per attempt; a range over the request `
          + 'budget is refused without using one.',
        inputSchema: scriptReviewClassifierToolInputSchema,
        execute: (input, { abortSignal }) => this.runAgentEffect(classifyScriptReviewAgentExcerpt(input, {
          attemptId: this.name,
          signal: abortSignal,
          classifier: this.delivery.classifier(this.env),
          readView: (entryId, view) => this.runAgentEffect(Effect.gen({ self: this }, function* () {
            const context = yield* portStep(() => this.answerContext());
            return yield* portStep(() => this.readView(context, entryId, view));
          })),
          readInput: (entryId) => this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${scriptReviewClassifierInputPath(agentWorkspaceRelativePath(entryId))}`),
          takeCall: (limit) => this.takeClassifierCall(limit),
        })),
      }),
    };
  }

  private answerContext(): Promise<ScriptReviewAgentAnswerContext> {
    return this.runAgentEffect(Effect.gen({ self: this }, function* () {
      const context = yield* portStep(() => this.ctx.storage.get<ScriptReviewAgentAnswerContext>(this.storageKey(ANSWER_CONTEXT_KEY)));
      if (context === undefined) return yield* Effect.fail(new Error('The Script Review Agent has no prepared review'));
      return context;
    }));
  }

  private checkAnswer(answer: unknown) {
    return this.runAgentEffect(Effect.gen({ self: this }, function* () {
      const context = yield* portStep(() => this.answerContext());
      return yield* checkScriptReviewAgentAnswer(answer, context, (entryId, view) => this.readView(context, entryId, view));
    }));
  }

  /** The immutable text of a listed view of a script, or `null` when it has none. */
  private readView(
    context: ScriptReviewAgentAnswerContext,
    entryId: string,
    view: Parameters<ScriptReviewAgentViewReader>[1],
  ): Promise<string | null> {
    if (view.kind === 'derived') {
      const known = findScriptReviewDerivedView(context.derivedViews, entryId, view.derivedViewId);
      return known === undefined ? Promise.resolve(null) : this.readDerivedView(known);
    }
    return this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${scriptReviewSourcePath(agentWorkspaceRelativePath(entryId))}`);
  }

  /** Counts one classifier call unless `limit` are counted; synchronous, so no other call interleaves. */
  private takeClassifierCall(limit: number): boolean {
    const { kv } = this.ctx.storage;
    const used = kv.get<number>(this.storageKey(CLASSIFIER_CALLS_KEY)) ?? 0;
    if (used >= limit) return false;
    kv.put(this.storageKey(CLASSIFIER_CALLS_KEY), used + 1);
    return true;
  }

  private classifies(): boolean {
    return this.ctx.storage.kv.get<boolean>(this.storageKey(CLASSIFIES_KEY)) === true;
  }

  protected override toolOffered(name: string): boolean {
    if (name === AGENT_SDK_SEARCH_TOOL) return this.usesDocumentReader;
    return scriptReviewAgentToolOffered(name, this.classifies());
  }

  /** The published instructions follow Script Review's own safety frame, which no SDK commit can change. */
  protected override systemPrompt(instructions: string): string {
    return scriptReviewAgentSystemPrompt(instructions);
  }

  protected override toolRefusal(toolName: string): string {
    return `The review Agent cannot use ${toolName}`;
  }
}
