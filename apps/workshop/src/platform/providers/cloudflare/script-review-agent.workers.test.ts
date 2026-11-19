import { readFile } from 'node:fs/promises';

import { parse as parseJsonc } from 'jsonc-parser';
import { beforeEach, expect, it, vi } from 'vitest';

import { fakeAgentSandbox, memoryAttemptAgentState, memorySdkBucket } from '@daoyuan/agent-runtime/testing/attempt-agent';
import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { SCRIPT_REVIEW_RISK_QUESTIONS } from '@daoyuan/script-review/workflow/classifier';

import { WorkshopScriptReviewAgent } from './script-review-agent';

const mocks = vi.hoisted(() => ({ model: vi.fn(), report: vi.fn() }));

vi.mock('@daoyuan/agent-runtime/model', () => ({ createAgentModel: mocks.model }));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  reportWorkshopFailure: mocks.report,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `script-review/references/${sdkRevision}/`;
const manifest = {
  schemaVersion: 1,
  data: {
    revision: sdkRevision,
    contract: 1,
    tavernHelper: { revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e', packageVersion: '4.11.3' },
    network: { allow: ['registry.npmjs.org'] },
    trusted: ['AGENTS.md'],
  },
};
const settings = {
  provider: { id: 'gateway', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
  model: 'openai/gpt-5.5',
  effort: 'high',
  maxSteps: 120,
  promptTimeoutMinutes: 10,
  sdkRevision,
} as const;
const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37301';
const answerContext = { scriptEntryIds: [entryId], derivedViews: [], toolComments: 0, summaryMax: 1000 };

/** The attempt's Agent with this Worker's bindings. */
function workerAgent(env: object = {}) {
  const sandbox = fakeAgentSandbox();
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = new WorkshopScriptReviewAgent({} as never, {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PRIVATE_OBJECTS: memorySdkBucket(sdkPrefix, {
      'MANIFEST.json': JSON.stringify(manifest),
      'AGENTS.md': '# Published instructions',
    }),
    WORKSHOP_SCRIPT_REVIEW_SANDBOX: namespace,
    ...env,
  } as never);
  return { agent, ...memoryAttemptAgentState(agent, attemptId), sandbox, namespace };
}

it('starts the analysis Workflow through this Worker\'s bindings', async () => {
  const { agent } = workerAgent();
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(`script-review-${attemptId}`);

  await agent.startAnalysis();
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
    scriptReviewWorkflowInputCodec.encode({ attemptId }),
    { id: `script-review-${attemptId}`, agentBinding: 'WORKSHOP_SCRIPT_REVIEW_AGENT', metadata: { attemptId } },
  );
});

it('prepares from the review SDK in the private bucket, in the attempt\'s Script Review Sandbox', async () => {
  const { agent, sandbox, namespace } = workerAgent();
  await expect(agent.prepareReview({ settings, answerContext, files: [], classifies: false })).resolves.toBe(true);
  expect(namespace.getByName).toHaveBeenCalledWith(`${attemptId}/agent`);
  expect(sandbox.startCheckout).toHaveBeenCalledWith(expect.objectContaining({ archiveKey: `${sdkPrefix}sdk.tar.gz` }));
});

/**
 * Each environment's Workshop Worker as `wrangler.jsonc` names it. Its AI
 * Gateways are `<worker>-wiki` and `<worker>-script-review`: `daoyuan wiki
 * status` reads the gateways by these IDs.
 */
async function workerNames(): Promise<Record<'production' | 'preview' | 'development', string>> {
  const wrangler = parseJsonc(await readFile(new URL('../../../../wrangler.jsonc', import.meta.url), 'utf8')) as {
    name: string;
    env: Record<'production' | 'preview', { name: string }>;
  };
  return { production: wrangler.env.production.name, preview: wrangler.env.preview.name, development: wrangler.name };
}

it('reaches its model with Script Review\'s key secrets and gateways, and names itself in traces', async () => {
  const workers = await workerNames();
  const { agent } = workerAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.prepareReview({ settings, answerContext, files: [], classifies: false });

  await expect(agent.beforeTurn({ tools: {} } as never)).resolves.toMatchObject({
    telemetry: { functionId: 'WorkshopScriptReviewAgent' },
  });
  expect(mocks.model).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    {
      agent: 'Script Review Agent',
      keySecretPrefix: 'SCRIPT_REVIEW_AGENT_KEY_',
      gateways: {
        production: `${workers.production}-script-review`,
        preview: `${workers.preview}-script-review`,
        development: `${workers.development}-script-review`,
      },
    },
    settings,
    { attemptId },
  );
});

it('classifies through this environment\'s Script Review AI Gateway', async () => {
  const answers = SCRIPT_REVIEW_RISK_QUESTIONS.map(({ name }) => ({ name, type: 'predicate', probability: 0.1 }));
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers }));
  const { agent } = workerAgent({ AI: { run } });
  await agent.prepareReview({
    settings,
    answerContext,
    classifies: true,
    files: [
      { path: `scripts/${entryId}/source.txt`, content: 'fetch(url);\n' },
      { path: `evidence/classifier-input/${entryId}.json`, content: JSON.stringify({ context: [] }) },
    ],
  });

  await expect((agent.getTools().classify_risk!.execute as (input: unknown) => Promise<unknown>)({
    entryId, view: { kind: 'original' }, startLine: 1, endLine: 1,
  })).resolves.toMatchObject({ ok: true });
  expect(run).toHaveBeenCalledExactlyOnceWith('openai/decisions', expect.anything(), {
    gateway: expect.objectContaining({ id: 'daoyuan-workshop-preview-script-review' }),
  });
});

it('reports a sandbox it cannot release as Script Review\'s', async () => {
  const { agent, sandbox } = workerAgent();
  const failure = new Error('unreachable');
  sandbox.release.mockRejectedValueOnce(failure);
  Object.defineProperty(agent, 'schedule', { value: vi.fn(async () => ({})) });

  await agent.releaseReview();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'release_script_review_agent_sandbox',
    actionId: attemptId,
    errorProjection: { kind: 'ScriptReviewSandboxError', phase: 'agent' },
  });
});
