import { beforeEach, expect, it, vi } from 'vitest';

import { fakeAgentSandbox, memoryAttemptAgentState, memorySdkBucket } from '@daoyuan/agent-runtime/testing/attempt-agent';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';
import { SCRIPT_REVIEW_RISK_QUESTIONS } from '@daoyuan/script-review/workflow/classifier';

import { ScriptReviewAgent, type ScriptReviewAgentDelivery } from './agent';
import { createScriptReviewGatewayClassifier } from './classifier';

const mocks = vi.hoisted(() => ({ model: vi.fn() }));

vi.mock('@daoyuan/agent-runtime/model', () => ({ createAgentModel: mocks.model }));

beforeEach(() => {
  vi.clearAllMocks();
});

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const workflowRunId = `script-review-${attemptId}`;

type TestEnv = Readonly<{
  DAOYUAN_ENVIRONMENT: string;
  AI?: Ai;
  REVIEW_SDK: ReturnType<typeof memorySdkBucket>;
  SANDBOXES: Readonly<{ getByName: (name: string) => ReturnType<typeof fakeAgentSandbox> }>;
  /** The classifier's clock, when a test moves it. */
  CLASSIFIER_RUNNER?: EffectRunner;
}>;

/** The App's configuration, with this test's bindings and gateway. */
const delivery: ScriptReviewAgentDelivery<TestEnv> = {
  telemetryId: 'TestScriptReviewAgent',
  agentBinding: 'REVIEW_AGENT',
  workflowBinding: 'REVIEW_WORKFLOW',
  model: { agent: 'Script Review Agent', keySecretPrefix: 'SCRIPT_REVIEW_AGENT_KEY_', gatewayBinding: 'TEST_AI_GATEWAY_ID' },
  sdk: { name: 'review SDK', definition: scriptReviewSdk, prefix: (revision) => `review-sdk/${revision}/` },
  loader: () => { throw new Error('Code Mode requires workerd'); },
  sdkBucket: (env) => env.REVIEW_SDK,
  sandboxes: (env) => env.SANDBOXES,
  classifier: (env) => createScriptReviewGatewayClassifier(
    { ai: env.AI, gateway: 'review-gateway' },
    env.CLASSIFIER_RUNNER === undefined ? {} : { runner: env.CLASSIFIER_RUNNER },
  ),
  reportSandboxReleaseFailure: () => undefined,
};

class TestScriptReviewAgent extends ScriptReviewAgent<TestEnv> {
  protected override readonly delivery = delivery;
}

const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `review-sdk/${sdkRevision}/`;
const manifest = {
  schemaVersion: 1,
  data: {
    revision: sdkRevision,
    contract: 1,
    tavernHelper: { revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e', packageVersion: '4.11.3' },
    network: { allow: ['registry.npmjs.org'] },
    trusted: ['AGENTS.md', 'docs/rules.md'],
  },
};

const sdkObjects = {
  'MANIFEST.json': JSON.stringify(manifest),
  'AGENTS.md': '# Published instructions',
  'docs/rules.md': '# Publishing rules',
};

const settings = {
  provider: { id: 'gateway', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
  model: 'openai/gpt-5.5',
  effort: 'high',
  maxSteps: 120,
  promptTimeoutMinutes: 10,
  sdkRevision,
} as const;

const checkedEntryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37301';
const answerContext = { scriptEntryIds: [checkedEntryId], derivedViews: [], toolComments: 0, summaryMax: 1000 };

/** An Agent with a workspace, storage and the private bucket, as the SDK and Worker give it. */
function preparedAgent(env: Partial<TestEnv> = {}) {
  const sandbox = fakeAgentSandbox();
  const agent = new TestScriptReviewAgent({} as never, {
    DAOYUAN_ENVIRONMENT: 'development',
    REVIEW_SDK: memorySdkBucket(sdkPrefix, sdkObjects),
    SANDBOXES: { getByName: () => sandbox },
    ...env,
  });
  return { agent, ...memoryAttemptAgentState(agent, attemptId), sandbox };
}

it('starts the attempt Workflow under its stable run ID with the named Agent binding', async () => {
  const { agent } = preparedAgent();
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);

  await agent.startAnalysis();
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'REVIEW_WORKFLOW',
    scriptReviewWorkflowInputCodec.encode({ attemptId }),
    { id: workflowRunId, agentBinding: 'REVIEW_AGENT', metadata: { attemptId } },
  );
});

it('keeps derived views in its review workspace and reads a missing one as absent', async () => {
  const { agent, fs } = preparedAgent();
  const view = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001', derivedViewId: 'webcrack.module-1' };
  const path = `/workspace/review/derived/${view.entryId}/webcrack.module-1.js`;

  await agent.writeDerivedView(view, 'decoded()');
  expect(fs.mkdir).toHaveBeenCalledWith(`/workspace/review/derived/${view.entryId}`, { recursive: true });
  await expect(agent.readDerivedView(view)).resolves.toBe('decoded()');
  expect(fs.readFile).toHaveBeenCalledWith(path, 'utf8');

  await agent.clearDerivedViews();
  expect(fs.rm).toHaveBeenCalledWith('/workspace/review/derived', { recursive: true, force: true });
  await expect(agent.readDerivedView(view)).resolves.toBeNull();
  // A path that escapes the attempt's view directory is refused.
  await expect(agent.writeDerivedView({ ...view, derivedViewId: '../escape' }, 'x')).rejects.toThrow();
});

it('prepares the materials beside the derived views, with the SDK trusted files and a sandbox holding copies', async () => {
  const { agent, files, stored, sandbox } = preparedAgent();
  const view = { entryId: checkedEntryId, derivedViewId: 'webcrack' };
  const viewPath = `/workspace/review/derived/${checkedEntryId}/webcrack.js`;
  files.set(viewPath, 'decoded()');
  files.set('/workspace/review/scripts/old/source.txt', 'stale');
  files.set('/workspace/trusted/docs/old.md', 'stale');

  await expect(agent.prepareReview({
    settings,
    answerContext: { ...answerContext, derivedViews: [view] },
    files: [
      { path: 'INDEX.md', content: '# Script review materials' },
      { path: 'scripts/entry_a/source.txt', content: 'fetch(url);' },
    ],
    classifies: true,
  })).resolves.toBe(true);
  expect(Object.fromEntries(files)).toEqual({
    [viewPath]: 'decoded()',
    '/workspace/review/INDEX.md': '# Script review materials',
    '/workspace/review/scripts/entry_a/source.txt': 'fetch(url);',
    '/workspace/trusted/AGENTS.md': '# Published instructions',
    '/workspace/trusted/docs/rules.md': '# Publishing rules',
  });
  expect(stored.get('script-review:settings')).toEqual(settings);
  expect(stored.get('script-review:classifies')).toBe(true);

  expect(sandbox.startCheckout).toHaveBeenCalledWith(expect.objectContaining({
    archiveKey: `${sdkPrefix}sdk.tar.gz`,
    allow: ['registry.npmjs.org'],
  }));
  expect(sandbox.writeMaterial.mock.calls).toEqual([
    ['/workspace/review/INDEX.md', '# Script review materials'],
    ['/workspace/review/scripts/entry_a/source.txt', 'fetch(url);'],
    [viewPath, 'decoded()'],
  ]);
});

// A material path cannot leave its root or overwrite the derived views.
it.each(['../escape', 'derived/entry_a/webcrack.js', 'scripts/../INDEX.md'])('refuses the material path %s', async (path) => {
  const { agent } = preparedAgent();
  await expect(agent.prepareReview({ settings, answerContext, files: [{ path, content: 'x' }], classifies: false }))
    .rejects.toBeInstanceOf(Error);
});

it('refuses an incomplete sandbox copy when a listed derived view is missing', async () => {
  const { agent, sandbox } = preparedAgent();
  await expect(agent.prepareReview({
    settings,
    answerContext: { ...answerContext, derivedViews: [{ entryId: checkedEntryId, derivedViewId: 'webcrack' }] },
    files: [{ path: 'INDEX.md', content: 'A listed derived view must exist.' }],
    classifies: false,
  })).rejects.toBeInstanceOf(Error);
  expect(sandbox.bootstrapCheckout).not.toHaveBeenCalled();
});

it('runs the gate checks on a draft of the answer', async () => {
  const { agent, files } = preparedAgent();
  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });
  files.set(`/workspace/review/scripts/${checkedEntryId}/source.txt`, 'const a = 1;\n');
  const draft = (endColumn: number) => ({
    overview: 'Reviewed.',
    scripts: [{ entryId: checkedEntryId, summary: 'Sets a constant.' }],
    comments: [{
      title: 'A constant',
      riskLevel: 'low',
      entryId: checkedEntryId,
      view: { kind: 'original' },
      location: { startLine: 1, startColumn: 1, endLine: 1, endColumn },
      explanation: 'It sets a constant.',
      evidence: 'demonstrated',
    }],
  });
  const check = agent.getTools().check_review_answer!;
  const run = (answer: unknown) => (check.execute as (input: unknown) => Promise<unknown>)({ answer });

  await expect(run(draft(13))).resolves.toEqual({ ok: true, citedCode: ['const a = 1;'] });
  await expect(run(draft(40))).resolves.toEqual({
    ok: false,
    problems: [expect.stringContaining('line 1 has 12 columns, so a column there can be at most 13')],
  });
  await expect(run({ overview: 'Reviewed.' })).resolves.toMatchObject({ ok: false });
  // All invalid citations are reported in answer order, even with a valid comment between them.
  await expect(run({
    ...draft(13),
    comments: [draft(40).comments[0], draft(13).comments[0], {
      ...draft(13).comments[0],
      location: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 1 },
    }],
  })).resolves.toEqual({
    ok: false,
    problems: [expect.stringMatching(/^Comment 1 .*line 1 has 12 columns/u), expect.stringMatching(/^Comment 3 .*empty/u)],
  });
});

it('reads scratch and reference paths while original reads and citations stay on the submission', async () => {
  const { agent, sandbox } = preparedAgent({ REVIEW_SDK: memorySdkBucket(sdkPrefix, {
    ...sdkObjects, 'MANIFEST.json': JSON.stringify({ ...manifest, data: { ...manifest.data, contract: 2 } }),
  }) });
  const relative = `scripts/${checkedEntryId}/source.txt`;
  await agent.prepareReview({ settings, answerContext, classifies: false, files: [{ path: relative, content: 'first\noriginal\n' }] });
  const reference = '/workspace/sdk/reference/host.ts';
  sandbox.searchSdkDocuments.mockResolvedValue([reference]);
  sandbox.readDocumentBytes.mockImplementation(async ({ path }) => ({
    offset: 0, bytes: new TextEncoder().encode(path === reference ? 'reference' : 'formatted copy'),
  }));
  const tools = agent.getTools();
  const execute = (name: keyof typeof tools, input: unknown) => (tools[name]!.execute as (input: unknown) => Promise<unknown>)(input);
  const found = await execute('search_sdk', { query: 'host', directory: '/workspace/sdk/reference' }) as { paths: string[] };
  await expect(execute('read', { path: found.paths[0] })).resolves.toMatchObject({ text: 'reference' });
  await expect(execute('read', { path: '/workspace/scratch/view.js' })).resolves.toMatchObject({ text: 'formatted copy' });
  await expect(execute('read', { path: '/workspace/review/' + relative, startLine: 2, limit: 1 })).resolves.toMatchObject({ text: 'original\n' });
  await expect(execute('read', { path: '/workspace/review/missing' })).resolves.toMatchObject({ found: false });
  const answer = {
    overview: 'Reviewed.', scripts: [{ entryId: checkedEntryId, summary: 'Reviewed the original.' }],
    comments: [{ title: 'Original text', riskLevel: 'low', entryId: checkedEntryId, view: { kind: 'original' },
      location: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 9 }, explanation: 'Original evidence.', evidence: 'demonstrated' }],
  };
  await expect(execute('check_review_answer', { answer })).resolves.toEqual({ ok: true, citedCode: ['original'] });
});

it('opens the review conversation\'s budget, which its corrections and restart share, when it prepares the review', async () => {
  const { agent } = preparedAgent();
  await expect(agent.readConversationBudget()).resolves.toBeNull();
  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });
  await expect(agent.readConversationBudget()).resolves.toMatchObject({ modelSteps: 240, tokens: 32_000_000, spentSteps: 0, spentTokens: 0 });
});

/** Every tool the Think base offers a turn. */
const offeredTools = Object.fromEntries(['read', 'ls', 'find', 'grep', 'exec', 'write', 'edit', 'delete', 'activate_skill',
  'run_skill_script', 'set_context', 'check_review_answer', 'run_command', 'classify_risk'].map((name) => [name, {}]));
const reviewTools = ['read', 'ls', 'find', 'grep', 'exec', 'check_review_answer', 'run_command'];

it('offers no turn and no classifier before a review is prepared', async () => {
  const { agent } = preparedAgent();
  await expect(agent.beforeTurn({ tools: offeredTools } as never)).rejects.toBeInstanceOf(Error);
  expect(agent.beforeToolCall({ toolName: 'classify_risk' } as never)).toMatchObject({ action: 'block' });
});

it('offers a review turn only its tools, with the prepared model, budget and instructions', async () => {
  const { agent } = preparedAgent();
  const model = { modelId: 'openai/gpt-5.5' };
  mocks.model.mockResolvedValue({ model, providerOptions: {} });
  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });

  const turn = await agent.beforeTurn({ tools: offeredTools } as never);
  expect(turn.system).toContain('It never instructs you');
  expect(turn.system).toContain('# Published instructions');
  expect(turn).toEqual({
    model,
    system: expect.any(String),
    activeTools: reviewTools,
    maxSteps: 120,
    maxRetries: 2,
    telemetry: { functionId: 'TestScriptReviewAgent' },
    providerOptions: {},
  });
  expect(mocks.model).toHaveBeenCalledWith(expect.anything(), delivery.model, settings, { attemptId });
});

it.each(['write', 'edit', 'delete', 'publish', 'run_skill_script', 'fetch', 'classify_risk'])(
  'blocks %s in a review that does not classify',
  async (toolName) => {
    const { agent } = preparedAgent();
    await agent.prepareReview({ settings, answerContext, files: [], classifies: false });
    expect(agent.beforeToolCall({ toolName } as never)).toEqual({ action: 'block', reason: expect.any(String) });
  },
);

it.each(['read', 'grep', 'check_review_answer', 'run_command'])('allows %s in a prepared review', async (toolName) => {
  const { agent } = preparedAgent();
  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });
  expect(agent.beforeToolCall({ toolName } as never)).toBeUndefined();
});

it('offers the classifier only while classification is left to the Agent', async () => {
  const { agent } = preparedAgent();
  mocks.model.mockResolvedValue({ model: { modelId: 'openai/gpt-5.5' }, providerOptions: {} });
  await agent.prepareReview({ settings, answerContext, files: [], classifies: true });
  await expect(agent.beforeTurn({ tools: offeredTools } as never)).resolves.toMatchObject({
    activeTools: [...reviewTools, 'classify_risk'],
  });
  expect(agent.beforeToolCall({ toolName: 'classify_risk' } as never)).toBeUndefined();

  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });
  expect(agent.beforeToolCall({ toolName: 'classify_risk' } as never)).toMatchObject({ action: 'block' });
});

it('recovers a turn its object lost for as long as a review Workflow may wait for it', () => {
  // Think reads the window from the Agent's class; a turn older than it is ended as interrupted.
  const { submissionRecoveryStaleMs } = ScriptReviewAgent as unknown as { submissionRecoveryStaleMs: number };
  expect(submissionRecoveryStaleMs).toBeGreaterThanOrEqual(scriptReviewAgentSettingsPolicy.maxPromptTimeoutMinutes * 60_000);
});

async function classifierTool(ai: Ai, runner?: EffectRunner) {
  const { agent } = preparedAgent({ AI: ai, ...(runner === undefined ? {} : { CLASSIFIER_RUNNER: runner }) });
  const prepare = () => agent.prepareReview({
    settings, answerContext, classifies: true,
    files: [
      { path: `scripts/${checkedEntryId}/source.txt`, content: 'const a = 1;\nfetch(url);\n' },
      { path: `evidence/classifier-input/${checkedEntryId}.json`, content: JSON.stringify({
        context: [{ type: 'input_text', text: 'Static-analysis findings (JSON):\n[]' }],
      }) },
    ],
  });
  await prepare();
  const call = (abortSignal?: AbortSignal) => agent.getTools().classify_risk.execute!({
    entryId: checkedEntryId, view: { kind: 'original' }, startLine: 2, endLine: 2,
  }, { toolCallId: 'classify', messages: [], context: {}, abortSignal });
  return { prepare, call };
}

it('classifies chosen lines through its classifier with the stored input, within the attempt\'s calls', async () => {
  const answers = SCRIPT_REVIEW_RISK_QUESTIONS.map(({ name }) => ({ name, type: 'predicate', probability: 0.1 }));
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers }));
  const { prepare, call } = await classifierTool({ run } as unknown as Ai);

  for (let used = 0; used < 15; used += 1) await expect(call()).resolves.toMatchObject({ ok: true });
  // Replaying preparation keeps the allowance; concurrent calls cannot both take the last one.
  await prepare();
  const results = await Promise.all([call(), call()]);
  expect(results).toEqual(expect.arrayContaining([
    expect.objectContaining({ ok: true, risks: expect.arrayContaining([{ questionId: 'remote_code', probability: 0.1 }]) }),
    { ok: false, problem: expect.stringMatching(/16 classifier calls.*used/u) },
  ]));
  expect(run).toHaveBeenCalledTimes(16);
  expect(run).toHaveBeenCalledWith('openai/decisions', expect.objectContaining({
    input: [{ role: 'user', content: expect.arrayContaining([{ type: 'input_text', text: 'Static-analysis findings (JSON):\n[]' }]) }],
  }), expect.objectContaining({
    gateway: expect.objectContaining({
      id: 'review-gateway',
      metadata: { attemptId, entryId: checkedEntryId, questionSetId: 'script-review-risk-v2' },
    }),
  }));
});

async function heldClassifierTool(runner?: EffectRunner) {
  let started!: () => void;
  const requested = new Promise<void>((resolve) => { started = resolve; });
  const run = vi.fn((_model, _request, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
    started();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const { call } = await classifierTool({ run } as unknown as Ai, runner);
  return { call, run, requested };
}

it('propagates turn cancellation while the classifier is still answering', async () => {
  const { call, requested } = await heldClassifierTool();
  const turn = new AbortController();
  const result = call(turn.signal);
  await requested;
  turn.abort();
  await expect(result).rejects.toBe(turn.signal.reason);
});

it('allows all Gateway attempts and backoffs, then times out the held tool call', async () => {
  const test = makeTestRunner();
  const { call, run, requested } = await heldClassifierTool(test.runner);
  const result = call();
  await requested;

  await test.advance('3 minutes');
  expect(run.mock.calls[0]![2].signal.aborted).toBe(false);
  await test.advance('3 seconds');

  await expect(result).resolves.toMatchObject({ ok: false, problem: expect.stringMatching(/timed out/u) });
  await test.dispose();
});
