import 'server-only';

import { tool, type PrepareStepResult, type ToolSet } from 'ai';

import {
  Think,
  type ChatErrorClassification,
  type PrepareStepContext,
  type StepContext,
  type ToolCallContext,
  type ToolCallDecision,
  type TurnConfig,
  type TurnContext,
} from '@cloudflare/think';

import { createAgentModel } from '@daoyuan/agent-runtime/model';
import type { AgentModelAccess, AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import {
  AGENT_MODEL_REQUEST_RETRY,
  AGENT_TURN_CONTINUATIONS,
  AGENT_TURN_UNRECOVERED_MESSAGE,
  agentReplyLost,
} from '@daoyuan/agent-runtime/model-retry';
import {
  agentSdkObjectKey,
  readAgentSdkTrustedFiles,
  type AgentSdkBucket,
  type PublishedAgentSdk,
} from '@daoyuan/agent-runtime/published-sdk';
import {
  agentSandboxCommandSchema,
  type AgentSandbox,
  type AgentSandboxCommandResult,
} from '@daoyuan/agent-runtime/sandbox';
import { AGENT_SDK_ARCHIVE, AGENT_SDK_INSTRUCTIONS, type AgentSdkManifest } from '@daoyuan/agent-runtime/sdk';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';
import { addAgentModelStep, readAgentModelUsage, type AgentModelUsage } from '@daoyuan/agent-runtime/usage';
import {
  AGENT_TRUSTED_ROOT,
  agentWorkspaceFileMissing,
  agentWorkspaceParent,
  agentWorkspaceRelativePath,
  type AgentWorkspaceFile,
} from '@daoyuan/agent-runtime/workspace';

import { agentDocumentTools } from './documents';

/** Long enough for the release call to return to the Workflow before the Agent aborts. */
const RELEASE_DESTROY_DELAY_SECONDS = 5;
/** What the provider reported the attempt's model requests spent, kept beside the task's own storage keys. */
const USAGE_KEY = 'usage';
/** The published instructions in the workspace, which no tool of the Agent can change. */
const INSTRUCTIONS_PATH = `${AGENT_TRUSTED_ROOT}/${AGENT_SDK_INSTRUCTIONS}`;
/**
 * The share of a turn's wait kept for its answer. Once only this much is left,
 * the next step must answer, and both the step then in flight and the answer
 * must end before the Workflow stops waiting. A fifth of a 30-minute review is
 * six minutes; measured Production review steps took at most 40 seconds.
 */
const ANSWER_RESERVE = 0.2;
/** Think's reserved final-answer tool, through which a Workflow prompt's turn answers (Think's `docs/workflows.md`). */
const FINAL_ANSWER_TOOL = 'think_final_answer';

/**
 * What `beforeStep` may override, as the AI SDK defines it. Think's
 * `StepConfig` omits `model` from the AI SDK 7 result, which includes
 * `undefined`, and so keeps no other field.
 */
type StepOverride = NonNullable<PrepareStepResult<ToolSet>>;

/** What one task fixes for every attempt Agent of its class. */
export type AttemptAgentTask = Readonly<{
  /** The prefix of the Agent's own storage keys, which a deployed attempt keeps reading. */
  storagePrefix: string;
  /** Names an unprepared Agent's work in errors. */
  work: string;
  /** What the step that must answer is told: why it cannot continue and what an incomplete answer reports. */
  answerNow: string;
}>;

/**
 * What the App configures for an attempt Agent class: how its turns reach
 * their model, where the published SDK and the sandboxes are bound, and how a
 * failure the Agent outlives is reported.
 */
export type AttemptAgentDelivery<Env> = Readonly<{
  /** Names the Agent in traces; its class name is minified anew by each build. */
  telemetryId: string;
  model: AgentModelAccess;
  sdk: PublishedAgentSdk;
  /** The private bucket of the published SDK commits. */
  sdkBucket(env: Env): AgentSdkBucket;
  /** The namespace of the attempts' sandbox objects. */
  sandboxes(env: Env): Readonly<{ getByName(name: string): AgentSandbox }>;
  /** Reports a sandbox release that failed; its inactivity timeout still stops the container. */
  reportSandboxReleaseFailure(error: unknown, attemptId: string): void;
}>;

/**
 * One Agent per attempt of a task, addressed by the attempt's ID: the `Think`
 * integration every task shares. It starts the attempt's Workflow with the
 * Agent context `ThinkWorkflow` needs; the Workflow, not the Agent, sequences
 * the work and settles it. The Agent's workspace holds the attempt's material
 * and the published SDK's trusted files, and its sandbox an unpacked copy of
 * the SDK. A turn runs with the model, budget and SDK commit the attempt
 * snapshotted, and may call only the tools its task offers.
 *
 * Every turn answers a Workflow prompt, which waits the settings' prompt
 * timeout from its submission. A turn ends within both budgets: its last step,
 * or its first step once only the answer's reserve of that wait is left,
 * must answer and is told why. A task's class sets Think's
 * `submissionRecoveryStaleMs` to its longest wait, so a turn the object lost
 * while its Workflow still waits is recovered rather than ended.
 */
export abstract class AttemptAgent<Env extends Cloudflare.Env & AgentModelEnv> extends Think<Env> {
  // Session replay in the Agents dashboard. Traces then hold the attempt's material, as each task's retention records.
  override storeMessages = true;
  override storeTools = true;
  // Every continuation may be billed, and an exhausted turn still gets the conversation's one restart.
  override chatRecovery = {
    maxAttempts: AGENT_TURN_CONTINUATIONS,
    terminalMessage: AGENT_TURN_UNRECOVERED_MESSAGE,
  };

  protected abstract readonly task: AttemptAgentTask;

  protected abstract readonly delivery: AttemptAgentDelivery<Env>;

  /** A task whose sandbox can be reconstructed from its immutable inputs restores a stopped checkout. */
  protected restoreStoppedCheckout?(settings: AgentSettings): Promise<void>;

  /** The running turn's step budget and when it must answer, fixed by `beforeTurn`. */
  private turnBudget: Readonly<{ maxSteps: number; answerDueAt: number }> | undefined;

  /** Whether a turn offers and may run a tool. */
  protected abstract toolOffered(name: string): boolean;

  /** A turn's system prompt: the task's own frame, then the published SDK's instructions. */
  protected abstract systemPrompt(instructions: string): string;

  /** Why a call to a tool the turn was not offered never runs. */
  protected abstract toolRefusal(toolName: string): string;

  /** A reply lost mid-stream continues the turn here, since the AI SDK retries only a request with no reply yet. */
  override classifyChatError(error: unknown): ChatErrorClassification | void {
    if (agentReplyLost(error)) return 'transient';
  }

  /** Starts the attempt's Workflow under its stable run ID; a redelivered start finds the run an earlier one created. */
  protected async startAttemptWorkflow(input: Readonly<{
    workflowBinding: string;
    // Named explicitly: the SDK otherwise derives the Agent binding from the
    // class name, which bundling need not preserve.
    agentBinding: string;
    workflowRunId: string;
    params: unknown;
    metadata: Readonly<Record<string, string>>;
  }>): Promise<string> {
    try {
      return await this.runWorkflow(
        input.workflowBinding,
        input.params,
        { id: input.workflowRunId, agentBinding: input.agentBinding, metadata: { ...input.metadata } },
      );
    } catch (error) {
      if (this.getWorkflow(input.workflowRunId) !== undefined) return input.workflowRunId;
      throw error;
    }
  }

  protected async readWorkspaceFile(path: string): Promise<string | null> {
    try {
      return await this.workspace.fs.readFile(path, 'utf8');
    } catch (error) {
      if (agentWorkspaceFileMissing(error)) return null;
      throw error;
    }
  }

  protected async writeWorkspaceFile(path: string, content: string): Promise<void> {
    await this.workspace.fs.mkdir(agentWorkspaceParent(path), { recursive: true });
    await this.workspace.fs.writeFile(path, content);
  }

  /**
   * Replaces the attempt's material under `root`. Only the listed top-level
   * entries are replaced, so what another step keeps beside them stays, and a
   * path outside them is refused.
   */
  protected async replaceMaterials(
    root: string,
    topLevel: ReadonlySet<string>,
    files: readonly AgentWorkspaceFile[],
    refusal: (path: string) => string,
  ): Promise<void> {
    for (const { path } of files) {
      if (!topLevel.has(agentWorkspaceRelativePath(path).split('/')[0]!)) throw new Error(refusal(path));
    }
    for (const entry of topLevel) {
      await this.workspace.fs.rm(`${root}/${entry}`, { recursive: true, force: true });
    }
    for (const { path, content } of files) await this.writeWorkspaceFile(`${root}/${path}`, content);
  }

  /** Copies the published commit's trusted files where the Agent can read but not change them. */
  protected async seedTrustedFiles(revision: string): Promise<AgentSdkManifest> {
    const { manifest, files } = await readAgentSdkTrustedFiles(
      this.delivery.sdkBucket(this.env),
      this.delivery.sdk,
      revision,
    );
    await this.workspace.fs.rm(AGENT_TRUSTED_ROOT, { recursive: true, force: true });
    await Promise.all(files.map(({ path, content }) => this.writeWorkspaceFile(`${AGENT_TRUSTED_ROOT}/${path}`, content)));
    this.ctx.storage.kv.put(this.storageKey('sdk-contract'), manifest.contract);
    return manifest;
  }

  /** Older prepared attempts have no contract marker and keep their original tool set. */
  protected get usesDocumentReader(): boolean {
    return this.ctx.storage.kv.get<number>(this.storageKey('sdk-contract')) === this.delivery.sdk.definition.contract;
  }

  protected documentTools(materialRoot: string, auxiliaryRoots: readonly string[] = []) {
    return agentDocumentTools(materialRoot, auxiliaryRoots, (path) => this.readWorkspaceFile(path), () => this.sandbox());
  }

  /** Fixes the settings every later turn of the attempt uses. */
  protected async storeTurnSettings(settings: AgentSettings): Promise<void> {
    await this.ctx.storage.put(this.storageKey('settings'), settings);
  }

  /** The settings the attempt fixed, or `undefined` before it fixed any. */
  protected readTurnSettings(): Promise<AgentSettings | undefined> {
    return this.ctx.storage.get<AgentSettings>(this.storageKey('settings'));
  }

  protected storageKey(name: string): string {
    return `${this.task.storagePrefix}:${name}`;
  }

  private sandbox(): AgentSandbox {
    return this.delivery.sandboxes(this.env).getByName(`${this.name}/agent`);
  }

  /**
   * Starts a new sandbox for the attempt, with the SDK unpacked, the material
   * `writeMaterials` copies into it and the SDK's own setup. `false` when this
   * environment runs no containers.
   */
  protected async prepareSandbox(
    manifest: AgentSdkManifest,
    writeMaterials?: (write: (path: string, content: string) => Promise<void>) => Promise<void>,
  ): Promise<boolean> {
    const sandbox = this.sandbox();
    const started = await sandbox.startCheckout({
      attemptId: this.name,
      revision: manifest.revision,
      archiveKey: agentSdkObjectKey(this.delivery.sdk, manifest.revision, AGENT_SDK_ARCHIVE),
      allow: manifest.network.allow,
    });
    if (!started) return false;
    await writeMaterials?.((path, content) => sandbox.writeMaterial(path, content));
    await sandbox.bootstrapCheckout();
    return true;
  }

  /** The tool that runs one command in the attempt's sandbox. */
  protected commandTool(description: string) {
    return tool({
      description,
      inputSchema: agentSandboxCommandSchema,
      execute: async (command): Promise<AgentSandboxCommandResult> => this.sandbox().runCommand(command),
    });
  }

  /**
   * Releases the attempt's Agent once its work is settled: the material,
   * conversation and settings all go with its storage, and the sandbox with its
   * container. Destroying aborts the object and fails any call still in flight,
   * for good on the Workflow's stub, so it runs on the Agent's own alarm once
   * this call has returned; a repeated release schedules it once. A failed
   * sandbox release is reported, and its inactivity timeout still stops the
   * container.
   */
  protected async releaseAttempt(): Promise<void> {
    try {
      await this.sandbox().release();
    } catch (error) {
      this.delivery.reportSandboxReleaseFailure(error, this.name);
    }
    await this.schedule(RELEASE_DESTROY_DELAY_SECONDS, 'destroy', undefined, { idempotent: true });
  }

  override async beforeTurn(turn: TurnContext): Promise<TurnConfig> {
    const settings = await this.readTurnSettings();
    if (settings === undefined) throw new Error(`The ${this.delivery.model.agent} has no prepared ${this.task.work}`);
    // Touch the checkout for every submission, including corrections and conversation restarts.
    const checkout = await this.sandbox().runCommand({ command: 'true' });
    if (checkout.kind === 'stopped') await this.restoreStoppedCheckout?.(settings);
    const instructions = await this.workspace.fs.readFile(INSTRUCTIONS_PATH, 'utf8');
    const { model, providerOptions } = await createAgentModel(this.env, this.delivery.model, settings, { attemptId: this.name });
    // The Workflow's wait began with this submission, and a recovered turn continues the same one.
    const [submission] = await this.listSubmissions({ status: 'running', limit: 1 });
    const waitMs = settings.promptTimeoutMinutes * 60_000;
    this.turnBudget = {
      maxSteps: settings.maxSteps,
      answerDueAt: (submission?.createdAt ?? Date.now()) + waitMs * (1 - ANSWER_RESERVE),
    };
    return {
      model,
      // Published instructions, kept apart from the attempt's material and fixed for the attempt.
      system: this.systemPrompt(instructions),
      // Only these tools are offered, whatever the material says; Think adds its final-answer tool.
      activeTools: Object.keys(turn.tools).filter((name) => this.toolOffered(name)),
      maxSteps: settings.maxSteps,
      // Retries beyond the first attempt. A reply lost mid-stream continues through chatRecovery.
      maxRetries: AGENT_MODEL_REQUEST_RETRY.maxAttempts - 1,
      providerOptions,
      // Traces otherwise name the Agent after its minified class, a new name each build.
      telemetry: { functionId: this.delivery.telemetryId },
    };
  }

  /**
   * Makes the step answer once the turn's steps or time run out. Think forces
   * the answer on the last step only, and a turn the Workflow stopped waiting
   * for loses all its work; either way the step is told why, so an answer cut
   * short says what it could not finish instead of reading as complete.
   *
   * The step offers only the final-answer tool and requires a tool call. Think
   * names the tool instead, which not every OpenAI-compatible relay honors:
   * Preview's `magpie` group answered such a step without calling it, and the
   * AI SDK failed the turn. Every structured step already requires a call.
   */
  override beforeStep(step: PrepareStepContext): StepOverride | undefined {
    const budget = this.turnBudget;
    if (budget === undefined) return undefined;
    if (step.stepNumber < budget.maxSteps - 1 && Date.now() < budget.answerDueAt) return undefined;
    return {
      activeTools: [FINAL_ANSWER_TOOL],
      toolChoice: 'required',
      messages: [...step.messages, { role: 'user', content: this.task.answerNow }],
    };
  }

  /**
   * Counts each model request through the synchronous API, so no other step
   * interleaves. The total spans every conversation of the attempt, including
   * cleared and restarted ones, until the Agent is released.
   */
  override onStepEnd(step: StepContext): void {
    const { kv } = this.ctx.storage;
    const key = this.storageKey(USAGE_KEY);
    kv.put(key, addAgentModelStep(readAgentModelUsage(kv.get(key)), step));
  }

  /** What the attempt's model requests spent so far, as the provider reported it. */
  async readModelUsage(): Promise<AgentModelUsage> {
    return readAgentModelUsage(this.ctx.storage.kv.get(this.storageKey(USAGE_KEY)));
  }

  /** A model can still emit a call to a tool it was not offered; that call never runs. */
  override beforeToolCall(call: ToolCallContext): ToolCallDecision | undefined {
    if (this.toolOffered(call.toolName)) return undefined;
    return { action: 'block', reason: this.toolRefusal(call.toolName) };
  }
}
