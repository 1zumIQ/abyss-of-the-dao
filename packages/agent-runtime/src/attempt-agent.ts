import 'server-only';

import type { WorkspaceRuntimeLoader } from '@cloudflare/computer';
import { tool } from 'ai';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import {
  Think,
  type ChatErrorClassification,
  type PrepareStepContext,
  type StepConfig,
  type StepContext,
  type ThinkSubmissionInspection,
  type ToolCallContext,
  type ToolCallDecision,
  type TurnConfig,
  type TurnContext,
} from '@cloudflare/think';

import {
  AGENT_CONVERSATION_TURN_BUDGETS,
  agentBudgetExhaustion,
  agentConversationLimitsSchema,
  type AgentBudgetExhaustion,
  type AgentConversationBudget,
} from '@daoyuan/agent-runtime/conversation';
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
import { addAgentModelStep, agentTurnTotalsSchema, readAgentModelUsage, type AgentModelUsage } from '@daoyuan/agent-runtime/usage';
import {
  AGENT_EXEC_TOOL,
  AGENT_TRUSTED_ROOT,
  agentWorkspaceFileMissing,
  agentWorkspaceParent,
  agentWorkspaceRelativePath,
  type AgentWorkspaceFile,
} from '@daoyuan/agent-runtime/workspace';
import { portStep, settledPortStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { agentWorkspace, codeModeReaders } from './code-mode';
import { agentDocumentTools } from './documents';

/** Long enough for the release call to return to the Workflow before the Agent aborts. */
const RELEASE_DESTROY_DELAY_SECONDS = 5;
/** What the provider reported the attempt's model requests spent, kept beside the task's own storage keys. */
const USAGE_KEY = 'usage';
/** The open conversation's cumulative budget, its requests started so far and the attempt's tokens when it opened. */
const CONVERSATION_BUDGET_KEY = 'conversation-budget';

/**
 * A conversation budget as the Agent keeps it. No record is no budget, as for
 * an attempt prepared before budgets existed; a record that does not decode is
 * a spent budget, never an unbounded one.
 */
const conversationBudgetRecordSchema = agentConversationLimitsSchema.extend({
  /** Input and output tokens of the attempt's usage record when the conversation opened. */
  startTokens: z.number().int().nonnegative(),
  /** Model requests the conversation's turns have started, finished or not. */
  startedSteps: z.number().int().nonnegative(),
});

type ConversationBudgetRecord = z.infer<typeof conversationBudgetRecordSchema>;
type ForcedAnswerReason = AgentBudgetExhaustion | 'time';

// Only this submission's baseline survives recovery. It never participates in budget enforcement.
const TURN_USAGE_KEY = 'turn-usage-v1';
const counter = conversationBudgetRecordSchema.shape.startedSteps;
const turnUsageSchema = agentTurnTotalsSchema.extend({
  submissionId: z.string(),
  startedSteps: counter.nullable(),
  forced: z.object({ steps: counter, tokens: counter, time: counter, unreadable: counter }),
});

// Think attaches the prompt's Workflow identity to submission metadata. Never log the schema or prompt.
const promptIdentitySchema = z.object({
  workflow: z.object({ id: z.string(), stepName: z.string() }),
});

/** A missing or reset counter cannot tell us how much this submission spent. */
function turnDelta(total: number | null, start: number | null): number | null {
  return total === null || start === null || total < start ? null : total - start;
}

/** The tokens a usage record counts against a budget: every input token, cached or not, and every output token. */
function budgetTokens(usage: AgentModelUsage): number {
  return usage.inputTokens + usage.outputTokens;
}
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

/** What one task fixes for every attempt Agent of its class. */
export type AttemptAgentTask = Readonly<{
  /** The prefix of the Agent's own storage keys, which a deployed attempt keeps reading. */
  storagePrefix: string;
  /** Additional read-only source tools safe to compose in Code Mode. */
  sourceReaders?: readonly string[];
  /** Names an unprepared Agent's work in errors. */
  work: string;
  /** What the step that must answer is told: why it cannot continue and what an incomplete answer reports. */
  answerNow: string;
  /** The input and output tokens one conversation of the task may spend, its corrections and restart included. */
  conversationTokens: number;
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
  /** Dynamic Workers for isolated JavaScript, separate from the command container. */
  loader(env: Env): WorkspaceRuntimeLoader;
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
 *
 * A task opens a conversation budget when it starts a conversation: every
 * turn of it, corrections, restarts and continuations of a lost reply
 * included, draws on `AGENT_CONVERSATION_TURN_BUDGETS` times the per-turn step
 * budget and on the task's `conversationTokens`. A turn gets at most the steps
 * that are left, and a step after which no further request would fit must
 * answer. Steps count every request a turn starts, so one whose reply is lost
 * still counts; tokens count what the provider reported for each finished
 * request. Both are counted in the Agent whatever the transport, so direct
 * providers spend from the same budget as AI Gateway routes. A provider that
 * reports no usage, and a request whose reply is lost, add no tokens: the
 * step budget still holds them.
 */
export abstract class AttemptAgent<Env extends Cloudflare.Env & AgentModelEnv> extends Think<Env> {
  // The concrete Agent supplies delivery after the base class initializes.
  override workspace = agentWorkspace(this.ctx.storage, {
    load: code => this.delivery.loader(this.env).load(code),
  }, {
    readers: () => this.turnBudget?.codeMode?.readers ?? {},
    offered: name => this.toolOffered(name),
    sourceReaders: () => this.task.sourceReaders,
  });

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
  protected restoreStoppedCheckout?(settings: AgentSettings): Effect.Effect<void, unknown>;

  /** The running turn's step budget and when it must answer, fixed by `beforeTurn`. */
  private turnBudget: Readonly<{
    submissionId?: string;
    codeMode?: {
      readonly requestId: NonNullable<TurnContext['requestId']>;
      readonly readers: TurnContext['tools'];
      step?: PrepareStepContext['stepNumber'];
    };
    maxSteps: number;
    answerDueAt: number;
  }> | undefined;

  /** The same runner owns the synchronous Think hooks and the Agent's Promise boundaries. */
  protected readonly effectRunner: EffectRunner = liveRunner;

  /**
   * Runs an Agent operation at a Promise boundary once the Agent has started.
   * The Agents SDK starts an object before an `async` RPC method only, and
   * these methods return Promises without being `async`. A Workflow's stub
   * reaches a new instance after the object was evicted, as after a lane
   * waited for admission (#1195), and Think's workspace exists only once the
   * object has started. Starting from inside startup returns at once.
   */
  protected runAgentEffect<A, E>(operation: Effect.Effect<A, E>, signal?: AbortSignal): Promise<A> {
    return runPromise(Effect.andThen(this.started, operation), { runner: this.effectRunner, signal });
  }

  private readonly started = Effect.suspend(() => (
    this.lifecycle.isStarted() ? Effect.void : portStep(() => this.lifecycle.start())
  ));

  /** Whether a turn offers and may run a tool. */
  protected abstract toolOffered(name: string): boolean;

  /** A turn's system prompt: the task's own frame, then the published SDK's instructions. */
  protected abstract systemPrompt(instructions: string): string;

  /** Why a call to a tool the turn was not offered never runs. */
  protected abstract toolRefusal(toolName: string): string;

  /**
   * A reply lost mid-stream continues the turn here, since the AI SDK retries
   * only a request with no reply yet. Every other failure ends the turn and
   * goes to the Workflow, which restarts the conversation once: `'unknown'`
   * keeps Think from classifying it itself, since Think would otherwise retry
   * a rate limit or server error the AI SDK has already retried, on the
   * conversation's step budget.
   */
  override classifyChatError(error: unknown): ChatErrorClassification {
    return agentReplyLost(error) ? 'transient' : 'unknown';
  }

  /** Starts the attempt's Workflow under its stable run ID; a redelivered start finds the run an earlier one created. */
  protected startAttemptWorkflow(input: Readonly<{
    workflowBinding: string;
    // Named explicitly: the SDK otherwise derives the Agent binding from the
    // class name, which bundling need not preserve.
    agentBinding: string;
    workflowRunId: string;
    params: unknown;
    metadata: Readonly<Record<string, string>>;
  }>): Promise<string> {
    return runPromise(portStep(() => this.runWorkflow(
      input.workflowBinding,
      input.params,
      { id: input.workflowRunId, agentBinding: input.agentBinding, metadata: { ...input.metadata } },
    )).pipe(Effect.catch((error) => (
      this.getWorkflow(input.workflowRunId) !== undefined ? Effect.succeed(input.workflowRunId) : Effect.fail(error)
    ))));
  }

  protected readWorkspaceFile(path: string): Promise<string | null> {
    return runPromise(portStep(() => this.workspace.fs.readFile(path, 'utf8')).pipe(
      // A missing file reads as null; any other failure stays the caller's.
      Effect.catchIf(agentWorkspaceFileMissing, () => Effect.succeed(null)),
    ));
  }

  protected writeWorkspaceFile(path: string, content: string): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      yield* portStep(() => this.workspace.fs.mkdir(agentWorkspaceParent(path), { recursive: true }));
      yield* portStep(() => this.workspace.fs.writeFile(path, content));
    }));
  }

  /**
   * Replaces the attempt's material under `root`. Only the listed top-level
   * entries are replaced, so what another step keeps beside them stays, and a
   * path outside them is refused.
   */
  protected replaceMaterials(
    root: string,
    topLevel: ReadonlySet<string>,
    files: readonly AgentWorkspaceFile[],
    refusal: (path: string) => string,
  ): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      for (const { path } of files) {
        if (!topLevel.has(agentWorkspaceRelativePath(path).split('/')[0]!)) return yield* Effect.fail(new Error(refusal(path)));
      }
      for (const entry of topLevel) {
        yield* portStep(() => this.workspace.fs.rm(`${root}/${entry}`, { recursive: true, force: true }));
      }
      for (const { path, content } of files) yield* portStep(() => this.writeWorkspaceFile(`${root}/${path}`, content));
    }));
  }

  /** Copies the published commit's trusted files where the Agent can read but not change them. */
  protected seedTrustedFiles(revision: string): Promise<AgentSdkManifest> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const { manifest, files } = yield* portStep(() => readAgentSdkTrustedFiles(
        this.delivery.sdkBucket(this.env),
        this.delivery.sdk,
        revision,
      ));
      yield* portStep(() => this.workspace.fs.rm(AGENT_TRUSTED_ROOT, { recursive: true, force: true }));
      yield* Effect.forEach(
        files,
        ({ path, content }) => portStep(() => this.writeWorkspaceFile(`${AGENT_TRUSTED_ROOT}/${path}`, content)),
        { concurrency: 'unbounded', discard: true },
      );
      this.ctx.storage.kv.put(this.storageKey('sdk-contract'), manifest.contract);
      return manifest;
    }));
  }

  /** Older prepared attempts have no contract marker and keep their original tool set. */
  protected get usesDocumentReader(): boolean {
    return this.ctx.storage.kv.get<number>(this.storageKey('sdk-contract')) === this.delivery.sdk.definition.contract;
  }

  protected documentTools(materialRoot: string, auxiliaryRoots: readonly string[] = []) {
    return agentDocumentTools(materialRoot, auxiliaryRoots, (path) => this.readWorkspaceFile(path), () => this.sandbox());
  }

  /** Fixes the settings every later turn of the attempt uses. */
  protected readonly storeTurnSettings = Effect.fn('attempt-agent.store-settings')((settings: AgentSettings) =>
    portStep(() => this.ctx.storage.put(this.storageKey('settings'), settings)));

  /** Think's synchronous model hook and later turns read the same durable snapshot, even after a reset. */
  protected readonly readTurnSettings = Effect.fn('attempt-agent.read-settings')(() => Effect.try({
    try: () => this.ctx.storage.kv.get<AgentSettings>(this.storageKey('settings')),
    catch: (cause) => cause,
  }));

  private readonly preparedSettings = Effect.fn('attempt-agent.prepared-settings')({ self: this }, function* () {
    const settings = yield* this.readTurnSettings();
    if (settings === undefined) {
      return yield* Effect.fail(new Error(`The ${this.delivery.model.agent} has no prepared ${this.task.work}`));
    }
    return settings;
  });

  protected storageKey(name: string): string {
    return `${this.task.storagePrefix}:${name}`;
  }

  private sandbox(): AgentSandbox {
    return this.delivery.sandboxes(this.env).getByName(`${this.name}/agent`);
  }

  /**
   * Starts a new sandbox for the attempt, with the SDK unpacked, the material
   * `writeMaterials` copies into it and the SDK's own setup. `false` when this
   * environment runs no containers. A running container looks ready to the
   * next turn, so wait for any in-flight setup RPC before discarding a
   * failed or interrupted checkout.
   */
  protected readonly prepareSandbox = Effect.fn('attempt-agent.prepare-sandbox')({ self: this }, function* (
    manifest: AgentSdkManifest,
    writeMaterials?: (write: (path: string, content: string) => Effect.Effect<void, unknown>) => Effect.Effect<void, unknown>,
  ) {
    const sandbox = this.sandbox();
    const started = yield* settledPortStep(() => sandbox.startCheckout({
      attemptId: this.name,
      revision: manifest.revision,
      archiveKey: agentSdkObjectKey(this.delivery.sdk, manifest.revision, AGENT_SDK_ARCHIVE),
      allow: manifest.network.allow,
    }));
    if (!started) return false;
    if (writeMaterials) yield* writeMaterials((path, content) => settledPortStep(() => sandbox.writeMaterial(path, content)));
    yield* settledPortStep(() => sandbox.bootstrapCheckout());
    return true;
  }, Effect.onError(() => this.releaseSandbox()));

  private readonly releaseSandbox = Effect.fn('attempt-agent.release-sandbox')(() =>
    portStep(() => this.sandbox().release()).pipe(
      Effect.catch((error) => Effect.sync(() => this.delivery.reportSandboxReleaseFailure(error, this.name))),
    ));

  /** The tool that runs one command in the attempt's sandbox. */
  protected commandTool(description: string) {
    return tool({
      description,
      inputSchema: agentSandboxCommandSchema,
      execute: (command): Promise<AgentSandboxCommandResult> => runPromise(portStep(() => this.sandbox().runCommand(command))),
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
  protected readonly releaseAttempt = Effect.fn('attempt-agent.release')({ self: this }, function* () {
    yield* this.releaseSandbox();
    yield* portStep(() => this.schedule(RELEASE_DESTROY_DELAY_SECONDS, 'destroy', undefined, { idempotent: true }));
  });

  /**
   * Think asks for the model ID synchronously before each step, even when
   * beforeTurn supplies the concrete model with the task's own credentials.
   */
  override getModel(): string {
    return this.effectRunner.runSync(this.preparedSettings()).model;
  }

  override beforeTurn(turn: TurnContext): Promise<TurnConfig> {
    return this.runAgentEffect(this.prepareTurn(turn), turn.abortSignal);
  }

  private readonly prepareTurn = Effect.fn('attempt-agent.prepare-turn')({ self: this }, function* (turn: TurnContext) {
    const settings = yield* this.preparedSettings();
    // Touch the checkout for every submission, including corrections and conversation restarts.
    const checkout = yield* portStep(() => this.sandbox().runCommand({ command: 'true' }));
    if (checkout.kind === 'stopped' && this.restoreStoppedCheckout) yield* this.restoreStoppedCheckout(settings);
    const instructions = yield* portStep(() => this.workspace.fs.readFile(INSTRUCTIONS_PATH, 'utf8'));
    const { model, providerOptions } = yield* portStep(() =>
      createAgentModel(this.env, this.delivery.model, settings, { attemptId: this.name }));
    // The Workflow's wait began with this submission, and a recovered turn continues the same one.
    const [submission] = yield* portStep(() => this.listSubmissions({ status: 'running', limit: 1 }));
    const waitMs = settings.promptTimeoutMinutes * 60_000;
    // A turn gets what its conversation has left, and always the one step that answers.
    const conversation = this.conversationBudget();
    const maxSteps = conversation === null
      ? settings.maxSteps
      : 'unreadable' in conversation
        ? 1
        : Math.max(1, Math.min(settings.maxSteps, conversation.modelSteps - conversation.spentSteps));
    // Only these tools are offered, whatever the material says. Think adds its final-answer tool.
    const activeTools = Object.keys(turn.tools).filter((name) => this.toolOffered(name));
    this.turnBudget = {
      submissionId: submission?.submissionId,
      codeMode: turn.requestId && activeTools.includes(AGENT_EXEC_TOOL) ? {
        requestId: turn.requestId,
        readers: codeModeReaders(turn.tools, activeTools, this.task.sourceReaders),
      } : undefined,
      maxSteps,
      answerDueAt: (submission?.createdAt ?? (yield* Clock.currentTimeMillis)) + waitMs * (1 - ANSWER_RESERVE),
    };
    return {
      model,
      // Published instructions, kept apart from the attempt's material and fixed for the attempt.
      system: this.systemPrompt(instructions),
      activeTools,
      maxSteps,
      // Retries beyond the first attempt. A reply lost mid-stream continues through chatRecovery.
      maxRetries: AGENT_MODEL_REQUEST_RETRY.maxAttempts - 1,
      providerOptions,
      // Traces otherwise name the Agent after its minified class, a new name each build.
      telemetry: { functionId: this.delivery.telemetryId },
    };
  });

  /**
   * One Workflow prompt is one submission, even when Think starts a continuation
   * or the object restarts. A correction has a new submission. A terminal event
   * without its matching baseline cannot speak for earlier model requests.
   */
  protected override onSubmissionStatus(submission: ThinkSubmissionInspection): void {
    const { status, submissionId } = submission;
    if (status === 'pending') return;
    const { kv } = this.ctx.storage;
    const key = this.storageKey(TURN_USAGE_KEY);
    const baseline = turnUsageSchema.safeParse(kv.get(key)).data;
    const same = baseline?.submissionId === submissionId;
    if (status === 'running' && same) return;
    const record = this.budgetRecord();
    const startedSteps = record && record !== 'unreadable' ? record.startedSteps : null;
    const { inputTokens, outputTokens, modelSteps } = readAgentModelUsage(kv.get(this.storageKey(USAGE_KEY)));
    if (status === 'running') {
      kv.put(key, {
        submissionId, startedSteps, inputTokens, outputTokens, modelSteps,
        forced: { steps: 0, time: 0, tokens: 0, unreadable: 0 },
      } satisfies z.output<typeof turnUsageSchema>);
      return;
    }
    const prompt = promptIdentitySchema.safeParse(submission.metadata?.__thinkWorkflowPrompt).data?.workflow;
    console.info(JSON.stringify({
      event: 'agent.turn',
      agent: this.delivery.telemetryId,
      attemptId: this.name,
      submissionId,
      executionId: prompt?.id,
      stepName: prompt?.stepName,
      status,
      usage: same ? {
        startedSteps: turnDelta(startedSteps, baseline.startedSteps),
        completedSteps: turnDelta(modelSteps, baseline.modelSteps),
        inputTokens: turnDelta(inputTokens, baseline.inputTokens),
        outputTokens: turnDelta(outputTokens, baseline.outputTokens),
      } : null,
      forced: same ? baseline.forced : null,
    }));
  }

  /**
   * Counts the request the step starts against its conversation's budget,
   * and makes the step answer once the turn's steps or time run out, or no
   * further request would fit the conversation's budget after it. Think
   * forces the answer on the last step only, and a turn the Workflow stopped
   * waiting for loses all its work; either way the step is told why, so an
   * answer cut short says what it could not finish instead of reading as
   * complete. The conversation's count is read at each step, so a
   * continuation of a lost reply, which Think may number from its own first
   * step, still answers once the budget runs out.
   *
   * The step offers only the final-answer tool and requires a tool call. Think
   * names the tool instead, which not every OpenAI-compatible relay honors:
   * A relay in Preview answered such a step without calling it, and the
   * AI SDK failed the turn. Every structured step already requires a call.
   */
  override beforeStep(step: PrepareStepContext): StepConfig | undefined {
    return this.effectRunner.runSync(this.prepareStepBudget(step));
  }

  private readonly prepareStepBudget = Effect.fn('attempt-agent.prepare-step')({ self: this }, function* (
    step: PrepareStepContext,
  ): Effect.fn.Return<StepConfig | undefined> {
    // Read and validate the budget once. Charge the start synchronously even if the reply is lost.
    const record = this.budgetRecord();
    const conversation = this.conversationBudget(record);
    if (record && record !== 'unreadable') {
      this.ctx.storage.kv.put(this.storageKey(CONVERSATION_BUDGET_KEY), { ...record, startedSteps: record.startedSteps + 1 });
    }
    // One cause per forced request. The conversation takes priority over the turn when limits coincide.
    let reason: ForcedAnswerReason | null = conversation === null ? null : agentBudgetExhaustion(
      'unreadable' in conversation ? conversation : {
        ...conversation,
        spentSteps: conversation.spentSteps + 1,
        spentTokens: conversation.spentTokens + conversation.requestTokens,
      },
    );
    const budget = this.turnBudget;
    if (reason === null && budget) {
      if (step.stepNumber >= budget.maxSteps - 1) reason = 'steps';
      else if ((yield* Clock.currentTimeMillis) >= budget.answerDueAt) reason = 'time';
    }
    if (budget?.codeMode) budget.codeMode.step = reason === null ? step.stepNumber : undefined;
    if (reason === null) return undefined;
    if (budget?.submissionId) this.countForcedAnswer(budget.submissionId, reason);
    return {
      activeTools: [FINAL_ANSWER_TOOL],
      toolChoice: 'required',
      messages: [...step.messages, { role: 'user', content: this.task.answerNow }],
    };
  });

  private countForcedAnswer(submissionId: string, reason: ForcedAnswerReason): void {
    try {
      const { kv } = this.ctx.storage;
      const key = this.storageKey(TURN_USAGE_KEY);
      const turn = turnUsageSchema.safeParse(kv.get(key)).data;
      if (turn?.submissionId !== submissionId) return;
      turn.forced[reason] += 1;
      kv.put(key, turn);
    } catch {
      // The start is already charged. Losing the diagnostic write must still allow the last request.
      console.warn(JSON.stringify({ event: 'agent.turn_measurement_failed', attemptId: this.name, submissionId, reason }));
    }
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
  readModelUsage(): Promise<AgentModelUsage> {
    return this.runAgentEffect(Effect.sync(() => readAgentModelUsage(this.ctx.storage.kv.get(this.storageKey(USAGE_KEY)))));
  }

  /**
   * Opens the budget of a new conversation, which every later turn draws on
   * until the task opens the next one: the fixed settings' per-turn steps
   * times `AGENT_CONVERSATION_TURN_BUDGETS` and the task's
   * `conversationTokens`, counted from now. Clearing the conversation for a
   * restart keeps it.
   */
  protected openConversationBudget(settings: AgentSettings): void {
    const { kv } = this.ctx.storage;
    kv.put(this.storageKey(CONVERSATION_BUDGET_KEY), {
      modelSteps: settings.maxSteps * AGENT_CONVERSATION_TURN_BUDGETS,
      tokens: this.task.conversationTokens,
      startTokens: budgetTokens(readAgentModelUsage(kv.get(this.storageKey(USAGE_KEY)))),
      startedSteps: 0,
    } satisfies ConversationBudgetRecord);
  }

  /**
   * The open conversation's budget and what it spent; `null` when no
   * conversation budget was opened, and `unreadable` for a record that does
   * not decode, which counts as spent.
   */
  readConversationBudget(): Promise<AgentConversationBudget | null> {
    return this.runAgentEffect(Effect.sync(() => this.conversationBudget()));
  }

  private budgetRecord(): ConversationBudgetRecord | 'unreadable' | null {
    const stored: unknown = this.ctx.storage.kv.get(this.storageKey(CONVERSATION_BUDGET_KEY));
    if (stored === undefined) return null;
    const record = conversationBudgetRecordSchema.safeParse(stored);
    return record.success ? record.data : 'unreadable';
  }

  private conversationBudget(record = this.budgetRecord()): AgentConversationBudget | null {
    if (record === null) return null;
    if (record === 'unreadable') return { unreadable: true };
    const usage = readAgentModelUsage(this.ctx.storage.kv.get(this.storageKey(USAGE_KEY)));
    return {
      modelSteps: record.modelSteps,
      spentSteps: record.startedSteps,
      tokens: record.tokens,
      spentTokens: Math.max(0, budgetTokens(usage) - record.startTokens),
      requestTokens: usage.peakInputTokens,
    };
  }

  /** A model can still emit a call to a tool it was not offered; that call never runs. */
  override beforeToolCall(call: ToolCallContext): ToolCallDecision | undefined {
    if (!this.toolOffered(call.toolName)) return { action: 'block', reason: this.toolRefusal(call.toolName) };
    if (call.toolName !== AGENT_EXEC_TOOL) return undefined;

    const budget = this.turnBudget;
    if (!budget?.codeMode || call.requestId !== budget.codeMode.requestId || budget.codeMode.step === undefined
      || call.stepNumber !== budget.codeMode.step || call.abortSignal?.aborted
      || this.effectRunner.runSync(Clock.currentTimeMillis) >= budget.answerDueAt) {
      return { action: 'block', reason: this.toolRefusal(call.toolName) };
    }
    return undefined;
  }
}
