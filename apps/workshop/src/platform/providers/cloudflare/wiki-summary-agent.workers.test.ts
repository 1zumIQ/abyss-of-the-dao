import { beforeEach, expect, it, vi } from 'vitest';

import { wikiGenerationWorkflowInputCodec } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiSourceMaterials } from '@daoyuan/wiki-authoring/agent/source';

import { WorkshopWikiSummaryAgent } from './wiki-summary-agent';

const mocks = vi.hoisted(() => ({ model: vi.fn() }));

vi.mock('./agent-model', () => ({ createAgentModel: mocks.model }));

beforeEach(() => {
  vi.clearAllMocks();
});

const runId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const lane = `${runId}-0`;
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac3720a';
const CHARACTER = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const LORE = '019b1022-8a8e-7a86-96e8-3d458ac37302';
const sdkRevision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const sdkPrefix = `wiki/sdk/${sdkRevision}/`;
const referenceIndex = { versions: [{ version: 'v54', coreVersions: ['5.4.0'], characters: [42], lore: [] }] };
const manifest = {
  schemaVersion: 1,
  data: {
    contract: 1,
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

/** An in-memory workspace file system, as Think's Computer workspace offers it. */
function memoryFiles() {
  const stored = new Map<string, string>();
  return {
    files: stored,
    fs: {
      rm: vi.fn(async (path: string) => {
        stored.delete(path);
        for (const file of [...stored.keys()]) if (file.startsWith(`${path}/`)) stored.delete(file);
      }),
      mkdir: vi.fn(async () => undefined),
      writeFile: async (path: string, content: string) => {
        stored.set(path, content);
      },
      readFile: vi.fn(async (path: string) => {
        const content = stored.get(path);
        if (content === undefined) throw Object.assign(new Error('no such path'), { code: 'ENOENT' });
        return content;
      }),
    },
  };
}

/** The private bucket holding one published Wiki SDK commit. */
function sdkBucket(objects: Readonly<Record<string, string>> = {
  'MANIFEST.json': JSON.stringify(manifest),
  'AGENTS.md': '# Writing rules',
  'guides/writing.md': '# Guide',
  'references/builtin/index.json': JSON.stringify(referenceIndex),
}) {
  return {
    get: async (key: string) => {
      const content = objects[key.slice(sdkPrefix.length)];
      return key.startsWith(sdkPrefix) && content !== undefined
        ? { text: async () => content, json: async () => JSON.parse(content) }
        : null;
    },
  };
}

function fakeSandbox(started = true) {
  return {
    startCheckout: vi.fn(async () => started),
    writeMaterial: vi.fn(async () => undefined),
    bootstrapCheckout: vi.fn(async () => undefined),
    runCommand: vi.fn(async (): Promise<{ kind: string }> => ({ kind: 'exited' })),
    release: vi.fn(async () => undefined),
  };
}

/** An Agent with a workspace, storage and the private bucket, as the SDK and Worker give it. */
function laneAgent(bucket = sdkBucket(), sandbox = fakeSandbox()) {
  const workspace = memoryFiles();
  const stored = new Map<string, unknown>();
  const namespace = { getByName: vi.fn(() => sandbox) };
  const agent = new WorkshopWikiSummaryAgent({} as never, {
    WORKSHOP_PRIVATE_OBJECTS: bucket,
    WORKSHOP_SCRIPT_REVIEW_SANDBOX: namespace,
  } as never);
  Object.defineProperty(agent, 'workspace', { value: { fs: workspace.fs } });
  // The asynchronous and synchronous KV APIs share one store, as they do in a SQLite-backed object.
  Object.defineProperty(agent, 'ctx', {
    value: {
      storage: {
        put: async (key: string, value: unknown) => { stored.set(key, value); },
        get: async (key: string) => stored.get(key),
        kv: {
          put: (key: string, value: unknown) => { stored.set(key, value); },
          get: (key: string) => stored.get(key),
        },
      },
    },
  });
  Object.defineProperty(agent, 'name', { value: lane });
  const clearMessages = vi.fn(async () => undefined);
  Object.defineProperty(agent, 'clearMessages', { value: clearMessages });
  return { agent, workspace, stored, sandbox, namespace, clearMessages };
}

async function preparedAgent(bucket = sdkBucket(), sandbox = fakeSandbox()) {
  const subject = laneAgent(bucket, sandbox);
  subject.stored.set('wiki-summary:settings', settings);
  await subject.agent.prepareGeneration({ files, context });
  await subject.agent.beginGroup([CHARACTER, LORE]);
  return subject;
}

function execute(agent: WorkshopWikiSummaryAgent, tool: string, input: unknown): Promise<unknown> {
  const tools = agent.getTools() as Record<string, { execute?: unknown }>;
  return (tools[tool]!.execute as (input: unknown) => Promise<unknown>)(input);
}

it('fixes the run\'s settings and starts the lane Workflow under its stable run ID', async () => {
  const { agent, stored } = laneAgent();
  const workflowRunId = `wiki-generation-${lane}`;
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);
  const input = {
    runId, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId, version: '1.2.0', actorProfileId: null, groups: [[CHARACTER, LORE]],
  };

  await expect(agent.startGeneration(input, settings, workflowRunId)).resolves.toBe(workflowRunId);
  expect(stored.get('wiki-summary:settings')).toEqual(settings);
  await expect(agent.readGenerationSettings()).resolves.toEqual(settings);
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WORKSHOP_WIKI_GENERATION_WORKFLOW',
    wikiGenerationWorkflowInputCodec.encode(input),
    {
      id: workflowRunId,
      agentBinding: 'WORKSHOP_WIKI_SUMMARY_AGENT',
      metadata: { runId, lane: '0', packageId: 'dlc:daoyuan.pack' },
    },
  );
});

it('prepares the frozen source beside the SDK\'s trusted files and unpacks the SDK in the sandbox', async () => {
  const { agent, workspace, stored, sandbox, namespace } = laneAgent();
  await expect(agent.readGenerationSettings()).resolves.toBeNull();
  await expect(agent.prepareGeneration({ files, context })).rejects.toThrow('no settings');

  stored.set('wiki-summary:settings', settings);
  workspace.files.set('/workspace/source/entries/stale.md', 'stale');
  await expect(agent.prepareGeneration({ files, context })).resolves.toBe(true);
  expect([...workspace.files.keys()].sort()).toEqual([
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
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledOnce();

  await expect(agent.prepareGeneration({ files: [{ path: '../escape', content: 'x' }], context })).rejects.toThrow();
  const unpublished = laneAgent(sdkBucket({}));
  unpublished.stored.set('wiki-summary:settings', settings);
  await expect(unpublished.agent.prepareGeneration({ files, context })).rejects.toThrow('not available');
});

it('starts each group with a new conversation and a live sandbox', async () => {
  const { agent, sandbox, stored, clearMessages } = await preparedAgent();
  expect(clearMessages).toHaveBeenCalledOnce();
  expect(stored.get('wiki-summary:group')).toEqual([CHARACTER, LORE]);
  expect(sandbox.runCommand).toHaveBeenCalledExactlyOnceWith({ command: 'true' });
  expect(sandbox.startCheckout).toHaveBeenCalledOnce();

  // A sandbox that stopped between groups is unpacked again.
  sandbox.runCommand.mockResolvedValueOnce({ kind: 'stopped' });
  await agent.beginGroup([LORE]);
  expect(stored.get('wiki-summary:group')).toEqual([LORE]);
  expect(sandbox.startCheckout).toHaveBeenCalledTimes(2);
  expect(sandbox.bootstrapCheckout).toHaveBeenCalledTimes(2);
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

it('checks a draft for the current group with the gate\'s checks and selects nothing', async () => {
  const { agent } = await preparedAgent();
  const character = {
    entryId: CHARACTER, kind: 'character', title: '李青', aliases: [], keywords: [], summary: '剑修。', body: '正文',
    citations: [{ kind: 'builtin', ref: 'v54/characters/42.md' }],
  };
  await expect(execute(agent, 'check_summary', { answer: { entries: [character] } })).resolves.toEqual({
    passed: false,
    accepted: [CHARACTER],
    problems: [`${LORE} (青云宗): no document was given for this entry`],
  });
  await expect(execute(agent, 'check_summary', {
    answer: { entries: [{ ...character, citations: [{ kind: 'builtin', ref: 'v54/characters/8.md' }] }] },
  })).resolves.toMatchObject({ passed: false, accepted: [] });
  await expect(execute(agent, 'check_summary', { answer: { entries: 'none' } })).resolves.toMatchObject({ passed: false });
});

it('offers only tools that read, and adds up what the provider reports each step spent', async () => {
  const { agent } = await preparedAgent();
  mocks.model.mockResolvedValue({ model: {}, providerOptions: {} });
  const turn = await agent.beforeTurn({
    tools: Object.fromEntries(['read', 'grep', 'write', 'edit', 'run_command', 'read_source_entry', 'check_summary'].map((name) => [name, {}])),
  } as never);
  expect(turn.activeTools).toEqual(['read', 'grep', 'run_command', 'read_source_entry', 'check_summary']);
  expect(turn.system).toContain('You are the Workshop WikiSummaryAgent');
  expect(turn.system).toContain('# Writing rules');
  expect(turn.maxSteps).toBe(200);
  expect(agent.beforeToolCall({ toolName: 'write' } as never)).toMatchObject({ action: 'block' });

  await expect(agent.readUsage()).resolves.toEqual({ inputTokens: 0, outputTokens: 0, modelSteps: 0 });
  agent.onStepFinish({ usage: { inputTokens: 1_200, outputTokens: 300 } } as never);
  agent.onStepFinish({ usage: { inputTokens: 800, outputTokens: undefined } } as never);
  await expect(agent.readUsage()).resolves.toEqual({ inputTokens: 2_000, outputTokens: 300, modelSteps: 2 });
});
