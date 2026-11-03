import { beforeEach, expect, it, vi } from 'vitest';
import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import { z } from 'zod';

import type {
  ScriptReviewStepPolicy,
  ScriptReviewWorkflowStep,
} from '@daoyuan/script-review/workflow/analysis';
import {
  WorkshopScriptReviewWorkflow,
} from '@/platform/providers/cloudflare/workflows/script-review';
import type { createWorkshopScriptReviewAnalysis } from '@/platform/script-review/analysis';

type ScriptReviewRuntime = Parameters<typeof createWorkshopScriptReviewAnalysis>[0];

const mocks = vi.hoisted(() => ({
  analyse: vi.fn(),
  runtime: vi.fn(),
  register: vi.fn(),
  report: vi.fn(),
}));

vi.mock('@/platform/script-review/analysis', () => ({
  createWorkshopScriptReviewAnalysis: (runtime: unknown) => {
    mocks.runtime(runtime);
    return mocks.analyse;
  },
}));
vi.mock('@/platform/providers/cloudflare/observability', () => ({
  registerWorkshopObservability: mocks.register,
}));
vi.mock('@daoyuan/workshop-observability/server', () => ({
  reportWorkshopFailure: mocks.report,
}));

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const event = {
  payload: { schemaVersion: 1, data: { attemptId } },
  timestamp: new Date('2026-10-29T00:00:00.000Z'),
  instanceId: `script-review-${attemptId}`,
  workflowName: 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
};
const policy: ScriptReviewStepPolicy = {
  retries: { limit: 2, delay: '10 seconds', backoff: 'exponential' },
  timeout: '1 minute',
};

/** Behaves as the runtime's RPC step does: its methods can be called, but not bound. */
function createStep() {
  const step = {
    do: vi.fn(async (_name: string, _config: unknown, callback: () => Promise<unknown>) => callback()),
    prompt: vi.fn(async () => ({ reviewed: true })),
    sleep: vi.fn(async () => undefined),
  };
  Object.defineProperty(step.do, 'bind', {
    value: () => {
      throw new TypeError('The RPC receiver does not implement the method "bind".');
    },
  });
  return step;
}

function createWorkflow(env: unknown = {}) {
  return new WorkshopScriptReviewWorkflow({} as never, env as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('declares its own run, which the Agents SDK wraps with the Agent context', () => {
  expect(Object.hasOwn(WorkshopScriptReviewWorkflow.prototype, 'run')).toBe(true);
});

it('hands the durable input, its run ID and the Workflow step to the analysis core', async () => {
  const outcome = { attemptId, status: 'failed' };
  const output = z.object({ reviewed: z.boolean() });
  mocks.analyse.mockImplementation(async (_run: unknown, step: ScriptReviewWorkflowStep) => {
    await expect(step.do('start analysis', policy, async () => 'started')).resolves.toBe('started');
    await expect(step.prompt('review', { prompt: 'Review the scripts', output, timeout: '30 minutes' }))
      .resolves.toEqual({ reviewed: true });
    await step.sleep('wait for retry 1', '30 seconds');
    return outcome;
  });
  const step = createStep();

  await expect(createWorkflow().run(event, step as unknown as ThinkWorkflowStep)).resolves.toBe(outcome);
  expect(mocks.register).toHaveBeenCalledOnce();
  expect(mocks.analyse).toHaveBeenCalledExactlyOnceWith(
    { payload: event.payload, workflowRunId: event.instanceId },
    expect.anything(),
  );
  expect(step.do).toHaveBeenCalledExactlyOnceWith('start analysis', policy, expect.any(Function));
  expect(step.prompt).toHaveBeenCalledExactlyOnceWith(
    'review',
    { prompt: 'Review the scripts', output, timeout: '30 minutes' },
  );
  expect(step.sleep).toHaveBeenCalledExactlyOnceWith('wait for retry 1', '30 seconds');
  expect(mocks.report).not.toHaveBeenCalled();
});

it('reports a run that ends with its attempt unsettled and rethrows it', async () => {
  const failure = new Error('Workshop database unavailable');
  mocks.analyse.mockRejectedValue(failure);

  await expect(createWorkflow().run(event, createStep() as unknown as ThinkWorkflowStep))
    .rejects.toBe(failure);
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'run_script_review_workflow',
    executionId: event.instanceId,
    actionId: attemptId,
  });
});

it('runs each stage in its own Sandbox and keeps derived views in the attempt Agent', async () => {
  const sandbox = { run: vi.fn(async () => ({ kind: 'timed_out' })), release: vi.fn(async () => undefined) };
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = {
    clearDerivedViews: vi.fn(async () => undefined),
    writeDerivedView: vi.fn(async () => undefined),
    readDerivedView: vi.fn(async () => 'deobfuscated()'),
  };
  const workflow = createWorkflow({ WORKSHOP_SCRIPT_REVIEW_SANDBOX: namespace });
  // The SDK supplies the attempt's Agent stub once the Agent started the run.
  Object.defineProperty(workflow, 'agent', { value: agent });
  mocks.analyse.mockResolvedValue({ attemptId, status: 'failed' });

  await workflow.run(event, createStep() as unknown as ThinkWorkflowStep);
  const runtime = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
  const input = { attemptId, submissionId: attemptId, snapshotHash: 'b'.repeat(64), scriptEntryIds: [] };
  const opened = runtime.openSandbox(input, 'deobfuscation');
  await expect(opened.run({ operation: 'deobfuscate', code: 'x' }, 1_000)).resolves.toEqual({ kind: 'timed_out' });
  await opened.release();
  expect(namespace.getByName).toHaveBeenCalledExactlyOnceWith(`${attemptId}/deobfuscation`);
  expect(sandbox.release).toHaveBeenCalledOnce();

  const view = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001', derivedViewId: 'webcrack' };
  await runtime.derivedViews.clear();
  await runtime.derivedViews.write(view, 'deobfuscated()');
  await expect(runtime.derivedViews.read(view)).resolves.toBe('deobfuscated()');
  expect(agent.clearDerivedViews).toHaveBeenCalledOnce();
  expect(agent.writeDerivedView).toHaveBeenCalledExactlyOnceWith(view, 'deobfuscated()');
  expect(agent.readDerivedView).toHaveBeenCalledExactlyOnceWith(view);
});

it('classifies through the environment\'s own AI Gateway, and only with the AI binding', async () => {
  const body = { model: 'gpt-6-luna', answers: [] };
  const ai = { run: vi.fn(async () => body) };
  mocks.analyse.mockResolvedValue({ attemptId, status: 'failed' });
  const call = {
    model: 'openai/decisions',
    request: { input: [{ role: 'user', content: [] }], questions: [] },
    metadata: { attemptId, entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001', questionSetId: 'script-review-risk-v1' },
    timeoutMs: 60_000,
  } as unknown as Parameters<ScriptReviewRuntime['classifier']['decide']>[0];

  for (const [environment, gateway] of [
    ['preview', 'daoyuan-workshop-preview-script-review'],
    ['production', 'daoyuan-workshop-script-review'],
  ] as const) {
    ai.run.mockClear();
    mocks.runtime.mockClear();
    await createWorkflow({ AI: ai, DAOYUAN_ENVIRONMENT: environment })
      .run(event, createStep() as unknown as ThinkWorkflowStep);
    const runtime = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
    await expect(runtime.classifier.decide(call)).resolves.toEqual({ kind: 'answered', body });
    expect(ai.run).toHaveBeenCalledExactlyOnceWith('openai/decisions', call.request, {
      gateway: { id: gateway, metadata: call.metadata, requestTimeoutMs: 60_000, skipCache: true },
    });
  }

  mocks.runtime.mockClear();
  await createWorkflow({ DAOYUAN_ENVIRONMENT: 'development' })
    .run(event, createStep() as unknown as ThinkWorkflowStep);
  const local = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
  await expect(local.classifier.decide(call)).resolves.toEqual({ kind: 'unavailable' });
});

it('reviews with the operator settings, this Worker\'s credentials and the snapshot, then releases the Agent', async () => {
  const rows = { agent: null, providers: [] };
  const settings = { readAgentSettings: vi.fn(async () => rows) };
  const namespace = { getByName: vi.fn(() => settings) };
  const manifest = {
    schemaVersion: 1,
    data: {
      revision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
      contract: 1,
      tavernHelper: { revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e', packageVersion: '4.11.3' },
      network: { allow: ['registry.npmjs.org'] },
      trusted: ['AGENTS.md'],
    },
  };
  const bucket = { get: vi.fn(async () => ({ json: async () => manifest })) };
  const agent = { prepareReview: vi.fn(async () => undefined), releaseReview: vi.fn(async () => undefined) };
  const workflow = createWorkflow({
    WORKSHOP_SCRIPT_REVIEW_SETTINGS: namespace,
    WORKSHOP_PRIVATE_OBJECTS: bucket,
    SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC: 'sk-ant-test',
    WORKSHOP_DATABASE_URL: 'postgres://secret',
  });
  Object.defineProperty(workflow, 'agent', { value: agent });
  mocks.analyse.mockResolvedValue({ attemptId, status: 'failed' });

  await workflow.run(event, createStep() as unknown as ThinkWorkflowStep);
  const runtime = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
  await expect(runtime.agent.readSettings()).resolves.toBe(rows);
  expect(namespace.getByName).toHaveBeenCalledExactlyOnceWith('agent');
  const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
  await expect(runtime.agent.readSdkManifest(sdkRevision)).resolves.toEqual(manifest.data);
  expect(bucket.get).toHaveBeenCalledExactlyOnceWith(`script-review/references/${sdkRevision}/MANIFEST.json`);
  // Another commit's manifest, another contract or none leaves the SDK unavailable.
  await expect(runtime.agent.readSdkManifest('f'.repeat(40))).resolves.toBeNull();
  manifest.data.contract = 2;
  await expect(runtime.agent.readSdkManifest(sdkRevision)).resolves.toBeNull();
  bucket.get.mockResolvedValueOnce(null as never);
  await expect(runtime.agent.readSdkManifest(sdkRevision)).resolves.toBeNull();

  const provider = { id: 'anthropic', access: 'anthropic', baseUrl: null, gateway: null } as const;
  await expect(runtime.agent.credentialAvailable({ ...provider, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC' }))
    .resolves.toBe(true);
  await expect(runtime.agent.credentialAvailable({ ...provider, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_OPENAI' }))
    .resolves.toBe(false);
  // Only secrets under the Agent key prefix are ever read.
  await expect(runtime.agent.credentialAvailable({ ...provider, apiKeySecret: 'WORKSHOP_DATABASE_URL' }))
    .resolves.toBe(false);
  // AI Gateway needs the AI binding, which this environment lacks.
  await expect(runtime.agent.credentialAvailable({ ...provider, access: 'ai-gateway', apiKeySecret: null }))
    .resolves.toBe(false);

  const input = {
    settings: {} as never,
    answerContext: {} as never,
    files: [{ path: 'INDEX.md', content: '# Materials' }],
    classifies: false,
  };
  await runtime.agent.prepare(input);
  expect(agent.prepareReview).toHaveBeenCalledExactlyOnceWith(input);
  await runtime.releaseAgent();
  expect(agent.releaseReview).toHaveBeenCalledOnce();
});
