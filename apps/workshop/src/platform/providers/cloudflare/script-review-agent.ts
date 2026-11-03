import 'server-only';

import { tool } from 'ai';
import { z } from 'zod';

import {
  Think,
  type ChatErrorClassification,
  type ToolCallContext,
  type ToolCallDecision,
  type TurnConfig,
  type TurnContext,
} from '@cloudflare/think';

import type { ScriptReviewAgentSettings } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import {
  SCRIPT_REVIEW_SDK_INSTRUCTIONS,
  scriptReviewSdkInstructionsTooLarge,
  type ScriptReviewSdkManifestV1,
} from '@daoyuan/script-review/domain/references';
import {
  SCRIPT_REVIEW_CLASSIFIER_TOOL,
  classifyScriptReviewAgentExcerpt,
  scriptReviewClassifierInputPath,
  scriptReviewClassifierToolInputSchema,
} from '@daoyuan/script-review/workflow/agent-classifier';
import {
  SCRIPT_REVIEW_COMMAND_TOOL,
  SCRIPT_REVIEW_MATERIAL_ROOTS,
  SCRIPT_REVIEW_TRUSTED_ROOT,
  checkScriptReviewAgentAnswer,
  SCRIPT_REVIEW_ANSWER_CHECK_TOOL,
  scriptReviewAgentSystemPrompt,
  scriptReviewAgentToolOffered,
  type ScriptReviewAgentAnswerContext,
  type ScriptReviewAgentPreparation,
  type ScriptReviewAgentViewReader,
} from '@daoyuan/script-review/workflow/agent-review';
import { SCRIPT_REVIEW_RISK_QUESTIONS } from '@daoyuan/script-review/workflow/classifier';
import {
  SCRIPT_REVIEW_DERIVED_VIEW_ROOT,
  SCRIPT_REVIEW_MATERIALS_ROOT,
  scriptReviewDerivedViewPath,
  scriptReviewSandboxCommandSchema,
  type ScriptReviewSandboxCommandResult,
} from '@daoyuan/script-review/workflow/sandbox';
import {
  SCRIPT_REVIEW_AGENT_TURN_CONTINUATIONS,
  SCRIPT_REVIEW_MODEL_REQUEST_RETRY,
  scriptReviewAgentReplyLost,
  type ScriptReviewDerivedView,
} from '@daoyuan/script-review/workflow/stages';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import { createScriptReviewAgentModel } from './script-review-agent-model';
import { createWorkshopScriptReviewClassifier } from './script-review-classifier';
import { readScriptReviewSdkManifest, scriptReviewSdkObjectKey } from './script-review-references';

// Named explicitly: the SDK otherwise derives the Agent binding from the
// class name, which bundling need not preserve.
const SCRIPT_REVIEW_AGENT_BINDING = 'WORKSHOP_SCRIPT_REVIEW_AGENT';
const SCRIPT_REVIEW_WORKFLOW_BINDING = 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW';
/** Where the Agent keeps the settings its review turn uses, fixed when the materials are prepared. */
/** Long enough for the release call to return to the Workflow before the Agent aborts. */
const RELEASE_DESTROY_DELAY_SECONDS = 5;
const SETTINGS_KEY = 'script-review:settings';
/** Where the Agent keeps what its answer is checked against, fixed with the settings. */
const ANSWER_CONTEXT_KEY = 'script-review:answer-context';
/** Whether the review turn offers the classifier, fixed with the settings. */
const CLASSIFIES_KEY = 'script-review:classifies';
/** The classifier calls the attempt has made, counted through the synchronous API so concurrent calls cannot both take the last one. */
const CLASSIFIER_CALLS_KEY = 'script-review:classifier-calls';
/** The published instructions in the review workspace, which no tool of the Agent can change. */
const INSTRUCTIONS_PATH = `${SCRIPT_REVIEW_TRUSTED_ROOT}/${SCRIPT_REVIEW_SDK_INSTRUCTIONS}`;

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'ENOENT';
}

/** A normalized relative path, which cannot leave the directory it is joined to. */
function relativePath(path: string): string {
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.includes('\0'))) {
    throw new Error(`Refusing the Script Review workspace path ${JSON.stringify(path)}`);
  }
  return path;
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

/**
 * One Agent per analysis attempt, addressed by the attempt ID. It starts the
 * attempt's analysis Workflow with the Agent context `ThinkWorkflow` needs;
 * the Workflow, not the Agent, runs the stages and settles the attempt. Its
 * workspace holds the attempt's review material: derived views, the verified
 * submission and evidence, and the published SDK's project documents. A review
 * turn may only read and search them, run commands in the attempt's own
 * sandbox and, when classification was left to it, classify chosen lines,
 * with the model, budget and SDK commit the attempt snapshotted when its
 * analysis started.
 */
export class WorkshopScriptReviewAgent extends Think<CloudflareEnv> {
  // Session replay in the Agents dashboard. Traces then hold submitted source, as the spec's retention table records.
  override storeMessages = true;
  override storeTools = true;
  // Every continuation may be billed, and an exhausted turn still gets the Workflow's restarts.
  override chatRecovery = { maxAttempts: SCRIPT_REVIEW_AGENT_TURN_CONTINUATIONS };

  /** A reply lost mid-stream continues the turn here, since the AI SDK retries only a request with no reply yet. */
  override classifyChatError(error: unknown): ChatErrorClassification | void {
    if (scriptReviewAgentReplyLost(error)) return 'transient';
  }

  async startAnalysis(attemptId: string, workflowRunId: string): Promise<string> {
    try {
      return await this.runWorkflow(
        SCRIPT_REVIEW_WORKFLOW_BINDING,
        scriptReviewWorkflowInputCodec.encode({ attemptId }),
        { id: workflowRunId, agentBinding: SCRIPT_REVIEW_AGENT_BINDING, metadata: { attemptId } },
      );
    } catch (error) {
      // A redelivered dispatch finds the run that an earlier start created.
      if (this.getWorkflow(workflowRunId) !== undefined) return workflowRunId;
      throw error;
    }
  }

  async clearDerivedViews(): Promise<void> {
    await this.workspace.fs.rm(SCRIPT_REVIEW_DERIVED_VIEW_ROOT, { recursive: true, force: true });
  }

  async writeDerivedView(view: ScriptReviewDerivedView, code: string): Promise<void> {
    const path = scriptReviewDerivedViewPath(view);
    await this.workspace.fs.mkdir(parentOf(path), { recursive: true });
    await this.workspace.fs.writeFile(path, code);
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
    const { fs } = this.workspace;
    for (const { path } of input.files) {
      if (!SCRIPT_REVIEW_MATERIAL_ROOTS.has(relativePath(path).split('/')[0]!)) {
        throw new Error(`Refusing the Script Review material path ${JSON.stringify(path)}`);
      }
    }
    for (const root of SCRIPT_REVIEW_MATERIAL_ROOTS) {
      await fs.rm(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${root}`, { recursive: true, force: true });
    }
    for (const { path, content } of input.files) {
      const target = `${SCRIPT_REVIEW_MATERIALS_ROOT}/${path}`;
      await fs.mkdir(parentOf(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    const manifest = await this.seedTrustedFiles(input.settings.sdkRevision);
    await this.ctx.storage.put(SETTINGS_KEY, input.settings);
    await this.ctx.storage.put(ANSWER_CONTEXT_KEY, input.answerContext);
    this.ctx.storage.kv.put(CLASSIFIES_KEY, input.classifies);
    return this.prepareSandbox(manifest, input);
  }

  /**
   * Releases the attempt's Agent once its analysis is settled: the review
   * materials, conversation and settings all go with its storage, and the
   * sandbox with its container. Destroying aborts the object and fails any call
   * still in flight, for good on the Workflow's stub, so it runs on the Agent's
   * own alarm once this call has returned; a repeated release schedules it once.
   * A failed sandbox release is reported, and its inactivity timeout still stops
   * the container.
   */
  async releaseReview(): Promise<void> {
    try {
      await this.sandbox().release();
    } catch (error) {
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'workflow',
        subsystem: 'script_review',
        operation: 'release_script_review_agent_sandbox',
        actionId: this.name,
        errorProjection: { kind: 'ScriptReviewSandboxError', phase: 'agent' },
      });
    }
    await this.schedule(RELEASE_DESTROY_DELAY_SECONDS, 'destroy', undefined, { idempotent: true });
  }

  /** The tools a review turn adds to the SDK's file tools. */
  override getTools() {
    return {
      [SCRIPT_REVIEW_COMMAND_TOOL]: tool({
        description: 'Runs bash in the attempt sandbox (default /workspace/sdk), separate from the read-only review workspace. '
          + 'Returns combined output up to 32 KiB; truncated output is incomplete. Sandbox changes cannot alter cited originals.',
        inputSchema: scriptReviewSandboxCommandSchema,
        execute: async (command): Promise<ScriptReviewSandboxCommandResult> => this.sandbox().runCommand(command),
      }),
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
          classifier: createWorkshopScriptReviewClassifier(this.env),
          readView: async (entryId, view) => this.readView(await this.answerContext(), entryId, view),
          readInput: (entryId) => this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${scriptReviewClassifierInputPath(relativePath(entryId))}`),
          takeCall: (limit) => this.takeClassifierCall(limit),
        }),
      }),
    };
  }

  private async answerContext(): Promise<ScriptReviewAgentAnswerContext> {
    const context = await this.ctx.storage.get<ScriptReviewAgentAnswerContext>(ANSWER_CONTEXT_KEY);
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
    return this.readWorkspaceFile(`${SCRIPT_REVIEW_MATERIALS_ROOT}/scripts/${relativePath(entryId)}/source.txt`);
  }

  private async readWorkspaceFile(path: string): Promise<string | null> {
    try {
      return await this.workspace.fs.readFile(path, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  }

  /** Counts one classifier call unless `limit` are counted; synchronous, so no other call interleaves. */
  private takeClassifierCall(limit: number): boolean {
    const { kv } = this.ctx.storage;
    const used = kv.get<number>(CLASSIFIER_CALLS_KEY) ?? 0;
    if (used >= limit) return false;
    kv.put(CLASSIFIER_CALLS_KEY, used + 1);
    return true;
  }

  override async beforeTurn(turn: TurnContext): Promise<TurnConfig> {
    const settings = await this.ctx.storage.get<ScriptReviewAgentSettings>(SETTINGS_KEY);
    if (settings === undefined) throw new Error('The Script Review Agent has no prepared review');
    const classifies = this.ctx.storage.kv.get<boolean>(CLASSIFIES_KEY) === true;
    const instructions = await this.workspace.fs.readFile(INSTRUCTIONS_PATH, 'utf8');
    const { model, providerOptions } = await createScriptReviewAgentModel(this.env, settings, { attemptId: this.name });
    return {
      model,
      // Published instructions, kept apart from submitted material and fixed for the attempt.
      system: scriptReviewAgentSystemPrompt(instructions),
      // Only these tools are offered, whatever the materials say; Think adds its final-answer tool.
      activeTools: Object.keys(turn.tools).filter((name) => scriptReviewAgentToolOffered(name, classifies)),
      maxSteps: settings.maxSteps,
      // Retries beyond the first attempt. A reply lost mid-stream continues through chatRecovery.
      maxRetries: SCRIPT_REVIEW_MODEL_REQUEST_RETRY.maxAttempts - 1,
      providerOptions,
      // Traces otherwise name the Agent after its minified class, a new name each build.
      telemetry: { functionId: 'WorkshopScriptReviewAgent' },
    };
  }

  /** A model can still emit a call to a tool it was not offered; that call never runs. */
  override beforeToolCall(call: ToolCallContext): ToolCallDecision | undefined {
    const classifies = this.ctx.storage.kv.get<boolean>(CLASSIFIES_KEY) === true;
    if (scriptReviewAgentToolOffered(call.toolName, classifies)) return undefined;
    return { action: 'block', reason: `The review Agent cannot use ${call.toolName}` };
  }

  private sandbox() {
    return this.env.WORKSHOP_SCRIPT_REVIEW_SANDBOX.getByName(`${this.name}/agent`);
  }

  /** Copies the published commit's trusted files where the Agent can read but not change them. */
  private async seedTrustedFiles(revision: string): Promise<ScriptReviewSdkManifestV1> {
    const bucket = this.env.WORKSHOP_PRIVATE_OBJECTS;
    const manifest = await readScriptReviewSdkManifest(bucket, revision);
    if (manifest === null) throw new Error(`The review SDK commit ${revision} is not available`);
    const { fs } = this.workspace;
    await fs.rm(SCRIPT_REVIEW_TRUSTED_ROOT, { recursive: true, force: true });
    await Promise.all(manifest.trusted.map(async (path) => {
      const object = await bucket.get(scriptReviewSdkObjectKey(revision, relativePath(path)));
      if (object === null) throw new Error(`The review SDK file ${path} is missing`);
      const content = await object.text();
      if (path === SCRIPT_REVIEW_SDK_INSTRUCTIONS && scriptReviewSdkInstructionsTooLarge(content)) {
        throw new Error(`The review SDK instructions of ${revision} are too large`);
      }
      const target = `${SCRIPT_REVIEW_TRUSTED_ROOT}/${path}`;
      await fs.mkdir(parentOf(target), { recursive: true });
      await fs.writeFile(target, content);
    }));
    return manifest;
  }

  /** Starts a new sandbox for the attempt, with the SDK, a copy of the materials and the SDK's own setup. */
  private async prepareSandbox(
    manifest: ScriptReviewSdkManifestV1,
    input: ScriptReviewAgentPreparation,
  ): Promise<boolean> {
    const sandbox = this.sandbox();
    const started = await sandbox.startCheckout({
      attemptId: this.name,
      revision: manifest.revision,
      allow: manifest.network.allow,
    });
    if (!started) return false;
    for (const { path, content } of input.files) {
      await sandbox.writeMaterial(`${SCRIPT_REVIEW_MATERIALS_ROOT}/${path}`, content);
    }
    for (const view of input.answerContext.derivedViews) {
      const code = await this.readDerivedView(view);
      if (code === null) throw new Error(`The review workspace is missing ${scriptReviewDerivedViewPath(view)}`);
      await sandbox.writeMaterial(scriptReviewDerivedViewPath(view), code);
    }
    await sandbox.bootstrapCheckout();
    return true;
  }
}
