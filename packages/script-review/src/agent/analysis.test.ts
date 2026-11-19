import { beforeEach, expect, it, vi } from 'vitest';
import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import { z } from 'zod';

import { NO_AGENT_MODEL_USAGE } from '@daoyuan/agent-runtime/usage';
import type { ScriptReviewAgentRuntime } from '@daoyuan/script-review/workflow/agent-stage';
import type { ScriptReviewStepPolicy, ScriptReviewWorkflowStep } from '@daoyuan/script-review/workflow/analysis';
import { SCRIPT_REVIEW_MODELS } from '@daoyuan/script-review/workflow/classifier';
import { SCRIPT_REVIEW_TOOLS, type ScriptReviewDerivedViewStore } from '@daoyuan/script-review/workflow/sandbox';

import { createScriptReviewAgentAnalysis, type ScriptReviewAgentAnalysisRuntime } from './analysis';

const mocks = vi.hoisted(() => ({
  analyse: vi.fn(),
  core: vi.fn(),
  toolStages: vi.fn(),
  classification: vi.fn(),
  agentStage: vi.fn(),
}));

vi.mock('@daoyuan/script-review/workflow/analysis', () => ({
  createScriptReviewAnalysis: (options: unknown) => {
    mocks.core(options);
    return mocks.analyse;
  },
}));
vi.mock('@daoyuan/script-review/workflow/tool-stages', () => ({
  createScriptReviewToolStages: (options: unknown) => {
    mocks.toolStages(options);
    return {};
  },
}));
vi.mock('@daoyuan/script-review/workflow/classification-stage', () => ({
  createScriptReviewClassificationStage: (options: unknown) => {
    mocks.classification(options);
    return {};
  },
}));
vi.mock('@daoyuan/script-review/workflow/agent-stage', () => ({
  createScriptReviewAgentStage: (options: unknown) => {
    mocks.agentStage(options);
    return {};
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const run = { payload: { schemaVersion: 1, data: { attemptId } }, workflowRunId: `script-review-${attemptId}` };
const policy: ScriptReviewStepPolicy = {
  retries: { limit: 2, delay: '10 seconds', backoff: 'exponential' },
  timeout: '1 minute',
};

/** Behaves as the runtime's RPC step does: its methods can be called, but not bound. */
function createStep() {
  const step = {
    do: vi.fn(async (_name: string, _config: unknown, callback: () => Promise<unknown>) => callback()),
    prompt: vi.fn(async () => ({ reviewed: true })),
  };
  Object.defineProperty(step.do, 'bind', {
    value: () => {
      throw new TypeError('The RPC receiver does not implement the method "bind".');
    },
  });
  return step;
}

function createRuntime() {
  const agent = {
    clearDerivedViews: vi.fn(async () => undefined),
    writeDerivedView: vi.fn(async () => undefined),
    readDerivedView: vi.fn(async () => 'deobfuscated()'),
    prepareReview: vi.fn(async () => true),
    clearMessages: vi.fn(async () => undefined),
    readModelUsage: vi.fn(async () => NO_AGENT_MODEL_USAGE),
    releaseReview: vi.fn(async () => undefined),
  };
  const settings = {
    readSettings: vi.fn(async () => ({ agent: null, providers: [] })),
    credentialAvailable: vi.fn(async () => true),
    readSdkManifest: vi.fn(async () => null),
  };
  const runtime = {
    persistence: {} as never,
    runTransaction: vi.fn() as never,
    reportStore: {} as never,
    openSandbox: vi.fn() as never,
    classifier: { decide: vi.fn() },
    settings,
    agent,
  } satisfies ScriptReviewAgentAnalysisRuntime<unknown>;
  return { runtime, agent, settings };
}

it('hands the durable input, its run ID and the Workflow step to the analysis core', async () => {
  const outcome = { attemptId, status: 'failed' };
  const output = z.object({ reviewed: z.boolean() });
  mocks.analyse.mockImplementation(async (_run: unknown, step: ScriptReviewWorkflowStep) => {
    await expect(step.do('start analysis', policy, async () => 'started')).resolves.toBe('started');
    await expect(step.prompt('review', { prompt: 'Review the scripts', output, timeout: '30 minutes' }))
      .resolves.toEqual({ reviewed: true });
    return outcome;
  });
  const step = createStep();

  await expect(createScriptReviewAgentAnalysis(createRuntime().runtime)(run, step as unknown as ThinkWorkflowStep))
    .resolves.toBe(outcome);
  expect(mocks.analyse).toHaveBeenCalledExactlyOnceWith(run, expect.anything());
  expect(step.do).toHaveBeenCalledExactlyOnceWith('start analysis', policy, expect.any(Function));
  expect(step.prompt).toHaveBeenCalledExactlyOnceWith('review', { prompt: 'Review the scripts', output, timeout: '30 minutes' });
});

it('runs concurrent steps on the runtime step at once, as the classification pool issues them', async () => {
  let inFlight = 0;
  let peak = 0;
  mocks.analyse.mockImplementation(async (_run: unknown, step: ScriptReviewWorkflowStep) => {
    const classify = (index: number) => step.do(`classify risk ${index}`, policy, async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return index;
    });
    await expect(Promise.all([0, 1, 2, 3].map(classify))).resolves.toEqual([0, 1, 2, 3]);
    return { attemptId, status: 'completed' };
  });
  const step = createStep();

  await createScriptReviewAgentAnalysis(createRuntime().runtime)(run, step as unknown as ThinkWorkflowStep);
  expect(peak).toBe(4);
  expect(step.do).toHaveBeenCalledTimes(4);
});

it('records the configured tools and models, and releases the attempt\'s Agent', async () => {
  const { runtime, agent } = createRuntime();
  createScriptReviewAgentAnalysis(runtime);
  const options = mocks.core.mock.calls[0]![0] as Readonly<{ releaseAgent: () => Promise<void> }>;
  expect(options).toMatchObject({
    configuration: { tools: [...SCRIPT_REVIEW_TOOLS], models: [...SCRIPT_REVIEW_MODELS], references: [] },
    persistence: runtime.persistence,
    reportStore: runtime.reportStore,
  });
  await options.releaseAgent();
  expect(agent.releaseReview).toHaveBeenCalledOnce();
});

it('runs the tool stages in the App\'s Sandboxes and keeps their derived views in the attempt Agent', async () => {
  const { runtime, agent } = createRuntime();
  createScriptReviewAgentAnalysis(runtime);
  const tools = mocks.toolStages.mock.calls[0]![0] as Readonly<{ openSandbox: unknown; derivedViews: ScriptReviewDerivedViewStore }>;
  expect(tools.openSandbox).toBe(runtime.openSandbox);
  const view = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001', derivedViewId: 'webcrack' };
  await tools.derivedViews.clear();
  await tools.derivedViews.write(view, 'deobfuscated()');
  await expect(tools.derivedViews.read(view)).resolves.toBe('deobfuscated()');
  expect(agent.clearDerivedViews).toHaveBeenCalledOnce();
  expect(agent.writeDerivedView).toHaveBeenCalledExactlyOnceWith(view, 'deobfuscated()');
  expect(agent.readDerivedView).toHaveBeenCalledExactlyOnceWith(view);
  // The Agent review reads the same views.
  expect((mocks.agentStage.mock.calls[0]![0] as { derivedViews: unknown }).derivedViews).toBe(tools.derivedViews);
  expect(mocks.classification).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ classifier: runtime.classifier }));
});

it('reviews with the App\'s settings and prepares and clears the review turn in the attempt Agent', async () => {
  const { runtime, agent, settings } = createRuntime();
  createScriptReviewAgentAnalysis(runtime);
  const review = (mocks.agentStage.mock.calls[0]![0] as { runtime: ScriptReviewAgentRuntime }).runtime;
  await review.readSettings();
  await review.credentialAvailable({ id: 'anthropic', access: 'anthropic', baseUrl: null, apiKeySecret: null, gateway: null });
  await review.readSdkManifest('f'.repeat(40));
  expect(settings.readSettings).toHaveBeenCalledOnce();
  expect(settings.credentialAvailable).toHaveBeenCalledOnce();
  expect(settings.readSdkManifest).toHaveBeenCalledExactlyOnceWith('f'.repeat(40));

  const input = { settings: {} as never, answerContext: {} as never, files: [{ path: 'INDEX.md', content: '# Materials' }], classifies: false };
  await expect(review.prepare(input)).resolves.toBe(true);
  expect(agent.prepareReview).toHaveBeenCalledExactlyOnceWith(input);
  await review.clearTurn();
  expect(agent.clearMessages).toHaveBeenCalledOnce();
});
