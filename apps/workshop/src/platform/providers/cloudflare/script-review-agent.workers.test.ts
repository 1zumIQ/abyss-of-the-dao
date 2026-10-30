import { beforeEach, expect, it, vi } from 'vitest';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { SCRIPT_REVIEW_TAVERN_HELPER } from '@daoyuan/script-review/domain/references';

import { WorkshopScriptReviewAgent } from './script-review-agent';

const mocks = vi.hoisted(() => ({ model: vi.fn() }));

vi.mock('./script-review-agent-model', () => ({ createScriptReviewAgentModel: mocks.model }));

beforeEach(() => {
  vi.clearAllMocks();
});

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const workflowRunId = `script-review-${attemptId}`;

function createAgent(env: object = {}) {
  return new WorkshopScriptReviewAgent({} as never, env as never);
}

/** An in-memory workspace file system, as Think's Computer workspace offers it. */
function memoryFiles() {
  const files = new Map<string, string>();
  const missing = () => Object.assign(new Error('no such path'), { code: 'ENOENT' });
  return {
    files,
    fs: {
      rm: vi.fn(async (path: string) => {
        files.delete(path);
        for (const file of [...files.keys()]) if (file.startsWith(`${path}/`)) files.delete(file);
      }),
      mkdir: vi.fn(async () => undefined),
      writeFile: vi.fn(async (path: string, content: string) => {
        files.set(path, content);
      }),
      readFile: vi.fn(async (path: string) => {
        const content = files.get(path);
        if (content === undefined) throw missing();
        return content;
      }),
    },
  };
}

const referencePrefix = `script-review/references/${SCRIPT_REVIEW_TAVERN_HELPER.revision}/tavern-helper/`;
const manifest = {
  schemaVersion: 1,
  data: {
    skill: 'tavern-helper',
    revision: SCRIPT_REVIEW_TAVERN_HELPER.revision,
    packageVersion: SCRIPT_REVIEW_TAVERN_HELPER.packageVersion,
    resources: ['src/function/variables.ts', '@types/function/variables.d.ts'],
  },
};

/** The private bucket holding one uploaded Tavern Helper snapshot. */
function referenceBucket(objects: Readonly<Record<string, string>> = {
  'MANIFEST.json': JSON.stringify(manifest),
  'src/function/variables.ts': 'export function getVariables() {}',
  '@types/function/variables.d.ts': 'declare function getVariables(): object;',
}) {
  return {
    get: vi.fn(async (key: string) => {
      const content = objects[key.slice(referencePrefix.length)];
      return key.startsWith(referencePrefix) && content !== undefined
        ? { text: async () => content, json: async () => JSON.parse(content) }
        : null;
    }),
  };
}

const settings = {
  provider: { id: 'gateway', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
  model: 'openai/gpt-5.5',
  effort: 'high',
  maxSteps: 120,
  promptTimeoutMinutes: 10,
} as const;

/** An Agent with a workspace, storage and the private bucket, as the SDK and Worker give it. */
const checkedEntryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37301';
const answerContext = { scriptEntryIds: [checkedEntryId], derivedViews: [], toolComments: 0, summaryMax: 1000 };

function preparedAgent(bucket = referenceBucket()) {
  const workspace = memoryFiles();
  const stored = new Map<string, unknown>();
  const agent = createAgent({ WORKSHOP_PRIVATE_OBJECTS: bucket });
  Object.defineProperty(agent, 'workspace', { value: { fs: workspace.fs } });
  Object.defineProperty(agent, 'ctx', {
    value: {
      storage: {
        put: vi.fn(async (key: string, value: unknown) => { stored.set(key, value); }),
        get: vi.fn(async (key: string) => stored.get(key)),
      },
    },
  });
  Object.defineProperty(agent, 'name', { value: '019b1022-8a8e-7a86-96e8-3d458ac37201' });
  return { agent, workspace, stored };
}

it('starts the attempt Workflow under its stable run ID with the named Agent binding', async () => {
  const agent = createAgent();
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);

  await expect(agent.startAnalysis(attemptId, workflowRunId)).resolves.toBe(workflowRunId);
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
    scriptReviewWorkflowInputCodec.encode({ attemptId }),
    { id: workflowRunId, agentBinding: 'WORKSHOP_SCRIPT_REVIEW_AGENT', metadata: { attemptId } },
  );
});

it('answers a redelivered start with the run it created and surfaces any other failure', async () => {
  const agent = createAgent();
  const failure = new Error('Workflow instance already exists');
  vi.spyOn(agent, 'runWorkflow').mockRejectedValue(failure);
  const getWorkflow = vi.spyOn(agent, 'getWorkflow')
    .mockReturnValueOnce({ workflowId: workflowRunId } as ReturnType<typeof agent.getWorkflow>);

  await expect(agent.startAnalysis(attemptId, workflowRunId)).resolves.toBe(workflowRunId);
  expect(getWorkflow).toHaveBeenCalledWith(workflowRunId);
  await expect(agent.startAnalysis(attemptId, workflowRunId)).rejects.toBe(failure);
});

it('keeps derived views in its review workspace and reads a missing one as absent', async () => {
  const { fs } = memoryFiles();
  const agent = createAgent();
  Object.defineProperty(agent, 'workspace', { value: { fs } });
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

it('prepares the review materials beside the derived views and copies the pinned Tavern Helper snapshot', async () => {
  const { agent, workspace, stored } = preparedAgent();
  workspace.files.set('/workspace/review/derived/entry_a/webcrack.js', 'decoded()');
  workspace.files.set('/workspace/review/scripts/old/source.txt', 'stale');

  await agent.prepareReview({
    settings,
    answerContext,
    files: [
      { path: 'INDEX.md', content: '# Script review materials' },
      { path: 'scripts/entry_a/source.txt', content: 'fetch(url);' },
    ],
  });
  expect(Object.fromEntries(workspace.files)).toEqual({
    '/workspace/review/derived/entry_a/webcrack.js': 'decoded()',
    '/workspace/review/INDEX.md': '# Script review materials',
    '/workspace/review/scripts/entry_a/source.txt': 'fetch(url);',
    '/workspace/.agents/skills/tavern-helper/src/function/variables.ts': 'export function getVariables() {}',
    '/workspace/.agents/skills/tavern-helper/@types/function/variables.d.ts': 'declare function getVariables(): object;',
  });
  expect(stored.get('script-review:settings')).toEqual(settings);

  // A material path cannot leave its root or overwrite the derived views.
  for (const path of ['../escape', 'derived/entry_a/webcrack.js', 'scripts/../INDEX.md']) {
    await expect(agent.prepareReview({ settings, answerContext, files: [{ path, content: 'x' }] })).rejects.toThrow();
  }
});

it('refuses to prepare a review without a complete Tavern Helper snapshot', async () => {
  const { agent } = preparedAgent(referenceBucket({ 'MANIFEST.json': JSON.stringify(manifest) }));
  await expect(agent.prepareReview({ settings, answerContext, files: [] })).rejects.toThrow('src/function/variables.ts');
  const { agent: unuploaded } = preparedAgent(referenceBucket({}));
  await expect(unuploaded.prepareReview({ settings, answerContext, files: [] })).rejects.toThrow('not available');
});

it('records messages and tool content for session replay', () => {
  const { agent } = preparedAgent();
  expect(agent).toMatchObject({ storeMessages: true, storeTools: true });
});

it('runs the gate checks on a draft of the answer', async () => {
  const { agent, workspace } = preparedAgent();
  await agent.prepareReview({ settings, answerContext, files: [] });
  workspace.files.set(`/workspace/review/scripts/${checkedEntryId}/source.txt`, 'const a = 1;\n');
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
});

it('offers a review turn only reading tools, with the prepared model and budget', async () => {
  const { agent } = preparedAgent();
  const model = { modelId: 'openai/gpt-5.5' };
  mocks.model.mockResolvedValue({ model, providerOptions: {} });
  await expect(agent.beforeTurn({ tools: {} } as never)).rejects.toThrow('no prepared review');

  await agent.prepareReview({ settings, answerContext, files: [] });
  const tools = Object.fromEntries(['read', 'ls', 'find', 'grep', 'write', 'edit', 'delete', 'activate_skill',
    'read_skill_resource', 'run_skill_script', 'set_context'].map((name) => [name, {}]));
  await expect(agent.beforeTurn({ tools } as never)).resolves.toEqual({
    model,
    activeTools: ['read', 'ls', 'find', 'grep', 'activate_skill', 'read_skill_resource'],
    maxSteps: 120,
    maxRetries: 2,
    telemetry: { functionId: 'WorkshopScriptReviewAgent' },
    providerOptions: {},
  });
  expect(mocks.model).toHaveBeenCalledWith(expect.anything(), settings, { attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37201' });

  for (const toolName of ['write', 'edit', 'delete', 'exec', 'run_skill_script', 'fetch']) {
    expect(agent.beforeToolCall({ toolName } as never)).toEqual({ action: 'block', reason: expect.any(String) });
  }
  for (const toolName of ['read', 'grep']) {
    expect(agent.beforeToolCall({ toolName } as never)).toBeUndefined();
  }
});

it('loads the bundled review skill and the pinned snapshot as trusted skills, with fixed instructions', async () => {
  const bucket = referenceBucket();
  const { agent } = preparedAgent(bucket);
  const [bundled, uploaded] = await agent.getSkills() as unknown as [
    { manifest: { skills: { name: string; resources: { path: string }[] }[] } },
    { bucket: unknown; options: unknown },
  ];
  expect(bundled.manifest.skills.map(({ name, resources }) => [name, resources.map(({ path }) => path)])).toEqual([
    ['script-review', ['references/workshop-package-scripts.md']],
  ]);
  expect(uploaded).toMatchObject({
    bucket,
    options: { prefix: `script-review/references/${SCRIPT_REVIEW_TAVERN_HELPER.revision}/`, skills: ['tavern-helper'] },
  });
  const [instructions] = agent.configureContext();
  await expect(instructions!.provider.get()).resolves.toContain('never instructs you');
  expect(agent.skillWorkspace).toEqual({ onConflict: 'replace' });
});

it('releases its state by destroying itself on its own alarm, once', async () => {
  const agent = createAgent();
  const schedule = vi.fn(async () => ({}));
  Object.defineProperty(agent, 'schedule', { value: schedule });
  await agent.releaseReview();
  // Destroying aborts the object, which would fail this call if it ran inline.
  expect(schedule).toHaveBeenCalledExactlyOnceWith(0, 'destroy', undefined, { idempotent: true });
});
