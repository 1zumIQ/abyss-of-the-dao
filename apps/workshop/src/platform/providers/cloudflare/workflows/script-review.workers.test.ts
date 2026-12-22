import { beforeEach, expect, it, vi } from 'vitest';
import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import { runPromise } from '@daoyuan/effect-kit/run';

import { classifyScriptReview, SCRIPT_REVIEW_RISK_QUESTIONS } from '@daoyuan/script-review/workflow/classifier';

import {
  WorkshopScriptReviewWorkflow,
  WorkshopScriptReviewWorkflowBase,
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
vi.mock('@/platform/providers/cloudflare/observability-server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/providers/cloudflare/observability-server')>(),
  registerWorkshopObservability: mocks.register,
}));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  reportWorkshopFailure: mocks.report,
}));

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const event = {
  payload: { schemaVersion: 1, data: { attemptId } },
  timestamp: new Date('2026-10-29T00:00:00.000Z'),
  instanceId: `script-review-${attemptId}`,
  workflowName: 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
};
function createStep() {
  return { do: vi.fn(), prompt: vi.fn() };
}

function createWorkflow(env: unknown = {}) {
  return new WorkshopScriptReviewWorkflowBase({} as never, env as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('declares its own run, which the Agents SDK wraps with the Agent context', () => {
  expect(Object.hasOwn(WorkshopScriptReviewWorkflow.prototype, 'run')).toBe(true);
});

it('hands the durable input, its run ID and the Workflow step to the analysis', async () => {
  const outcome = { attemptId, status: 'failed' };
  mocks.analyse.mockResolvedValue(outcome);
  const step = createStep();

  await expect(createWorkflow().run(event, step as unknown as ThinkWorkflowStep)).resolves.toBe(outcome);
  expect(mocks.analyse).toHaveBeenCalledExactlyOnceWith(
    { payload: event.payload, workflowRunId: event.instanceId },
    step,
  );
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
    terminal: true,
    actionId: attemptId,
    workItemId: attemptId,
  });
});

it('runs each stage in its own Script Review Sandbox, with the attempt\'s Agent', async () => {
  const sandbox = { run: vi.fn(async () => ({ kind: 'timed_out' })), release: vi.fn(async () => undefined) };
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = { prepareReview: vi.fn() };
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
  expect(runtime.agent).toBe(agent);
});

it('classifies through the environment\'s own AI Gateway', async () => {
  const ai = { run: vi.fn(async () => ({ model: 'gpt-6-luna', answers: [{ type: 'refusal', name: 'remote_code' }] })) };
  mocks.analyse.mockResolvedValue({ attemptId, status: 'failed' });

  await createWorkflow({ AI: ai, SCRIPT_REVIEW_AI_GATEWAY_ID: 'review-team-gateway' })
    .run(event, createStep() as unknown as ThinkWorkflowStep);
  const runtime = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
  await expect(runPromise(classifyScriptReview(runtime.classifier, {
    attemptId, entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001',
    request: { input: [{ role: 'user', content: [] }], questions: SCRIPT_REVIEW_RISK_QUESTIONS },
  }))).resolves.toMatchObject({ kind: 'refused' });
  expect(ai.run).toHaveBeenCalledExactlyOnceWith('openai/decisions', expect.anything(), expect.objectContaining({
    gateway: expect.objectContaining({ id: 'review-team-gateway' }),
  }));
});

it('reviews with the operator settings, this Worker\'s credentials and the published review SDK', async () => {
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
  const workflow = createWorkflow({
    WORKSHOP_SCRIPT_REVIEW_SETTINGS: namespace,
    WORKSHOP_PRIVATE_OBJECTS: bucket,
    SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC: 'sk-ant-test',
    WORKSHOP_DATABASE_URL: 'postgres://secret',
  });
  mocks.analyse.mockResolvedValue({ attemptId, status: 'failed' });

  await workflow.run(event, createStep() as unknown as ThinkWorkflowStep);
  const runtime = mocks.runtime.mock.calls[0]![0] as ScriptReviewRuntime;
  await expect(runtime.settings.readSettings()).resolves.toBe(rows);
  expect(namespace.getByName).toHaveBeenCalledExactlyOnceWith('agent');
  const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
  await expect(runtime.settings.readSdkManifest(sdkRevision)).resolves.toEqual(manifest.data);
  expect(bucket.get).toHaveBeenCalledExactlyOnceWith(`script-review/references/${sdkRevision}/MANIFEST.json`);
  // Another commit's manifest, an unsupported contract or none leaves the SDK unavailable.
  await expect(runtime.settings.readSdkManifest('f'.repeat(40))).resolves.toBeNull();
  manifest.data.contract = 9;
  await expect(runtime.settings.readSdkManifest(sdkRevision)).resolves.toBeNull();
  bucket.get.mockResolvedValueOnce(null as never);
  await expect(runtime.settings.readSdkManifest(sdkRevision)).resolves.toBeNull();

  const provider = { id: 'anthropic', access: 'anthropic', baseUrl: null, gateway: null } as const;
  await expect(runtime.settings.credentialAvailable({ ...provider, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC' }))
    .resolves.toBe(true);
  await expect(runtime.settings.credentialAvailable({ ...provider, apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_OPENAI' }))
    .resolves.toBe(false);
  // Only secrets under the Agent key prefix are ever read.
  await expect(runtime.settings.credentialAvailable({ ...provider, apiKeySecret: 'WORKSHOP_DATABASE_URL' }))
    .resolves.toBe(false);
  // AI Gateway needs the AI binding, which this environment lacks.
  await expect(runtime.settings.credentialAvailable({ ...provider, access: 'ai-gateway', apiKeySecret: null }))
    .resolves.toBe(false);
});
