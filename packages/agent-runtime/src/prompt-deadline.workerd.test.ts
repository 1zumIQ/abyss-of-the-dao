import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as z from 'zod';

/**
 * The installed Think's prompt step in workerd, behind `promptWithDeadline`.
 * One Workflow instance keeps its step results across invocations, as the
 * engine does; each invocation's wait ends as the scenario says, and the
 * scenario moves the clock the deadline reads. The Agent keeps each
 * submission's status, which every invocation reports as it ends.
 */
const PROBE_WORKER = `
import { ThinkWorkflow } from '@cloudflare/think/workflows';
import * as z from 'zod';

import { readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import { promptWithDeadline } from './prompt-deadline.ts';

let clock = 0;
const now = () => clock;

function named(name) {
  return Object.assign(new Error(name), { name });
}

/**
 * submitMs is how long Think's submission step takes, between the recorded
 * deadline and the start of the wait. cancel says whether the Agent cancels,
 * rejects the cancellation, or throws before it returns a promise.
 */
function createInstance({ submitMs = 0, cancel = 'cancels' } = {}) {
  const submissions = new Map();
  const agent = {
    async submitMessages() {
      clock += submitMs;
      const submissionId = 'submission-' + (submissions.size + 1);
      submissions.set(submissionId, { status: 'running' });
      return { submissionId };
    },
    cancelSubmission: cancel === 'throws' ? () => { throw named('CancelThrown'); }
      : cancel === 'rejects' ? async () => { throw named('CancelRejected'); }
        : async (submissionId) => {
          const submission = submissions.get(submissionId);
          if (submission.status === 'running') submission.status = 'aborted';
        },
  };
  return { agent, submissions, steps: new Map() };
}

/** One invocation of the instance's run, starting at startAt, whose wait ends through endWait. */
async function invoke(instance, { startAt, timeout = '1 minute' }, endWait) {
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
  let outcome;
  try {
    outcome = {
      answer: await promptWithDeadline(workflow.extendStep(step, {}), instance.agent, 'review', {
        prompt: 'Review the scripts.',
        output: z.object({ verdict: z.string() }),
        timeout,
      }, { now }),
    };
  } catch (error) {
    outcome = { error: { name: error.name, submissionId: error.submissionId ?? null, cause: error.cause?.name ?? null, related: readRelatedFailures(error).map(({ name }) => name) } };
  }
  return { ...outcome, submissions: [...instance.submissions.values()].map(({ status }) => status) };
}

/** The platform shuts the invocation down once the clock reaches at. */
const shutDownAt = (at) => async () => {
  clock = Math.max(clock, at);
  throw named('InvocationShutDown');
};
/** The wait times out at at, at once in a replay the engine starts then. */
const timedOutAt = (at) => async () => {
  clock = Math.max(clock, at);
  throw named('WaitTimedOut');
};
const completed = async () => ({
  payload: { submissionId: 'submission-1', status: 'completed', output: { verdict: 'safe' } },
});

const MINUTE = 60_000;

const SCENARIOS = {
  'shutdown-then-replay': (instance) => [
    () => invoke(instance, { startAt: 0 }, shutDownAt(0)),
    () => invoke(instance, { startAt: MINUTE / 2 }, completed),
  ],
  'deadline': (instance) => [() => invoke(instance, { startAt: 0 }, timedOutAt(MINUTE))],
  'shutdown-then-replayed-deadline': (instance) => [
    () => invoke(instance, { startAt: 0 }, shutDownAt(0)),
    () => invoke(instance, { startAt: MINUTE }, timedOutAt(MINUTE)),
  ],
  // The submission step took 5 s, so the wait's own timeout falls at 65 s.
  'shutdown-after-recorded-deadline': (instance) => [() => invoke(instance, { startAt: 0 }, shutDownAt(MINUTE + 2_000))],
  'seconds-timeout': (instance) => [
    () => invoke(instance, { startAt: 0, timeout: '30 seconds' }, shutDownAt(20_000)),
    () => invoke(instance, { startAt: 30_000, timeout: '30 seconds' }, timedOutAt(30_000)),
  ],
  'cancel-rejects': (instance) => [() => invoke(instance, { startAt: 0 }, timedOutAt(MINUTE))],
  'cancel-throws': (instance) => [() => invoke(instance, { startAt: 0 }, timedOutAt(MINUTE))],
};

const INSTANCES = {
  'shutdown-after-recorded-deadline': { submitMs: 5_000 },
  'cancel-rejects': { cancel: 'rejects' },
  'cancel-throws': { cancel: 'throws' },
};

export default {
  async fetch(request) {
    const scenario = new URL(request.url).pathname.slice(1);
    const instance = createInstance(INSTANCES[scenario]);
    const invocations = [];
    for (const invocation of SCENARIOS[scenario](instance)) invocations.push(await invocation());
    return Response.json(invocations);
  },
};
`;

const invocationsSchema = z.array(z.union([
  z.object({ answer: z.object({ verdict: z.string() }), submissions: z.array(z.string()) }),
  z.object({
    error: z.object({ name: z.string(), submissionId: z.string().nullable(), cause: z.string().nullable(), related: z.array(z.string()) }),
    submissions: z.array(z.string()),
  }),
]));

/** Think's error for a wait that ended, with the wait's own error as its cause. */
function promptWaitEnded(cause: string, related: readonly string[] = []) {
  return { name: 'ThinkPromptTimeoutError', submissionId: 'submission-1', cause, related };
}

let miniflare: Miniflare;

/** Node built-ins some SDK dependencies import without the `node:` prefix, which `nodejs_compat` serves. */
const UNPREFIXED_BUILTINS = ['async_hooks', 'buffer', 'crypto', 'events', 'path', 'stream', 'util'];

// Bundling the installed Think and booting workerd is real work, which a
// machine the root check loads can stretch past the default hook timeout.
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
  await miniflare.ready;
}, 120_000);

/** Each scenario runs several Workflow invocations in workerd: real work a loaded machine stretches, not a wait. */
const SCENARIO_TIMEOUT_MS = 60_000;

afterAll(async () => {
  await miniflare?.dispose();
});

async function run(scenario: string) {
  const response = await miniflare.dispatchFetch(`http://probe/${scenario}`);
  return invocationsSchema.parse(await response.json());
}

it('leaves the submission running when the invocation shuts down before the deadline, and the replay resumes it', async () => {
  // The replay waits for the one submission the first invocation made.
  await expect(run('shutdown-then-replay')).resolves.toEqual([
    { error: promptWaitEnded('InvocationShutDown'), submissions: ['running'] },
    { answer: { verdict: 'safe' }, submissions: ['running'] },
  ]);
}, SCENARIO_TIMEOUT_MS);

it.each([
  ['the wait times out in the invocation that submitted', 'deadline', 'WaitTimedOut'],
  ['the wait times out in a replay, from the deadline the first invocation recorded', 'shutdown-then-replayed-deadline', 'WaitTimedOut'],
  // Think's submission step lies between the recorded deadline and the wait's own timeout.
  ['the invocation shuts down after the recorded deadline, before the wait\'s own timeout', 'shutdown-after-recorded-deadline', 'InvocationShutDown'],
])('cancels the submission when %s', async (_when, scenario, cause) => {
  const invocations = await run(scenario);

  expect(invocations.at(-1)).toEqual({ error: promptWaitEnded(cause), submissions: ['aborted'] });
}, SCENARIO_TIMEOUT_MS);

it('measures a deadline given in seconds', async () => {
  await expect(run('seconds-timeout')).resolves.toEqual([
    { error: promptWaitEnded('InvocationShutDown'), submissions: ['running'] },
    { error: promptWaitEnded('WaitTimedOut'), submissions: ['aborted'] },
  ]);
}, SCENARIO_TIMEOUT_MS);

it.each([
  ['rejects', 'cancel-rejects', 'CancelRejected'],
  ['throws before it returns', 'cancel-throws', 'CancelThrown'],
])('ends with Think\'s timeout and the lost cancellation when it %s', async (_how, scenario, lost) => {
  await expect(run(scenario)).resolves.toEqual([
    { error: promptWaitEnded('WaitTimedOut', [lost]), submissions: ['running'] },
  ]);
}, SCENARIO_TIMEOUT_MS);
