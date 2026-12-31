import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as z from 'zod';

/**
 * A Think Agent in workerd with the installed SDK, whose model holds its reply
 * until the test releases it. Its alarm records when each invocation ends, so
 * the test can see whether the invocation that started a turn waits for it.
 */
const PROBE_WORKER = `
import { Think } from '@cloudflare/think';
import { MockLanguageModelV4 } from 'ai/test';

/**
 * The model holds its reply until the test sets the Agent's release flag. A
 * flag in storage rather than a shared promise: workerd cancels continuations
 * of a promise whose creating request an object reset ended.
 */
async function heldUntilReleased(storage) {
  while (storage.kv.get('released') !== true) await scheduler.wait(20);
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function heldModel(agent) {
  return new MockLanguageModelV4({
    doStream: async () => {
      const { kv } = agent.ctx.storage;
      kv.put('model-calls', (kv.get('model-calls') ?? 0) + 1);
      await heldUntilReleased(agent.ctx.storage);
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'reply' });
            controller.enqueue({ type: 'text-delta', id: 'reply', delta: 'Reviewed.' });
            controller.enqueue({ type: 'text-end', id: 'reply' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
            controller.close();
          },
        }),
      };
    },
  });
}

export class Probe extends Think {
  getModel() { return heldModel(this); }

  /** What an attempt Agent's beforeTurn reads to date the turn's wait: the running submission. */
  async beforeTurn() {
    const [running] = await this.listSubmissions({ status: 'running', limit: 1 });
    this.ctx.storage.kv.put('turn-submission', running?.submissionId ?? null);
  }

  async alarm() {
    try {
      return await super.alarm();
    } finally {
      this.ctx.storage.kv.put('alarms-ended', (this.ctx.storage.kv.get('alarms-ended') ?? 0) + 1);
    }
  }

  async submit() {
    const submitted = await this.submitMessages(
      [{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Review the attempt.' }] }],
      { idempotencyKey: 'probe' },
    );
    return submitted.submissionId;
  }

  async state(submissionId) {
    const { kv } = this.ctx.storage;
    const submission = await this.inspectSubmission(submissionId);
    return {
      modelCalls: kv.get('model-calls') ?? 0,
      alarmsEnded: kv.get('alarms-ended') ?? 0,
      status: submission?.status ?? null,
      turnSubmission: kv.get('turn-submission') ?? null,
    };
  }

  release() { this.ctx.storage.kv.put('released', true); }

  reset() { this.ctx.abort('The test resets the object'); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, name, command] = url.pathname.split('/');
    const probe = env.PROBE.getByName(name);
    if (command === 'reset') {
      // The object's reset fails the call that caused it.
      await probe.reset().catch(() => undefined);
      return Response.json(null);
    }
    const body = command === 'submit' ? await probe.submit()
      : command === 'release' ? await probe.release()
        : await probe.state(url.searchParams.get('submission'));
    return Response.json(body ?? null);
  },
};
`;

const stateSchema = z.object({
  modelCalls: z.number(),
  alarmsEnded: z.number(),
  status: z.string().nullable(),
  turnSubmission: z.string().nullable(),
});

let miniflare: Miniflare;

/** Node built-ins some SDK dependencies import without the `node:` prefix, which `nodejs_compat` serves. */
const UNPREFIXED_BUILTINS = ['async_hooks', 'buffer', 'crypto', 'events', 'path', 'stream', 'util'];

// Bundling the installed Think and AI SDK and booting workerd is real work,
// which a machine the root check loads can stretch past the default hook timeout.
beforeAll(async () => {
  const bundled = await build({
    bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent',
    conditions: ['workerd', 'worker'], external: ['node:*', 'cloudflare:*', ...UNPREFIXED_BUILTINS],
    stdin: { contents: PROBE_WORKER, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'js', sourcefile: 'probe.js' },
    plugins: [{
      // The Agents SDK imports its optional shell only to run skill scripts, as Workshop's bundle also refuses.
      name: 'unavailable-just-bash',
      setup(esbuild) {
        // esbuild takes Go regular expressions, which have no `u` flag.
        esbuild.onResolve({ filter: new RegExp('^just-bash$') }, () => ({ path: 'just-bash', namespace: 'unavailable' }));
        esbuild.onLoad({ filter: new RegExp('.*'), namespace: 'unavailable' }, () => ({
          contents: 'export class Bash {} export function defineCommand() {}', loader: 'js',
        }));
      },
    }],
  });
  miniflare = new Miniflare(convertV4MiniflareOptions({
    name: 'think-submission', modules: true, script: bundled.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
    durableObjects: { PROBE: { className: 'Probe', useSQLite: true } },
  }));
  await miniflare.ready;
}, 120_000);

afterAll(async () => {
  await miniflare?.dispose();
});

async function call(agent: string, command: string, submissionId?: string) {
  const query = submissionId === undefined ? '' : `?submission=${submissionId}`;
  const response = await miniflare.dispatchFetch(`http://probe/${agent}/${command}${query}`);
  return response.json() as Promise<unknown>;
}

type ProbeState = z.infer<typeof stateSchema>;

/**
 * How long one step of the probe's real work in workerd (a turn reaching its
 * model, an alarm ending, a turn completing) may take on a machine the root
 * check loads; the polling loop this replaced allowed the same.
 */
const PROBE_PROGRESS_TIMEOUT_MS = 20_000;

/** A scenario runs several such steps of real workerd work, not a wait. */
const SCENARIO_TIMEOUT_MS = 60_000;

/** Reads the probe's state until it shows `done`, and returns that state. */
async function waitFor(agent: string, submissionId: string, done: (state: ProbeState) => boolean) {
  return vi.waitFor(async () => {
    const state = stateSchema.parse(await call(agent, 'state', submissionId));
    if (!done(state)) throw new Error(`The probe is at ${JSON.stringify(state)}`);
    return state;
  }, { timeout: PROBE_PROGRESS_TIMEOUT_MS });
}

/** Submits one turn and waits until its model call is held. */
async function heldTurn(agent: string) {
  const submissionId = z.string().parse(await call(agent, 'submit'));
  await waitFor(agent, submissionId, ({ modelCalls }) => modelCalls > 0);
  return submissionId;
}

it('ends the alarm that starts a submitted turn while the turn still runs', async () => {
  const submissionId = await heldTurn('handoff');

  // The turn's beforeTurn already lists its submission as running (attempt-agent.ts dates the wait from it).
  await expect(waitFor('handoff', submissionId, ({ alarmsEnded }) => alarmsEnded > 0))
    .resolves.toMatchObject({ status: 'running', turnSubmission: submissionId });
  await call('handoff', 'release');
  await expect(waitFor('handoff', submissionId, ({ status }) => status === 'completed'))
    .resolves.toMatchObject({ modelCalls: 1 });
}, SCENARIO_TIMEOUT_MS);

it('recovers a handed-off turn after its object resets', async () => {
  const submissionId = await heldTurn('reset');
  await waitFor('reset', submissionId, ({ alarmsEnded }) => alarmsEnded > 0);

  await call('reset', 'reset');
  await call('reset', 'release');
  await expect(waitFor('reset', submissionId, ({ status }) => status !== 'running'))
    .resolves.toMatchObject({ status: 'completed', modelCalls: 2 });
}, SCENARIO_TIMEOUT_MS);
