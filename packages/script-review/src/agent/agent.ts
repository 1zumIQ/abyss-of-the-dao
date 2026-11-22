import 'server-only';

import type { TurnContext } from '@cloudflare/think';
import { tool } from 'ai';
import { z } from 'zod';

import { AttemptAgent, type AttemptAgentDelivery } from '@daoyuan/agent-runtime/attempt-agent';
import type { AgentModelEnv } from '@daoyuan/agent-runtime/model';
import { AGENT_COMMAND_TOOL } from '@daoyuan/agent-runtime/sandbox';
import { agentWorkspaceRelativePath } from '@daoyuan/agent-runtime/workspace';
import { scriptReviewWorkflowInputCodec, scriptReviewWorkflowRunId } from '@daoyuan/script-review/domain/attempt';
import {
  SCRIPT_REVIEW_CLASSIFIER_TOOL,
  classifyScriptReviewAgentExcerpt,
  scriptReviewClassifierInputPath,
  scriptReviewClassifierToolInputSchema,
} from '@daoyuan/script-review/workflow/agent-classifier';
import {
  SCRIPT_REVIEW_CONTINUATION_STEPS,
  SCRIPT_REVIEW_MATERIAL_ROOTS,
  checkScriptReviewAgentAnswer,
  SCRIPT_REVIEW_ANSWER_CHECK_TOOL,
  scriptReviewAgentSystemPrompt,
  scriptReviewAgentToolOffered,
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

const SCRIPT_REVIEW_AGENT_TASK = Object.freeze({ storagePrefix: 'script-review', work: 'review' });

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
  protected override readonly task = SCRIPT_REVIEW_AGENT_TASK;

  protected abstract override readonly delivery: ScriptReviewAgentDelivery<Env>;

  /** Starts the attempt's analysis Workflow under the run ID its attempt ID fixes. */
  async startAnalysis(): Promise<void> {
    const attemptId = this.name;
    await this.startAttemptWorkflow({
      workflowBinding: this.delivery.workflowBinding,
      agentBinding: this.delivery.agentBinding,
      workflowRunId: scriptReviewWorkflowRunId(attemptId),
      params: scriptReviewWorkflowInputCodec.encode({ attemptId }),
      metadata: { attemptId },
    });
  }

  async clearDerivedViews(): Promise<void> {
    await this.workspace.fs.rm(SCRIPT_REVIEW_DERIVED_VIEW_ROOT, { recursive: true, force: true });
  }

  async writeDerivedView(view: ScriptReviewDerivedView, code: string): Promise<void> {
    await this.writeWorkspaceFile(scriptReviewDerivedViewPath(view), code);
  }

  async readDerivedView(view: ScriptReviewDerivedView): Promise<string | null> {
    return this.readWorkspaceFile(scriptReviewDerivedViewPath(view));
  }

  /**
   * Replaces the attempt's review materials, copies the published SDK's trusted
   * files into the workspace, fixes the settings and instructions the review
   * turn uses and prepares its sandbox. Replays write the same files again and
   * start a new sandbox. `false` when this environment runs no containers.
   */
  async prepareReview(input: ScriptReviewAgentPreparation): Promise<boolean> {
    await this.replaceMaterials(
      SCRIPT_REVIEW_MATERIALS_ROOT,
      SCRIPT_REVIEW_MATERIAL_ROOTS,
      input.files,
      (path) => `Refusing the Script Review material path ${JSON.stringify(path)}`,
    );
    const manifest = await this.seedTrustedFiles(input.settings.sdkRevision);
    await this.storeTurnSettings(input.settings);
    await this.ctx.storage.put(this.storageKey(ANSWER_CONTEXT_KEY), input.answerContext);
    this.ctx.storage.kv.put(this.storageKey(CLASSIFIES_KEY), input.classifies);
    // The sandbox holds a copy of the materials and of every listed derived view.
    return this.prepareSandbox(manifest, async (write) => {
      for (const { path, content } of input.files) {
        await write(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${path}`, content);
      }
      for (const view of input.answerContext.derivedViews) {
        const code = await this.readDerivedView(view);
        if (code === null) throw new Error(`The review workspace is missing ${scriptReviewDerivedViewPath(view)}`);
        await write(scriptReviewDerivedViewPath(view), code);
      }
    });
  }

  /** A continuation keeps the workspace but never repeats a sandbox command with an unknown outcome. */
  async beginReviewRecovery(submissionId: string): Promise<void> {
    // The SDK's timeout cancellation is best-effort. Fence even a late or still-running predecessor.
    await this.cancelSubmission(submissionId, 'Continuing the interrupted script review');
    this.ctx.storage.kv.put(this.storageKey('continuing'), true);
  }

  private continuing(): boolean {
    return this.ctx.storage.kv.get(this.storageKey('continuing')) === true;
  }

  override async beforeTurn(turn: TurnContext) {
    const config = await super.beforeTurn(turn);
    if (!this.continuing()) return config;
    return { ...config, maxSteps: Math.min(config.maxSteps ?? SCRIPT_REVIEW_CONTINUATION_STEPS, SCRIPT_REVIEW_CONTINUATION_STEPS) };
  }

  /** Releases the attempt's Agent, its workspace and its sandbox once its analysis is settled. */
  async releaseReview(): Promise<void> {
    await this.releaseAttempt();
  }

  /** The tools a review turn adds to the SDK's file tools. */
  override getTools() {
    return {
      [AGENT_COMMAND_TOOL]: this.commandTool(
        'Runs bash in the attempt sandbox (default /workspace/sdk), separate from the read-only review workspace. '
          + 'Returns combined output up to 32 KiB; truncated output is incomplete. Sandbox changes cannot alter cited originals.',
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
        execute: async (input) => classifyScriptReviewAgentExcerpt(input, {
          attemptId: this.name,
          classifier: this.delivery.classifier(this.env),
          readView: async (entryId, view) => this.readView(await this.answerContext(), entryId, view),
          readInput: (entryId) => this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${scriptReviewClassifierInputPath(agentWorkspaceRelativePath(entryId))}`),
          takeCall: (limit) => this.takeClassifierCall(limit),
        }),
      }),
    };
  }

  private async answerContext(): Promise<ScriptReviewAgentAnswerContext> {
    const context = await this.ctx.storage.get<ScriptReviewAgentAnswerContext>(this.storageKey(ANSWER_CONTEXT_KEY));
    if (context === undefined) throw new Error('The Script Review Agent has no prepared review');
    return context;
  }

  private async checkAnswer(answer: unknown) {
    const context = await this.answerContext();
    return checkScriptReviewAgentAnswer(answer, context, (entryId, view) => this.readView(context, entryId, view));
  }

  /** The immutable text of a listed view of a script, or `null` when it has none. */
  private async readView(
    context: ScriptReviewAgentAnswerContext,
    entryId: string,
    view: Parameters<ScriptReviewAgentViewReader>[1],
  ): Promise<string | null> {
    if (view.kind === 'derived') {
      const known = context.derivedViews.find((candidate) => (
        candidate.entryId === entryId && candidate.derivedViewId === view.derivedViewId
      ));
      return known === undefined ? null : this.readDerivedView(known);
    }
    return this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/scripts/${agentWorkspaceRelativePath(entryId)}/source.txt`);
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
    if (this.continuing() && (name === AGENT_COMMAND_TOOL || name === SCRIPT_REVIEW_CLASSIFIER_TOOL)) return false;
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
