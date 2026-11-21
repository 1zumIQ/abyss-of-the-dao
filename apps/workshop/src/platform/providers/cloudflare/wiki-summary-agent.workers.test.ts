import { readFile } from 'node:fs/promises';

import { parse as parseJsonc } from 'jsonc-parser';
import { beforeEach, expect, it, vi } from 'vitest';

import { fakeAgentSandbox, memoryAttemptAgentState, memorySdkBucket } from '@daoyuan/agent-runtime/testing/attempt-agent';
import { wikiGenerationWorkflowInputCodec } from '@daoyuan/wiki-authoring/agent/generation';

import { WorkshopWikiSummaryAgent } from './wiki-summary-agent';

const mocks = vi.hoisted(() => ({ model: vi.fn(), report: vi.fn() }));

vi.mock('@daoyuan/agent-runtime/model', () => ({ createAgentModel: mocks.model }));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  reportWorkshopFailure: mocks.report,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const runId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const lane = `${runId}-0`;
const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `wiki/sdk/${sdkRevision}/`;
const settings = {
  provider: { id: 'direct', access: 'anthropic', baseUrl: null, apiKeySecret: 'WIKI_AGENT_KEY_DIRECT', gateway: null },
  model: 'writer',
  effort: null,
  maxSteps: 200,
  promptTimeoutMinutes: 25,
  sdkRevision,
} as const;

/** The lane's Agent with this Worker's bindings. */
function workerAgent() {
  const sandbox = fakeAgentSandbox();
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = new WorkshopWikiSummaryAgent({} as never, {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PRIVATE_OBJECTS: memorySdkBucket(sdkPrefix, {
      'MANIFEST.json': JSON.stringify({
        schemaVersion: 1,
        data: { contract: 2, network: { allow: [] }, revision: sdkRevision, trusted: ['AGENTS.md', 'references/builtin/index.json'] },
      }),
      'AGENTS.md': '# Writing rules',
      'references/builtin/index.json': JSON.stringify({ versions: [] }),
    }),
    WORKSHOP_SCRIPT_REVIEW_SANDBOX: namespace,
  } as never);
  const state = memoryAttemptAgentState(agent, lane);
  state.stored.set('wiki-summary:settings', settings);
  return { agent, ...state, sandbox, namespace };
}

it('starts the lane Workflow through this Worker\'s bindings', async () => {
  const { agent } = workerAgent();
  const workflowRunId = `wiki-generation-${lane}`;
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);
  const input = {
    runId, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId: runId, version: '1.2.0', actorProfileId: null, groups: [[runId]], rewrite: false,
  };

  await agent.startGeneration(input, settings, workflowRunId);
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WORKSHOP_WIKI_GENERATION_WORKFLOW',
    wikiGenerationWorkflowInputCodec.encode(input),
    expect.objectContaining({ id: workflowRunId, agentBinding: 'WORKSHOP_WIKI_SUMMARY_AGENT' }),
  );
});

it('prepares from the Wiki SDK in the private bucket, in a Sandbox of Script Review\'s namespace', async () => {
  const { agent, sandbox, namespace } = workerAgent();
  await expect(agent.prepareGeneration({ files: [], context: {} as never })).resolves.toBe(true);
  expect(namespace.getByName).toHaveBeenCalledWith(`${lane}/agent`);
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

it('reaches its model with the Wiki key secrets and gateways, and names itself in traces', async () => {
  const workers = await workerNames();
  const { agent } = workerAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.prepareGeneration({ files: [], context: {} as never });

  await expect(agent.beforeTurn({ tools: {} } as never)).resolves.toMatchObject({
    telemetry: { functionId: 'WorkshopWikiSummaryAgent' },
  });
  expect(mocks.model).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    {
      agent: 'WikiSummaryAgent',
      keySecretPrefix: 'WIKI_AGENT_KEY_',
      gateways: {
        production: `${workers.production}-wiki`,
        preview: `${workers.preview}-wiki`,
        development: `${workers.development}-wiki`,
      },
    },
    settings,
    { attemptId: lane },
  );
});

it('reports a sandbox it cannot release as Wiki generation\'s', async () => {
  const { agent, sandbox } = workerAgent();
  const failure = new Error('unreachable');
  sandbox.release.mockRejectedValueOnce(failure);
  Object.defineProperty(agent, 'schedule', { value: vi.fn(async () => ({})) });

  await agent.releaseGeneration();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'release_wiki_summary_agent_sandbox',
    actionId: lane,
    errorProjection: { kind: 'WikiGenerationSandboxError', phase: 'agent' },
  });
});
