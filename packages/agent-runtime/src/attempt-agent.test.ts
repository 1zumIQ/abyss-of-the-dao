import type { ThinkSubmissionInspection } from '@cloudflare/think';
import * as Effect from 'effect/Effect';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import * as z from 'zod';

import { AttemptAgent, type AttemptAgentDelivery } from '@daoyuan/agent-runtime/attempt-agent';
import { AgentBudgetExhaustedError, runAgentConversation, type AgentConversationStep } from '@daoyuan/agent-runtime/conversation';
import { AGENT_TURN_UNRECOVERED_MESSAGE } from '@daoyuan/agent-runtime/model-retry';
import { AGENT_COMMAND_TOOL } from '@daoyuan/agent-runtime/sandbox';
import { agentSdkDescriptorShape, agentSdkManifestShape } from '@daoyuan/agent-runtime/sdk';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';
import { fakeAgentSandbox, memoryAttemptAgentState, memorySdkBucket } from '@daoyuan/agent-runtime/testing/attempt-agent';
import { readFailureSpans } from '@daoyuan/effect-kit/failure-run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

const mocks = vi.hoisted(() => ({ model: vi.fn() }));

vi.mock('@daoyuan/agent-runtime/model', () => ({ createAgentModel: mocks.model }));

const now = Date.parse('2026-11-22T12:00:00Z');
let clock: TestRunner;

beforeEach(async () => {
  vi.clearAllMocks();
  clock = makeTestRunner();
  await clock.advance(now);
  return clock.dispose;
});

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `task/sdk/${sdkRevision}/`;
const manifest = {
  schemaVersion: 1,
  data: { revision: sdkRevision, contract: 1, network: { allow: ['registry.npmjs.org'] }, trusted: ['AGENTS.md', 'docs/rules.md'] },
};

const settings: AgentSettings = {
  provider: { id: 'gateway', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
  model: 'openai/gpt-5.5',
  effort: 'high',
  maxSteps: 120,
  promptTimeoutMinutes: 10,
  sdkRevision,
};

type TestEnv = Readonly<{
  DAOYUAN_ENVIRONMENT: string;
  BUCKET: ReturnType<typeof memorySdkBucket>;
  SANDBOXES: Readonly<{ getByName: (name: string) => ReturnType<typeof fakeAgentSandbox> }>;
}>;

const reportSandboxReleaseFailure = vi.fn();
const descriptorSchema = z.object(agentSdkDescriptorShape);
const manifestSchema = descriptorSchema.extend(agentSdkManifestShape);

const delivery: AttemptAgentDelivery<TestEnv> = {
  telemetryId: 'TestAttemptAgent',
  model: { agent: 'Test Agent', keySecretPrefix: 'TEST_AGENT_KEY_', gatewayBinding: 'TEST_AI_GATEWAY_ID' },
  sdk: {
    name: 'test SDK',
    definition: {
      contract: 1,
      descriptorSchema,
      manifestCodec: {
        encode: (data) => ({ schemaVersion: 1, data }),
        safeDecode: (value) => {
          const decoded = z.object({ schemaVersion: z.literal(1), data: manifestSchema }).safeParse(value);
          return decoded.success ? { success: true, data: decoded.data } : { success: false };
        },
      },
    },
    prefix: (revision) => `task/sdk/${revision}/`,
  },
  loader: () => { throw new Error('Code Mode requires workerd'); },
  sdkBucket: (env) => env.BUCKET,
  sandboxes: (env) => env.SANDBOXES,
  reportSandboxReleaseFailure,
};

/** The smallest task: it prepares a turn from an SDK commit and offers only reading and its sandbox. */
class TestAttemptAgent extends AttemptAgent<TestEnv> {
  protected override readonly task = {
    storagePrefix: 'test', work: 'task', answerNow: 'Answer with what you have.', conversationTokens: 100_000,
  };
  protected override readonly delivery = delivery;

  protected override readonly effectRunner = clock.runner;

  prepare(fixed: AgentSettings = settings): Promise<boolean> {
    return this.runAgentEffect(Effect.gen({ self: this }, function* () {
      const sdk = yield* portStep(() => this.seedTrustedFiles(fixed.sdkRevision));
      yield* this.storeTurnSettings(fixed);
      return yield* this.prepareSandbox(sdk, (write) => write('/workspace/task/INPUT.md', '# Input'));
    }));
  }

  reportSubmission(submission: ThinkSubmissionInspection): void {
    this.onSubmissionStatus(submission);
  }

  async beginConversation(fixed: AgentSettings = settings): Promise<void> {
    this.openConversationBudget(fixed);
  }

  release(): Promise<void> {
    return this.runAgentEffect(this.releaseAttempt());
  }

  override getTools() {
    return { [AGENT_COMMAND_TOOL]: this.commandTool('Runs bash in the attempt sandbox.') };
  }

  protected override toolOffered(name: string): boolean {
    return name === 'read' || name === 'exec' || name === AGENT_COMMAND_TOOL;
  }

  protected override systemPrompt(instructions: string): string {
    return `The task's own frame.\n\n${instructions}`;
  }

  protected override toolRefusal(toolName: string): string {
    return `The Test Agent cannot use ${toolName}`;
  }
}

const sdkObjects = {
  'MANIFEST.json': JSON.stringify(manifest),
  'AGENTS.md': '# Published instructions',
  'docs/rules.md': '# Rules',
};

function attemptAgent(bucket = memorySdkBucket(sdkPrefix, sdkObjects), sandbox = fakeAgentSandbox()) {
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = new TestAttemptAgent({} as never, { DAOYUAN_ENVIRONMENT: 'preview', BUCKET: bucket, SANDBOXES: namespace });
  return { agent, ...memoryAttemptAgentState(agent, attemptId), sandbox, namespace };
}

it('copies the published commit\'s trusted files, fixes the settings and starts the attempt\'s sandbox', async () => {
  const { agent, files, stored, sandbox, namespace } = attemptAgent();
  files.set('/workspace/trusted/docs/old.md', 'stale');

  await expect(agent.prepare()).resolves.toBe(true);
  expect(Object.fromEntries(files)).toEqual({
    '/workspace/trusted/AGENTS.md': '# Published instructions',
    '/workspace/trusted/docs/rules.md': '# Rules',
  });
  expect(stored.get('test:settings')).toEqual(settings);
  expect(namespace.getByName).toHaveBeenCalledExactlyOnceWith(`${attemptId}/agent`);
  expect(sandbox.startCheckout).toHaveBeenCalledExactlyOnceWith({
    attemptId,
    revision: sdkRevision,
    archiveKey: `${sdkPrefix}sdk.tar.gz`,
    allow: ['registry.npmjs.org'],
  });
  expect(sandbox.writeMaterial).toHaveBeenCalledExactlyOnceWith('/workspace/task/INPUT.md', '# Input');
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledOnce();
});

it('reports an environment without containers, and sets nothing up in it', async () => {
  const { agent, sandbox } = attemptAgent(undefined, fakeAgentSandbox(false));
  await expect(agent.prepare()).resolves.toBe(false);
  expect(sandbox.writeMaterial).not.toHaveBeenCalled();
  expect(sandbox.bootstrapCheckout).not.toHaveBeenCalled();
});

it('keeps the setup failure when discarding an incomplete sandbox also fails', async () => {
  const { agent, sandbox } = attemptAgent();
  const setup = new Error('Bootstrap failed');
  const cleanup = new Error('Sandbox unreachable');
  sandbox.bootstrapCheckout.mockRejectedValueOnce(setup);
  sandbox.release.mockRejectedValueOnce(cleanup);

  await expect(agent.prepare()).rejects.toBe(setup);
  expect(reportSandboxReleaseFailure).toHaveBeenCalledExactlyOnceWith(cleanup, attemptId);
});

it('refuses to prepare without a complete SDK publication', async () => {
  const incomplete = attemptAgent(memorySdkBucket(sdkPrefix, { 'MANIFEST.json': JSON.stringify(manifest), 'AGENTS.md': '# Agent' }));
  await expect(incomplete.agent.prepare()).rejects.toThrow('docs/rules.md');
  expect(incomplete.sandbox.startCheckout).not.toHaveBeenCalled();
  await expect(attemptAgent(memorySdkBucket(sdkPrefix, {})).agent.prepare()).rejects.toThrow('not available');
  const oversized = attemptAgent(memorySdkBucket(sdkPrefix, { ...sdkObjects, 'AGENTS.md': 'x'.repeat(64 * 1024 + 1) }));
  await expect(oversized.agent.prepare()).rejects.toThrow('too large');
});

it('runs a command in the attempt sandbox and returns its result as data', async () => {
  const { agent, sandbox, namespace } = attemptAgent();
  const run = agent.getTools().run_command;
  const command = { command: 'node scripts/scan.mjs /workspace/task/INPUT.md' };
  await expect((run.execute as (input: unknown) => Promise<unknown>)(command))
    .resolves.toEqual({ kind: 'exited', exitCode: 0, output: 'done', truncated: false });
  expect(namespace.getByName).toHaveBeenCalledWith(`${attemptId}/agent`);
  expect(sandbox.runCommand).toHaveBeenCalledExactlyOnceWith(command);
});

it('selects the prepared model before the turn, even after the object restarts', async () => {
  const first = attemptAgent();
  await first.agent.prepare({ ...settings, model: 'openai/reviewer' });
  const reset = attemptAgent();
  for (const [key, value] of first.stored) reset.stored.set(key, value);

  expect(reset.agent.getModel()).toBe('openai/reviewer');
});

it('refuses model selection and turn setup without a prepared task', async () => {
  const { agent } = attemptAgent();
  expect(() => agent.getModel()).toThrow(Error);
  await expect(agent.beforeTurn({ tools: {} } as never)).rejects.toBeInstanceOf(Error);
});

it('preserves the provider failure and its turn span at the Think boundary', async () => {
  const { agent } = attemptAgent();
  await agent.prepare();
  const failure = new TypeError('Provider unavailable');
  mocks.model.mockRejectedValueOnce(failure);

  await expect(agent.beforeTurn({ tools: {} } as never)).rejects.toBe(failure);
  expect(readFailureSpans(failure)).toContain('attempt-agent.prepare-turn');
});

it('stops preparing a cancelled Think turn before opening the provider', async () => {
  const { agent, sandbox } = attemptAgent();
  await agent.prepare();
  const controller = new AbortController();
  const reason = new DOMException('Turn cancelled', 'AbortError');
  sandbox.runCommand.mockImplementationOnce(async () => {
    controller.abort(reason);
    return { kind: 'exited', exitCode: 0, output: '', truncated: false };
  });

  await expect(agent.beforeTurn({ tools: {}, abortSignal: controller.signal } as never)).rejects.toBe(reason);
  expect(mocks.model).not.toHaveBeenCalled();
});

it('runs a turn with the fixed settings, the published instructions and only the offered tools', async () => {
  const { agent, sandbox } = attemptAgent();
  const model = { modelId: 'openai/gpt-5.5' };
  mocks.model.mockResolvedValue({ model, providerOptions: {} });

  await agent.prepare();
  const tools = Object.fromEntries(['read', 'write', 'run_command', 'run_skill_script'].map((name) => [name, {}]));
  await expect(agent.beforeTurn({ tools } as never)).resolves.toEqual({
    model,
    system: 'The task\'s own frame.\n\n# Published instructions',
    activeTools: ['read', 'run_command'],
    maxSteps: 120,
    maxRetries: 2,
    telemetry: { functionId: 'TestAttemptAgent' },
    providerOptions: {},
  });
  expect(mocks.model).toHaveBeenCalledExactlyOnceWith(expect.anything(), delivery.model, settings, { attemptId });
  expect(sandbox.runCommand).toHaveBeenCalledOnce();
  expect(agent.beforeToolCall({ toolName: 'write' } as never)).toEqual({
    action: 'block',
    reason: 'The Test Agent cannot use write',
  });
  expect(agent.beforeToolCall({ toolName: 'run_command' } as never)).toBeUndefined();
});

const stepMessages = [{ role: 'user', content: 'Do the task.' }];
const answerNow = {
  activeTools: ['think_final_answer'],
  toolChoice: 'required',
  messages: [...stepMessages, { role: 'user', content: 'Answer with what you have.' }],
};

async function codeModeTurn(tools: Record<string, unknown> = { exec: {} }) {
  const { agent } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.prepare();
  await agent.beginConversation();
  const begin = (requestId: string) => agent.beforeTurn({ requestId, tools } as never);
  await begin('current');
  return {
    begin,
    step: (stepNumber: number) => agent.beforeStep({ stepNumber, messages: stepMessages } as never),
    call: (stepNumber: number, requestId = 'current', abortSignal?: AbortSignal) => agent.beforeToolCall({
      toolName: 'exec', stepNumber, requestId, abortSignal,
    } as never),
  };
}

it('allows multiple Code Mode calls during the same authorized step', async () => {
  const { step, call } = await codeModeTurn();
  step(0);
  expect(call(0, 'previous')).toMatchObject({ action: 'block' });
  expect(call(0)).toBeUndefined();
  expect(call(0)).toBeUndefined();
  step(1);
  expect(call(0)).toMatchObject({ action: 'block' });
  expect(call(1)).toBeUndefined();
});

it('requires a new step before the next turn can run Code Mode', async () => {
  const { begin, step, call } = await codeModeTurn();
  step(0);
  await begin('next');
  expect(call(0, 'next')).toMatchObject({ action: 'block' });
  step(0);
  expect(call(0, 'next')).toBeUndefined();
});

it('refuses Code Mode once a step must answer, including a late call from a previous step', async () => {
  const { step, call } = await codeModeTurn();
  step(0);
  expect(step(settings.maxSteps - 1)).toEqual(answerNow);
  expect(call(0)).toMatchObject({ action: 'block' });
  expect(call(settings.maxSteps - 1)).toMatchObject({ action: 'block' });
});

it('refuses a call when the turn did not offer exec', async () => {
  const { step, call } = await codeModeTurn({ read: {} });
  step(0);
  expect(call(0)).toMatchObject({ action: 'block' });
});

it('blocks Code Mode after the caller cancels the request', async () => {
  const { step, call } = await codeModeTurn();
  step(0);
  expect(call(0, 'current', AbortSignal.abort())).toMatchObject({ action: 'block' });
});

it('keeps the answer reserve if the model spent the rest of its time generating code', async () => {
  const { step, call } = await codeModeTurn();
  step(0);
  await clock.advance('479 seconds');
  expect(call(0)).toBeUndefined();
  await clock.advance('1 second');
  expect(call(0)).toMatchObject({ action: 'block' });
});

it('uses the same clock for turn setup and synchronous steps without a running submission', async () => {
  const { agent } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.prepare();
  await agent.beforeTurn({ tools: {} } as never);

  const step = { stepNumber: 0, messages: stepMessages } as never;
  expect(agent.beforeStep(step)).toBeUndefined();
  await clock.advance('8 minutes');
  expect(agent.beforeStep(step)).toEqual(answerNow);
});

it('answers on the last step of its budget and tells that step why', async () => {
  const { agent, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  submissions.push({ status: 'running', createdAt: now });
  await agent.prepare();
  await agent.beforeTurn({ tools: {} } as never);

  expect(agent.beforeStep({ stepNumber: 118, messages: stepMessages } as never)).toBeUndefined();
  expect(agent.beforeStep({ stepNumber: 119, messages: stepMessages } as never)).toEqual(answerNow);
});

it.each([
  ['before its answer reserve', 7, undefined],
  ['once only its answer reserve of the wait is left', 8, answerNow],
])('answers by its Workflow\'s wait: a step %s', async (_, minutesSinceSubmission, expected) => {
  const { agent, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  // The 10-minute wait began when the Workflow submitted the turn, before this possibly recovered turn started.
  submissions.push({ status: 'running', createdAt: now - minutesSinceSubmission * 60_000 });
  await agent.prepare();
  await agent.beforeTurn({ tools: {} } as never);

  expect(agent.beforeStep({ stepNumber: 3, messages: stepMessages } as never)).toEqual(expected);
});

/** Runs model requests as Think does: each step starts in `beforeStep` and reports its usage when it finishes. */
function runSteps(agent: TestAttemptAgent, count: number, usage = { inputTokens: 100, outputTokens: 1 }) {
  for (let step = 0; step < count; step += 1) {
    agent.beforeStep({ stepNumber: step, messages: stepMessages } as never);
    agent.onStepEnd({ usage } as never);
  }
}

function observeTurns() {
  const records: unknown[] = [];
  const spy = vi.spyOn(console, 'info').mockImplementation((line: string) => { records.push(JSON.parse(line)); });
  onTestFinished(() => spy.mockRestore());
  return records;
}

it('preserves lost starts across recovery and isolates the next submission from the first', async () => {
  const records = observeTurns();
  const first = attemptAgent();
  await first.agent.beginConversation();
  const running = { status: 'running', submissionId: 'first', createdAt: now } as const;
  first.agent.reportSubmission(running);
  runSteps(first.agent, 1);
  first.agent.beforeStep({ stepNumber: 1, messages: stepMessages } as never);
  const reset = attemptAgent();
  for (const [key, value] of first.stored) reset.stored.set(key, value);
  reset.agent.reportSubmission(running);
  runSteps(reset.agent, 1);
  reset.agent.reportSubmission({ ...running, status: 'error', error: 'private provider details' });
  const correction = { ...running, submissionId: 'second' };
  reset.agent.reportSubmission(correction);
  runSteps(reset.agent, 1, { inputTokens: 12, outputTokens: 3 });
  reset.agent.reportSubmission({ ...correction, status: 'completed' });
  expect(records).toMatchObject([
    { event: 'agent.turn', submissionId: 'first', status: 'error',
      usage: { startedSteps: 3, completedSteps: 2, inputTokens: 200, outputTokens: 2 } },
    { submissionId: 'second', status: 'completed',
      usage: { startedSteps: 1, completedSteps: 1, inputTokens: 12, outputTokens: 3 } },
  ]);
  expect(JSON.stringify(records)).not.toContain('private provider details');
});

it('keeps charged starts when the provider totals become unreadable during a correction', async () => {
  const records = observeTurns();
  const { agent, stored } = attemptAgent();
  await agent.beginConversation();
  runSteps(agent, 2);
  const running = { submissionId: 'correction', status: 'running', createdAt: now } as const;
  agent.reportSubmission(running);
  runSteps(agent, 1);
  stored.set('test:usage', { invalid: true });
  agent.reportSubmission({ ...running, status: 'completed' });
  expect(records).toMatchObject([{
    usage: { startedSteps: 1, completedSteps: null, inputTokens: null, outputTokens: null },
  }]);
});

async function startMeasuredTurn(inputTokens: number) {
  const { agent, submissions, stored } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.prepare();
  await agent.beginConversation();
  runSteps(agent, 1, { inputTokens, outputTokens: 10 });
  const running = { submissionId: 'forced', status: 'running', createdAt: now } as const;
  submissions.push(running);
  agent.reportSubmission(running);
  await agent.beforeTurn({ requestId: 'current', tools: { exec: {} } } as never);
  return { agent, stored, running };
}

it.each([
  ['steps', settings.maxSteps - 1, 0, 0],
  ['time', 0, 8, 0],
  ['tokens', 0, 0, 35_000],
] as const)('counts the %s decision even if the forced request never completes', async (reason, stepNumber, minutes, inputTokens) => {
  const records = observeTurns();
  const { agent, running } = await startMeasuredTurn(inputTokens);
  await clock.advance(minutes * 60_000);
  expect(agent.beforeStep({ stepNumber, messages: stepMessages } as never)).toEqual(answerNow);
  expect(agent.beforeToolCall({ toolName: 'exec', requestId: 'current', stepNumber } as never)).toMatchObject({ action: 'block' });
  agent.reportSubmission({ ...running, status: 'aborted' });
  expect(records).toMatchObject([{
    forced: { steps: 0, time: 0, tokens: 0, unreadable: 0, [reason]: 1 },
    usage: { startedSteps: 1, completedSteps: 0, inputTokens: 0, outputTokens: 0 },
  }]);
});

it('still charges and forces the last step when only the diagnostic write fails', async () => {
  const { agent, stored } = await startMeasuredTurn(0);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  onTestFinished(() => warn.mockRestore());
  const save = stored.set.bind(stored);
  vi.spyOn(stored, 'set').mockImplementation((key, value) => {
    if (key === 'test:turn-usage-v1') throw new Error('private diagnostic failure');
    return save(key, value);
  });
  expect(agent.beforeStep({ stepNumber: settings.maxSteps - 1, messages: stepMessages } as never)).toEqual(answerNow);
  expect(await agent.readConversationBudget()).toMatchObject({ spentSteps: 2 });
  expect(warn).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    event: 'agent.turn_measurement_failed', attemptId, submissionId: 'forced', reason: 'steps',
  }));
});

it('leaves pre-deployment usage unknown when only the terminal status arrives', async () => {
  const records = observeTurns();
  const { agent } = attemptAgent();
  await agent.beginConversation();
  runSteps(agent, 2);
  agent.reportSubmission({ status: 'completed', createdAt: now, submissionId: 'legacy' });
  expect(records).toMatchObject([{ usage: null, forced: null }]);
});

it('gives a conversation twice the per-turn steps and its task\'s tokens, counted from when it opens and kept across a cleared conversation', async () => {
  const { agent } = attemptAgent();
  await agent.prepare();
  runSteps(agent, 30);
  await expect(agent.readConversationBudget()).resolves.toBeNull();

  await agent.beginConversation();
  runSteps(agent, 25, { inputTokens: 1_000, outputTokens: 10 });
  await expect(agent.readConversationBudget()).resolves.toEqual({
    modelSteps: 240, spentSteps: 25, tokens: 100_000, spentTokens: 25_250, requestTokens: 1_000,
  });
  await agent.beginConversation();
  await expect(agent.readConversationBudget()).resolves.toMatchObject({ spentSteps: 0, spentTokens: 0 });
});

it('gives a turn only the steps its conversation has left', async () => {
  const { agent, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  submissions.push({ status: 'running', createdAt: now });
  await agent.prepare();
  await agent.beginConversation();
  runSteps(agent, 200);

  await expect(agent.beforeTurn({ tools: {} } as never)).resolves.toMatchObject({ maxSteps: 40 });
  expect(agent.beforeStep({ stepNumber: 38, messages: stepMessages } as never)).toBeUndefined();
  expect(agent.beforeStep({ stepNumber: 39, messages: stepMessages } as never)).toEqual(answerNow);
});

it.each([
  ['a direct Anthropic key', { id: 'anthropic', access: 'anthropic', baseUrl: null, apiKeySecret: 'TEST_AGENT_KEY_ANTHROPIC', gateway: null }],
  ['a direct OpenAI-compatible relay', { id: 'relay', access: 'openai-compatible', baseUrl: 'https://relay.example/v1', apiKeySecret: 'TEST_AGENT_KEY_RELAY', gateway: null }],
  ['AI Gateway', settings.provider],
] as const)('answers once its conversation has one step left, whatever the turn\'s own step, through %s', async (_, provider) => {
  const fixed: AgentSettings = { ...settings, provider };
  const { agent, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  submissions.push({ status: 'running', createdAt: now });
  await agent.prepare(fixed);
  await agent.beginConversation(fixed);
  runSteps(agent, 238);
  await expect(agent.beforeTurn({ tools: {} } as never)).resolves.toMatchObject({ maxSteps: 2 });
  expect(agent.beforeStep({ stepNumber: 0, messages: stepMessages } as never)).toBeUndefined();
  // A continuation of a lost reply may count its steps from zero again.
  expect(agent.beforeStep({ stepNumber: 0, messages: stepMessages } as never)).toEqual(answerNow);
});

it('answers once another request as large as its largest would not fit the conversation\'s tokens', async () => {
  const { agent, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  submissions.push({ status: 'running', createdAt: now });
  await agent.prepare();
  await agent.beginConversation();
  runSteps(agent, 2, { inputTokens: 30_000, outputTokens: 500 });
  await agent.beforeTurn({ tools: {} } as never);

  // 61,000 spent: this request and one more of 30,000 would pass 100,000.
  expect(agent.beforeStep({ stepNumber: 0, messages: stepMessages } as never)).toEqual(answerNow);
});

it('counts a request whose reply was lost, which reports no usage, as a step', async () => {
  const { agent } = attemptAgent();
  await agent.prepare();
  await agent.beginConversation();
  for (let step = 0; step < 3; step += 1) agent.beforeStep({ stepNumber: step, messages: stepMessages } as never);
  await expect(agent.readConversationBudget()).resolves.toMatchObject({ spentSteps: 3, spentTokens: 0 });
});

it('treats a budget record it cannot read as spent: its turn gets one step, which answers', async () => {
  const { agent, stored, submissions } = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  submissions.push({ status: 'running', createdAt: now });
  await agent.prepare();
  stored.set('test:conversation-budget', { modelSteps: 'many' });

  await expect(agent.readConversationBudget()).resolves.toEqual({ unreadable: true });
  await expect(agent.beforeTurn({ tools: {} } as never)).resolves.toMatchObject({ maxSteps: 1 });
  expect(agent.beforeStep({ stepNumber: 0, messages: stepMessages } as never)).toEqual(answerNow);
});

it('ends a restarted conversation once its rounds leave the persisted budget spent, across an object reset', async () => {
  const small: AgentSettings = { ...settings, maxSteps: 3 };
  const first = attemptAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await first.agent.prepare(small);
  await first.agent.beginConversation(small);
  // After the restart the object is reset and reads the budget record its storage kept.
  const reset = attemptAgent();
  let agent = first.agent;
  const lost = Object.assign(new Error(AGENT_TURN_UNRECOVERED_MESSAGE), { name: 'ThinkPromptError' });
  const turns: number[] = [];
  /** One turn as Think runs it: steps until the hooks force the answer, then the round's outcome. */
  const turn = async (outcome: 'lost' | 'answer') => {
    const submission = { status: 'running' as const, createdAt: now };
    (agent === first.agent ? first : reset).submissions.splice(0, Infinity, submission);
    const maxSteps = (await agent.beforeTurn({ tools: {} } as never)).maxSteps ?? 0;
    let steps = 0;
    for (let step = 0; step < maxSteps; step += 1) {
      steps += 1;
      const forced = agent.beforeStep({ stepNumber: step, messages: stepMessages } as never);
      agent.onStepEnd({ usage: { inputTokens: 100, outputTokens: 1 } } as never);
      if (forced !== undefined) break;
    }
    turns.push(steps);
    if (outcome === 'lost') throw lost;
    return { value: 1 };
  };
  const outcomes: ('lost' | 'answer')[] = ['lost', 'answer'];
  const step: AgentConversationStep = {
    turn: (stepName) => ({ executionId: 'test', stepName }),
    do: async (_name, callback) => callback(),
    prompt: async (_name, { output }) => output.parse(await turn(outcomes.shift() ?? 'answer')),
  };
  const ended = runAgentConversation(step, {
    name: 'task',
    prompt: 'Do the task.',
    output: z.object({ value: z.number() }),
    timeoutMinutes: 10,
    gate: async () => ({ returned: ['Still wrong.'], failure: 'rejected' }),
    clearConversation: async () => {
      for (const [key, value] of first.stored) reset.stored.set(key, value);
      await reset.agent.prepare(small);
      agent = reset.agent;
    },
    readBudget: () => agent.readConversationBudget(),
  });

  await expect(ended).rejects.toBeInstanceOf(AgentBudgetExhaustedError);
  // Three steps before the lost reply, then the three the six-step budget left; no correction ran.
  expect(turns).toEqual([3, 3]);
});

it('records messages and tool content for session replay', () => {
  expect(attemptAgent().agent).toMatchObject({ storeMessages: true, storeTools: true });
});

it('releases its sandbox, then destroys itself on its own alarm, once', async () => {
  const { agent, sandbox } = attemptAgent();
  const schedule = vi.fn(async () => ({}));
  Object.defineProperty(agent, 'schedule', { value: schedule });
  await agent.release();
  expect(sandbox.release).toHaveBeenCalledOnce();
  // Destroying aborts the object, which fails this call if the alarm fires before it returns.
  expect(schedule).toHaveBeenCalledExactlyOnceWith(5, 'destroy', undefined, { idempotent: true });
  expect(reportSandboxReleaseFailure).not.toHaveBeenCalled();
});

it('reports a sandbox it cannot release and still destroys itself', async () => {
  const sandbox = fakeAgentSandbox();
  const failure = new Error('unreachable');
  sandbox.release.mockRejectedValueOnce(failure);
  const { agent } = attemptAgent(undefined, sandbox);
  const schedule = vi.fn(async () => ({}));
  Object.defineProperty(agent, 'schedule', { value: schedule });
  await expect(agent.release()).resolves.toBeUndefined();
  expect(reportSandboxReleaseFailure).toHaveBeenCalledExactlyOnceWith(failure, attemptId);
  expect(schedule).toHaveBeenCalledOnce();
});

it('continues a reply lost to its connection, and leaves any other failure to the Workflow', () => {
  const { agent } = attemptAgent();
  expect(agent.chatRecovery).toEqual({ maxAttempts: 3, terminalMessage: AGENT_TURN_UNRECOVERED_MESSAGE });
  expect(agent.classifyChatError('WorkBuddy: connection lost mid-reply (ECONNRESET: closed)')).toBe('transient');
  expect(agent.classifyChatError(new Error('Incorrect API key provided'))).toBe('unknown');
  // A rate limit the AI SDK already retried is not retried again on the conversation's steps.
  expect(agent.classifyChatError(Object.assign(new Error('Too Many Requests'), { statusCode: 429 }))).toBe('unknown');
});
