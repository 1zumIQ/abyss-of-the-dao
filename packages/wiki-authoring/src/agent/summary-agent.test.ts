import { beforeEach, expect, it, vi } from 'vitest';

import { AGENT_DOCUMENT_PAGE_BYTES } from '@daoyuan/agent-runtime/sandbox';
import { fakeAgentSandbox, memoryAttemptAgentState, memorySdkBucket } from '@daoyuan/agent-runtime/testing/attempt-agent';

import { wikiGenerationWorkflowInputCodec } from './generation';
import { wikiSdk } from './sdk';
import { wikiSourceMaterials } from './source';
import { WikiSummaryAgent, type WikiSummaryAgentDelivery } from './summary-agent';

const mocks = vi.hoisted(() => ({ model: vi.fn() }));

vi.mock('@daoyuan/agent-runtime/model', () => ({ createAgentModel: mocks.model }));

beforeEach(() => {
  vi.clearAllMocks();
});

const runId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const lane = `${runId}-0`;
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac3720a';
const CHARACTER = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const LORE = '019b1022-8a8e-7a86-96e8-3d458ac37302';
const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `wiki-sdk/${sdkRevision}/`;
const referenceIndex = { versions: [{ version: 'v54', coreVersions: ['5.4.0'], characters: [42], lore: [] }] };
const manifest = {
  schemaVersion: 1,
  data: {
    contract: 2,
    network: { allow: [] },
    revision: sdkRevision,
    trusted: ['AGENTS.md', 'guides/writing.md', 'references/builtin/index.json'],
  },
};

const settings = {
  provider: { id: 'direct', access: 'anthropic', baseUrl: null, apiKeySecret: 'WIKI_AGENT_KEY_DIRECT', gateway: null },
  model: 'writer',
  effort: null,
  maxSteps: 200,
  promptTimeoutMinutes: 25,
  sdkRevision,
} as const;

const context = {
  packageId: 'dlc:daoyuan.pack',
  releaseId,
  version: '1.2.0',
  referenceVersion: 'v54',
  entries: [
    { entryId: CHARACTER, kind: 'character', name: '李青' },
    { entryId: LORE, kind: 'lore', name: '青云宗' },
  ],
} as const;

const files = wikiSourceMaterials({
  package: { id: 'dlc:daoyuan.pack', displayName: '青云录', summary: '东洲故事', tags: [], readme: null },
  version: '1.2.0',
  coreRange: '^5.4.0',
  entries: [
    { entryId: CHARACTER, kind: 'character', name: '李青', keys: ['李青'], text: '李青是青云宗弟子。' },
    { entryId: LORE, kind: 'lore', name: '青云宗', keys: [], text: '东洲第一宗门。' },
  ],
});

const sdkObjects = {
  'MANIFEST.json': JSON.stringify(manifest),
  'AGENTS.md': '# Writing rules',
  'guides/writing.md': '# Guide',
  'references/builtin/index.json': JSON.stringify(referenceIndex),
};

type TestEnv = Readonly<{
  DAOYUAN_ENVIRONMENT: string;
  WIKI_SDK: ReturnType<typeof memorySdkBucket>;
  SANDBOXES: Readonly<{ getByName: (name: string) => ReturnType<typeof fakeAgentSandbox> }>;
}>;

/** The App's configuration, with this test's bindings. */
const delivery: WikiSummaryAgentDelivery<TestEnv> = {
  telemetryId: 'TestWikiSummaryAgent',
  agentBinding: 'WIKI_AGENT',
  workflowBinding: 'WIKI_GENERATION_WORKFLOW',
  model: { agent: 'WikiSummaryAgent', keySecretPrefix: 'WIKI_AGENT_KEY_', gatewayBinding: 'TEST_AI_GATEWAY_ID' },
  sdk: { name: 'Wiki SDK', definition: wikiSdk, prefix: (revision) => `wiki-sdk/${revision}/` },
  loader: () => { throw new Error('Code Mode requires workerd'); },
  sdkBucket: (env) => env.WIKI_SDK,
  sandboxes: (env) => env.SANDBOXES,
  reportSandboxReleaseFailure: () => undefined,
};

class TestWikiSummaryAgent extends WikiSummaryAgent<TestEnv> {
  protected override readonly delivery = delivery;
}

/** An Agent with a workspace, storage and the private bucket, as the SDK and Worker give it. */
function laneAgent(bucket = memorySdkBucket(sdkPrefix, sdkObjects), sandbox = fakeAgentSandbox()) {
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = new TestWikiSummaryAgent({} as never, {
    DAOYUAN_ENVIRONMENT: 'development',
    WIKI_SDK: bucket,
    SANDBOXES: namespace,
  });
  const clearMessages = vi.fn(async () => undefined);
  Object.defineProperty(agent, 'clearMessages', { value: clearMessages });
  return { agent, ...memoryAttemptAgentState(agent, lane), sandbox, namespace, clearMessages };
}

async function preparedAgent(contract = 2) {
  const bucket = memorySdkBucket(sdkPrefix, {
    ...sdkObjects, 'MANIFEST.json': JSON.stringify({ ...manifest, data: { ...manifest.data, contract } }),
  });
  const subject = laneAgent(bucket);
  subject.stored.set('wiki-summary:settings', settings);
  await subject.agent.prepareGeneration({ files, context });
  await subject.agent.beginGroup([CHARACTER, LORE]);
  return subject;
}

function execute(agent: TestWikiSummaryAgent, tool: string, input: unknown): Promise<unknown> {
  const tools = agent.getTools() as Record<string, { execute?: unknown }>;
  return (tools[tool]!.execute as (input: unknown) => Promise<unknown>)(input);
}

it('fixes the run\'s settings and starts the lane Workflow under its stable run ID', async () => {
  const { agent } = laneAgent();
  const workflowRunId = `wiki-generation-${lane}`;
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);
  const input = {
    runId, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId, version: '1.2.0', actorProfileId: null, groups: [[CHARACTER, LORE]], rewrite: false,
  };

  await expect(agent.startGeneration(input, settings, workflowRunId)).resolves.toBe(workflowRunId);
  await expect(agent.readGenerationSettings()).resolves.toEqual(settings);
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WIKI_GENERATION_WORKFLOW',
    wikiGenerationWorkflowInputCodec.encode(input),
    {
      id: workflowRunId,
      agentBinding: 'WIKI_AGENT',
      metadata: { runId, lane: '0', packageId: 'dlc:daoyuan.pack' },
    },
  );
});

it('prepares the frozen source beside the SDK\'s trusted files and unpacks the SDK in the sandbox', async () => {
  const { agent, files: workspaceFiles, stored, sandbox, namespace } = laneAgent();
  await expect(agent.readGenerationSettings()).resolves.toBeNull();
  await expect(agent.prepareGeneration({ files, context })).rejects.toThrow('no settings');

  stored.set('wiki-summary:settings', settings);
  workspaceFiles.set('/workspace/source/entries/stale.md', 'stale');
  await expect(agent.prepareGeneration({ files, context })).resolves.toBe(true);
  expect([...workspaceFiles.keys()].sort()).toEqual([
    '/workspace/source/PACKAGE.md',
    '/workspace/source/entries.json',
    `/workspace/source/entries/${CHARACTER}.md`,
    `/workspace/source/entries/${LORE}.md`,
    '/workspace/trusted/AGENTS.md',
    '/workspace/trusted/guides/writing.md',
    '/workspace/trusted/references/builtin/index.json',
  ]);
  expect(stored.get('wiki-summary:context')).toEqual(context);
  expect(namespace.getByName).toHaveBeenCalledWith(`${lane}/agent`);
  expect(sandbox.startCheckout).toHaveBeenCalledExactlyOnceWith({
    attemptId: lane, revision: sdkRevision, archiveKey: `${sdkPrefix}sdk.tar.gz`, allow: [],
  });
  // The source tools read the workspace, so the sandbox holds no copy of the release.
  expect(sandbox.writeMaterial).not.toHaveBeenCalled();

  await expect(agent.prepareGeneration({ files: [{ path: '../escape', content: 'x' }], context })).rejects.toThrow();
  const unpublished = laneAgent(memorySdkBucket(sdkPrefix, {}));
  unpublished.stored.set('wiki-summary:settings', settings);
  await expect(unpublished.agent.prepareGeneration({ files, context })).rejects.toThrow('not available');
});

it('reuses a healthy checkout and restores the pinned SDK for a correction after it stops', async () => {
  const { agent, sandbox, stored, clearMessages } = await preparedAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.beforeTurn({ tools: {} } as never);
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledOnce();

  // A correction is a new turn in the same group. It can follow a long wait.
  await agent.narrowGroup([LORE]);
  sandbox.runCommand.mockResolvedValueOnce({ kind: 'stopped', message: 'The checkout has stopped' });
  await agent.beforeTurn({ tools: {} } as never);
  expect(stored.get('wiki-summary:group')).toEqual([LORE]);
  expect(clearMessages).toHaveBeenCalledOnce();
  expect(sandbox.startCheckout).toHaveBeenNthCalledWith(2, expect.objectContaining({ revision: sdkRevision }));
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledTimes(2);
});

it('discards a cancelled checkout restoration so the next turn can recover', async () => {
  const { agent, sandbox } = await preparedAgent();
  const controller = new AbortController();
  const reason = new DOMException('Turn cancelled', 'AbortError');
  const stopped = { kind: 'stopped', message: 'The checkout has stopped' } as const;
  sandbox.runCommand.mockResolvedValueOnce(stopped);
  sandbox.startCheckout.mockImplementationOnce(async () => {
    controller.abort(reason);
    return true;
  });

  await expect(agent.beforeTurn({ tools: {}, abortSignal: controller.signal } as never)).rejects.toBe(reason);
  expect(sandbox.release).toHaveBeenCalledOnce();
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledOnce();
  expect(mocks.model).not.toHaveBeenCalled();

  sandbox.runCommand.mockResolvedValueOnce(stopped);
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  await agent.beforeTurn({ tools: {} } as never);
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledTimes(2);
  expect(mocks.model).toHaveBeenCalledOnce();
});

it('reads and searches the release\'s source from the workspace', async () => {
  const { agent } = await preparedAgent();
  await expect(execute(agent, 'read_source_entry', { entryId: CHARACTER })).resolves.toMatchObject({
    found: true, kind: 'character', name: '李青', totalLines: 1, text: '李青是青云宗弟子。',
  });
  await expect(execute(agent, 'read_source_entry', { entryId: '../../trusted/AGENTS' })).resolves.toMatchObject({ found: false });
  await expect(execute(agent, 'search_source_entries', { query: '青云宗' })).resolves.toMatchObject({
    results: [{ entryId: LORE, matched: ['name'] }, { entryId: CHARACTER, matched: ['text'] }],
  });
});

it('opens a search result by path and resumes inside a single long Unicode line', async () => {
  const { agent, files: workspace, fs } = await preparedAgent(3);
  const search = await execute(agent, 'search_source_entries', { query: '李青' }) as { results: { path: string }[] };
  const path = search.results[0]!.path;
  const source = '源文🌊'.repeat(3500);
  workspace.set(path, source);
  let offset = 0;
  const pages: string[] = [];
  while (true) {
    const page = await execute(agent, 'read', { path, offset }) as { nextOffset: number | null; text: string };
    expect(fs.readFile).toHaveBeenLastCalledWith(path, { byteOffset: offset, byteLength: AGENT_DOCUMENT_PAGE_BYTES + 1 });
    pages.push(page.text);
    if (page.nextOffset === null) break;
    expect(page.nextOffset).toBeGreaterThan(offset);
    offset = page.nextOffset;
  }
  expect(pages.length).toBeGreaterThan(1);
  expect(pages.join('')).toBe(source);
  await expect(execute(agent, 'read', { path: '/workspace/trusted/guides/writing.md' })).resolves.toMatchObject({
    text: '# Guide', nextOffset: null,
  });
});

it('checks the draft documents it is given for the entries still to write, and selects nothing', async () => {
  const { agent } = await preparedAgent();
  const character = {
    entryId: CHARACTER, kind: 'character', title: '李青', aliases: [], keywords: [], summary: '剑修。',
    citations: [{ kind: 'builtin', ref: 'v54/characters/42.md' }],
  };
  // One document checks on its own; the rest of the group is what the answer still needs.
  await expect(execute(agent, 'check_summary', { answer: { entries: [character] } })).resolves.toEqual({
    passed: true,
    accepted: [CHARACTER],
    problems: [],
    remaining: [LORE],
  });
  await expect(execute(agent, 'check_summary', {
    answer: { entries: [{ ...character, citations: [{ kind: 'builtin', ref: 'v54/characters/8.md' }] }] },
  })).resolves.toMatchObject({ passed: false, accepted: [], remaining: [CHARACTER, LORE] });
  await expect(execute(agent, 'check_summary', { answer: { entries: 'none' } })).resolves.toMatchObject({ passed: false });

  // A correction narrows the check to the entries it still writes.
  await agent.narrowGroup([LORE]);
  await expect(execute(agent, 'check_summary', { answer: { entries: [character] } })).resolves.toEqual({
    passed: false,
    accepted: [],
    problems: [`${CHARACTER} (李青): not an entry you are writing now; leave it out`],
    remaining: [LORE],
  });
});

it.each([2, 3])('keeps workspace search and sandbox commands available under SDK contract %i', async (contract) => {
  const { agent, sandbox } = await preparedAgent(contract);
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  const workspaceTools = ['read', 'ls', 'find', 'grep', 'exec', 'write', 'edit', 'delete'];
  const offered = ['read', 'ls', 'find', 'grep', 'exec', 'run_command', 'search_source_entries', 'check_summary',
    contract === 2 ? 'read_source_entry' : 'search_sdk'];
  const turn = await agent.beforeTurn({
    tools: { ...Object.fromEntries(workspaceTools.map((name) => [name, {}])), ...agent.getTools() },
  } as never);
  expect(new Set(turn.activeTools)).toEqual(new Set(offered));
  expect(turn.system).toContain('You are the Workshop WikiSummaryAgent');
  expect(turn.system).toContain('# Writing rules');
  expect(turn.maxSteps).toBe(200);
  for (const toolName of ['write', 'edit', 'delete', 'bash', 'fetch', contract === 2 ? 'search_sdk' : 'read_source_entry']) {
    expect(agent.beforeToolCall({ toolName } as never)).toMatchObject({ action: 'block' });
  }
  const command = { command: 'rg -n 焚天阁 /workspace/sdk/references/builtin' };
  expect(agent.beforeToolCall({ toolName: 'run_command' } as never)).toBeUndefined();
  await execute(agent, 'run_command', command);
  expect(sandbox.runCommand).toHaveBeenCalledWith(command);
});

it('records provider usage', async () => {
  const { agent } = await preparedAgent();
  await expect(agent.readModelUsage()).resolves.toMatchObject({ inputTokens: 0, outputTokens: 0, modelSteps: 0 });
  agent.onStepEnd({
    usage: { inputTokens: 1_200, inputTokenDetails: { cacheReadTokens: 1_000, cacheWriteTokens: 150 }, outputTokens: 300 },
    response: { modelId: 'claude-opus-5-5' },
  } as never);
  agent.onStepEnd({ usage: { inputTokens: 800, inputTokenDetails: {}, outputTokens: undefined, outputTokenDetails: {} } } as never);
  await expect(agent.readModelUsage()).resolves.toEqual({
    inputTokens: 2_000, cacheReadTokens: 1_000, cacheWriteTokens: 150, outputTokens: 300, reasoningTokens: 0,
    peakInputTokens: 1_200, modelSteps: 2, models: ['claude-opus-5-5'],
  });
});

it('keeps the open group budget through corrections and applies the new token limit to the next group', async () => {
  const { agent, stored } = await preparedAgent();
  // A group started before the lower limit was deployed.
  stored.set('wiki-summary:conversation-budget', { modelSteps: 400, tokens: 24_000_000, startTokens: 0, startedSteps: 0 });
  agent.beforeStep({ stepNumber: 0, messages: [] } as never);
  agent.onStepEnd({ usage: { inputTokens: 900, outputTokens: 40 } } as never);
  await agent.narrowGroup([LORE]);
  await expect(agent.readConversationBudget()).resolves.toMatchObject({ modelSteps: 400, tokens: 24_000_000, spentSteps: 1, spentTokens: 940 });

  await agent.beginGroup([LORE]);
  await expect(agent.readConversationBudget()).resolves.toMatchObject({ modelSteps: 400, tokens: 16_000_000, spentSteps: 0, spentTokens: 0 });
});

it('reports its usage to one reporter: again on that reporter\'s replay, and to no other', async () => {
  const { agent } = await preparedAgent();
  agent.onStepEnd({ usage: { inputTokens: 900, outputTokens: 40 } } as never);
  await expect(agent.claimUsageReport('lane')).resolves.toMatchObject({ inputTokens: 900, modelSteps: 1 });
  await expect(agent.claimUsageReport('lane')).resolves.toMatchObject({ inputTokens: 900, modelSteps: 1 });
  await expect(agent.claimUsageReport('reconciliation')).resolves.toBeNull();
});

it('has no usage to report once released, when it holds no settings', async () => {
  const { agent } = laneAgent();
  await expect(agent.claimUsageReport('reconciliation')).resolves.toBeNull();
});

it('recovers a turn its object lost for as long as a lane Workflow may wait for it', () => {
  // Think reads the window from the Agent's class; a turn older than it is ended as interrupted.
  const { submissionRecoveryStaleMs } = WikiSummaryAgent as unknown as { submissionRecoveryStaleMs: number };
  // Lanes admitted under the earlier policy can still wait for two hours.
  expect(submissionRecoveryStaleMs).toBeGreaterThanOrEqual(120 * 60_000);
});

it('keeps counting on a usage record an earlier version wrote for the lane', async () => {
  const { agent, stored } = await preparedAgent();
  stored.set('wiki-summary:usage', { inputTokens: 2_000, outputTokens: 300, modelSteps: 2 });
  agent.onStepEnd({ usage: { inputTokens: 500, inputTokenDetails: { cacheReadTokens: 400 }, outputTokens: 50 } } as never);
  await expect(agent.readModelUsage()).resolves.toMatchObject({
    inputTokens: 2_500, cacheReadTokens: 400, outputTokens: 350, peakInputTokens: 500, modelSteps: 3,
  });
});
