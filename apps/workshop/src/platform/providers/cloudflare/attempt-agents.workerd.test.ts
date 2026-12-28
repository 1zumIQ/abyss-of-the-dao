import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as z from 'zod';

/**
 * Run both task Agents under the installed Think in workerd. A direct call
 * to beforeTurn misses the model selection Think performs before that hook.
 * The probe seeds the prepared workspace and replaces the sandbox and the
 * upstream Chat Completions endpoint. Think owns the whole tool loop.
 */
const WORKER = `
import { ThinkWorkflow } from '@cloudflare/think/workflows';
import { getAgentByName } from 'agents';
import { promptWithDeadline } from '@daoyuan/agent-runtime/prompt-deadline';
import { ScriptReviewAgent } from '@daoyuan/script-review/agent';
import { scriptReviewAgentAnswerSchema } from '@daoyuan/script-review/workflow/agent-review';
import { WikiSummaryAgent } from '@daoyuan/wiki-authoring/agent/summary-agent';
import { wikiGroupAnswerSchema } from '@daoyuan/wiki-authoring/agent/summary';

// Model traffic stays inside Miniflare, including the AI binding's catalog route.
const AI = {
  run(model, input, options) {
    if (options.gateway.id !== 'review-gateway') throw new Error('Unexpected review gateway');
    return fetch('https://model.test/gateway', { method: 'POST', body: JSON.stringify({ ...input, model }) });
  },
};

function probe(Base) {
  return class extends Base {
    delivery = {
      model: { agent: 'probe', keySecretPrefix: 'PROBE_', gatewayBinding: 'PROBE_GATEWAY' },
      telemetryId: 'probe',
      sdk: { definition: { contract: 1 } },
      sandboxes: () => ({ getByName: () => ({ runCommand: async () => ({ kind: 'exited' }) }) }),
    };

    async start(task) {
      const settings = {
        maxSteps: 2, promptTimeoutMinutes: 1, effort: 'high',
        model: task === 'REVIEW' ? 'openai/reviewer' : 'writer',
        provider: task === 'REVIEW'
          ? { access: 'ai-gateway', apiKeySecret: null, baseUrl: null }
          : { access: 'openai-compatible', apiKeySecret: 'PROBE_KEY', baseUrl: 'https://model.test/v1' },
      };
      await this.runAgentEffect(this.storeTurnSettings(settings));
      this.openConversationBudget(settings);
      this.ctx.storage.kv.put(this.storageKey('sdk-contract'), 1);
      await this.writeWorkspaceFile('/workspace/trusted/AGENTS.md', 'Published instructions');
      return this.startAttemptWorkflow({
        workflowBinding: 'PROMPT', agentBinding: task, workflowRunId: task, params: { task }, metadata: {},
      });
    }
  };
}

export class Review extends probe(ScriptReviewAgent) {
  constructor(ctx, env) { super(ctx, { ...env, AI }); }
}
export class Summary extends probe(WikiSummaryAgent) {}

export class Prompt extends ThinkWorkflow {
  async run({ payload: { task } }, step) {
    const output = task === 'REVIEW' ? scriptReviewAgentAnswerSchema({
      scriptEntryIds: ['script'], derivedViews: [], toolComments: 0, summaryMax: 100,
    }) : wikiGroupAnswerSchema;
    const answer = await promptWithDeadline(step, this.agent, 'prompt ' + task, { prompt: 'Read and answer.', output, timeout: '1 minute' });
    return { answer, usage: await this.agent.readModelUsage(), budget: await this.agent.readConversationBudget() };
  }
}

export default {
  async fetch(request, env) {
    const [, task, action] = new URL(request.url).pathname.split('/');
    if (action === 'cold') {
      // A plain stub, as a Workflow holds one after the object was evicted: native RPC does not start it.
      const agent = env.REVIEW.get(env.REVIEW.idFromName('cold'));
      const view = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac37301', derivedViewId: 'view' };
      await agent.writeDerivedView(view, 'derived');
      return Response.json(await agent.readDerivedView(view));
    }
    if (action === 'start') return Response.json(await (await getAgentByName(env[task], 'agent-' + task)).start(task));
    return Response.json(await (await env.PROMPT.get(task)).status());
  },
};
`;

const answers = {
  REVIEW: { overview: 'Reviewed', scripts: [{ entryId: 'script', summary: 'Reads an entry' }], comments: [] },
  SUMMARY: { entries: [{
    entryId: 'entry', kind: 'character', title: 'Li', aliases: [], keywords: [], summary: 'A traveller', citations: [],
  }] },
};

const completion = z.object({
  model: z.enum(['openai/reviewer', 'writer']),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })),
  tool_choice: z.string(),
  reasoning_effort: z.string(),
});
const requests: z.infer<typeof completion>[] = [];
const turnLogs: string[] = [];

function reply(body: unknown) {
  const request = completion.parse(body);
  requests.push(request);
  const final = request.messages.some(({ role }) => role === 'tool');
  const name = final ? 'think_final_answer' : 'read';
  const input = final ? answers[request.model === 'openai/reviewer' ? 'REVIEW' : 'SUMMARY'] : { path: '/workspace/trusted/AGENTS.md' };
  const call = { index: 0, id: name, type: 'function', function: { name, arguments: JSON.stringify(input) } };
  const chunk = {
    id: name, created: 1, model: 'upstream',
    choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [call] }, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
}

let runtime: Miniflare;

beforeAll(async () => {
  const bundled = await build({
    bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent',
    conditions: ['workerd', 'worker', 'react-server'],
    external: ['node:*', 'cloudflare:*', 'async_hooks', 'buffer', 'crypto', 'events', 'path', 'stream', 'util'],
    stdin: { contents: WORKER, resolveDir: import.meta.dirname, loader: 'js' },
    plugins: [{
      // Workshop disables the optional skill script shell.
      name: 'unavailable-just-bash',
      setup(esbuild) {
        esbuild.onResolve({ filter: new RegExp('^just-bash$') }, () => ({ path: 'just-bash', namespace: 'unavailable' }));
        esbuild.onLoad({ filter: new RegExp('.*'), namespace: 'unavailable' }, () => ({
          contents: 'export class Bash {} export function defineCommand() {}', loader: 'js',
        }));
      },
    }],
  });
  runtime = new Miniflare(convertV4MiniflareOptions({
    name: 'attempt-agents', modules: true, script: bundled.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
    durableObjects: { REVIEW: { className: 'Review', useSQLite: true }, SUMMARY: { className: 'Summary', useSQLite: true } },
    workflows: { PROMPT: { name: 'probe-prompt', className: 'Prompt' } },
    bindings: { PROBE_KEY: 'local', PROBE_GATEWAY: 'review-gateway' },
    outboundService: async (request) => reply(await request.json()),
    handleStructuredLogs({ message }) {
      if (message.includes('"agent.turn"')) turnLogs.push(message);
    },
  }));
  await runtime.ready;
}, 120_000);

afterAll(async () => {
  await runtime?.dispose();
});

it.each(['REVIEW', 'SUMMARY'] as const)('completes a %s prompt through the prepared provider and its tools', async (task) => {
  const dispatch = async (action: string) => (await runtime.dispatchFetch(`http://probe/${task}/${action}`)).json();
  expect(await dispatch('start')).toBe(task);
  const result = await vi.waitFor(async () => {
    const state = await dispatch('status') as { status: string };
    if (!['complete', 'errored', 'terminated'].includes(state.status)) throw new Error(state.status);
    return state;
  }, { timeout: 20_000 });
  expect(result).toMatchObject({
    status: 'complete',
    output: {
      answer: answers[task],
      budget: { spentSteps: 2, spentTokens: 30 },
      usage: { modelSteps: 2, models: ['upstream'] },
    },
  });
  // The Agent, Workflow and prompt have distinct identities. Logs arrive on workerd's own stream.
  await vi.waitFor(() => expect(turnLogs.map((line) => JSON.parse(line))).toContainEqual(expect.objectContaining({
    event: 'agent.turn', attemptId: `agent-${task}`, executionId: task, stepName: `prompt ${task}`, status: 'completed',
    usage: { startedSteps: 2, completedSteps: 2, inputTokens: 20, outputTokens: 10 },
    forced: { steps: 1, tokens: 0, time: 0, unreadable: 0 },
  })));
  const calls = requests.filter(({ model }) => model === (task === 'REVIEW' ? 'openai/reviewer' : 'writer'));
  expect(calls).toHaveLength(2);
  const taskTools = task === 'REVIEW' ? ['check_review_answer'] : ['check_summary', 'search_source_entries'];
  expect(calls[0]?.tools.map(({ function: tool }) => tool.name).sort()).toEqual([
    'read', 'ls', 'find', 'grep', 'search_sdk', 'run_command', 'think_final_answer', ...taskTools,
  ].sort());
  expect(calls[1]).toMatchObject({
    messages: expect.arrayContaining([{ role: 'tool', content: expect.stringContaining('Published instructions') }]),
    tools: [{ function: { name: 'think_final_answer' } }],
    tool_choice: 'required', reasoning_effort: 'high',
  });
}, 30_000);

// #1195: a lane that waited for admission reached an evicted Agent whose workspace did not exist yet.
it('starts a cold attempt Agent before a Promise-returning RPC method uses its workspace', async () => {
  const response = await runtime.dispatchFetch('http://probe/REVIEW/cold');
  expect(await response.text()).toBe(JSON.stringify('derived'));
});
