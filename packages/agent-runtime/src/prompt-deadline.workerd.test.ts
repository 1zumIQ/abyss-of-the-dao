import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';

/**
 * The installed Think's prompt step in workerd, behind `promptWithDeadline`.
 * One Workflow instance keeps its step results across invocations, as the
 * engine does; each invocation's wait ends as the scenario says, and the
 * scenario moves the clock. The Agent keeps each submission's status.
 */
const PROBE_WORKER = `
import { ThinkWorkflow } from '@cloudflare/think/workflows';
import { z } from 'zod';

import { promptWithDeadline } from './prompt-deadline.ts';

let clock = 0;
Date.now = () => clock;

const TIMEOUT_MS = 60_000;

function createInstance() {
  const submissions = new Map();
  const agent = {
    async submitMessages() {
      const submissionId = 'submission-' + (submissions.size + 1);
      submissions.set(submissionId, { status: 'running' });
      return { submissionId };
    },
    async cancelSubmission(submissionId) {
      const submission = submissions.get(submissionId);
      if (submission.status === 'running') submission.status = 'aborted';
    },
  };
  return { agent, submissions, steps: new Map() };
}

/** One invocation of the instance's run, starting at startAt, whose wait ends through endWait. */
async function invoke(instance, startAt, endWait) {
  clock = startAt;
  const step = {
    async do(name, configOrCallback, callback = configOrCallback) {
      if (!instance.steps.has(name)) instance.steps.set(name, await callback());
      return instance.steps.get(name);
    },
    waitForEvent: () => endWait(),
  };
  const workflow = Object.create(ThinkWorkflow.prototype, {
    agent: { value: instance.agent },
    _workflowName: { value: 'PROBE_WORKFLOW' },
    _workflowId: { value: 'probe-instance' },
  });
  try {
    const answer = await promptWithDeadline(workflow.extendStep(step, {}), instance.agent, 'review', {
      prompt: 'Review the scripts.',
      output: z.object({ verdict: z.string() }),
      timeout: '1 minute',
    });
    return { answer };
  } catch (error) {
    return { error: error.name };
  }
}

const shutDown = async () => { throw new Error('The Workflow invocation was shut down'); };
/** Times out once the clock reaches the timeout, at once in a replay the engine starts then. */
const timedOut = async () => {
  clock = Math.max(clock, TIMEOUT_MS);
  throw new Error('Waiting for the event timed out');
};
const completed = async () => ({
  payload: { submissionId: 'submission-1', status: 'completed', output: { verdict: 'safe' } },
});

const SCENARIOS = {
  'shutdown-then-replay': async (instance) => [
    await invoke(instance, 0, shutDown),
    await invoke(instance, TIMEOUT_MS / 2, completed),
  ],
  'deadline': async (instance) => [await invoke(instance, 0, timedOut)],
  'shutdown-then-replayed-deadline': async (instance) => [
    await invoke(instance, 0, shutDown),
    await invoke(instance, TIMEOUT_MS, timedOut),
  ],
};

export default {
  async fetch(request) {
    const instance = createInstance();
    const invocations = await SCENARIOS[new URL(request.url).pathname.slice(1)](instance);
    return Response.json({ invocations, submissions: [...instance.submissions.values()] });
  },
};
`;

const resultSchema = z.object({
  invocations: z.array(z.union([
    z.object({ answer: z.object({ verdict: z.string() }) }),
    z.object({ error: z.string() }),
  ])),
  submissions: z.array(z.object({ status: z.string() })),
});

let miniflare: Miniflare;

/** Node built-ins some SDK dependencies import without the `node:` prefix, which `nodejs_compat` serves. */
const UNPREFIXED_BUILTINS = ['async_hooks', 'buffer', 'crypto', 'events', 'path', 'stream', 'util'];

beforeAll(async () => {
  const bundled = await build({
    bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent',
    // The `server-only` marker is empty under `react-server`, as in Workshop's Worker bundle.
    conditions: ['workerd', 'worker', 'react-server'], external: ['node:*', 'cloudflare:*', ...UNPREFIXED_BUILTINS],
    stdin: { contents: PROBE_WORKER, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'js', sourcefile: 'probe.js' },
  });
  miniflare = new Miniflare(convertV4MiniflareOptions({
    name: 'prompt-deadline', modules: true, script: bundled.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
  }));
}, 120_000);

afterAll(async () => {
  await miniflare?.dispose();
});

async function run(scenario: string) {
  const response = await miniflare.dispatchFetch(`http://probe/${scenario}`);
  return resultSchema.parse(await response.json());
}

it('leaves the submission running when the invocation shuts down before the deadline, and the replay resumes it', async () => {
  const { invocations, submissions } = await run('shutdown-then-replay');

  expect(invocations).toEqual([{ error: 'ThinkPromptTimeoutError' }, { answer: { verdict: 'safe' } }]);
  // The replay waits for the one submission the first invocation made.
  expect(submissions).toEqual([{ status: 'running' }]);
}, 60_000);

it.each([
  ['in the invocation that submitted', 'deadline'],
  ['in a replay, from the deadline the first invocation recorded', 'shutdown-then-replayed-deadline'],
])('cancels the submission when the wait times out %s', async (_when, scenario) => {
  const { invocations, submissions } = await run(scenario);

  expect(invocations.at(-1)).toEqual({ error: 'ThinkPromptTimeoutError' });
  expect(submissions).toEqual([{ status: 'aborted' }]);
}, 60_000);
