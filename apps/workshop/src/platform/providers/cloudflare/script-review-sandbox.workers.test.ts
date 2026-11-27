import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  openWorkshopScriptReviewSandbox,
  WorkshopScriptReviewSandbox,
} from './script-review-sandbox';
import { WorkshopScriptReviewOutbound } from './agent-sandbox';

const mocks = vi.hoisted(() => ({ report: vi.fn() }));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const job = { operation: 'scan', code: 'eval(input);' } as const;

const exited = Object.freeze({
  stdout: new TextEncoder().encode('{"ok":true}').buffer,
  stderr: new ArrayBuffer(0),
  exitCode: 0,
});

function fakeContainer(options: Readonly<{ output?: (signal: AbortSignal) => Promise<typeof exited> }> = {}) {
  let running = false;
  const execs: { argv: string[]; options: ContainerExecOptions; stdin: Promise<string> }[] = [];
  const container = {
    get running() {
      return running;
    },
    images: { 'script-review': 'registry.cloudflare.com/account/script-review@sha256:abc' },
    start: vi.fn(() => {
      running = true;
    }),
    setInactivityTimeout: vi.fn(async () => undefined),
    destroy: vi.fn(async () => {
      running = false;
    }),
    exec: vi.fn(async (argv: string[], execOptions: ContainerExecOptions) => {
      const stdin = new Response(execOptions.stdin as ReadableStream).text();
      execs.push({ argv, options: execOptions, stdin });
      const output = options.output?.(execOptions.signal!) ?? Promise.resolve(exited);
      return { output: () => output, exitCode: output.then(({ exitCode }) => exitCode) };
    }),
  };
  return { container, execs };
}

function sandboxWith(container: unknown) {
  return new WorkshopScriptReviewSandbox({ container, id: { name: `${attemptId}/original_scan` } } as never, {} as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('runs each job in one offline container that it starts once', async () => {
  const { container, execs } = fakeContainer();
  const sandbox = sandboxWith(container);

  await expect(sandbox.run(job, 60_000)).resolves.toEqual({ kind: 'exited', exitCode: 0, stdout: '{"ok":true}' });
  await expect(sandbox.run(job, 60_000)).resolves.toMatchObject({ kind: 'exited' });
  expect(container.start).toHaveBeenCalledExactlyOnceWith({
    image: container.images['script-review'],
    instance: 'standard-1',
    enableInternet: false,
    entrypoint: ['sleep', 'infinity'],
  });
  expect(container.setInactivityTimeout).toHaveBeenCalledWith(300_000);
  expect(execs[0]).toMatchObject({
    argv: ['node', '--max-old-space-size=3072', '/opt/script-review/runner.ts'],
    options: { cwd: '/tmp', env: {}, user: '1000:1000', stderr: 'ignore' },
  });
  await expect(execs[0]!.stdin).resolves.toBe('{"schemaVersion":1,"data":{"operation":"scan","code":"eval(input);"}}');

  await sandbox.release();
  expect(container.destroy).toHaveBeenCalledOnce();
  await sandbox.release();
  expect(container.destroy).toHaveBeenCalledOnce();
});

it('reports a missing container runtime as unavailable', async () => {
  await expect(sandboxWith(undefined).run(job, 60_000)).resolves.toEqual({ kind: 'unavailable' });
  await expect(sandboxWith(undefined).release()).resolves.toBeUndefined();
});

it('kills a job past its deadline and reports the timeout', async () => {
  const { container } = fakeContainer({
    output: (signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }),
  });

  await expect(sandboxWith(container).run(job, 10)).resolves.toEqual({ kind: 'timed_out' });
});

it('never aborts a runner after it exited', async () => {
  vi.useFakeTimers();
  try {
    const { container, execs } = fakeContainer();

    await expect(sandboxWith(container).run(job, 60_000)).resolves.toMatchObject({ kind: 'exited' });
    vi.advanceTimersByTime(60_000);
    expect(execs[0]!.options.signal!.aborted).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('opens one instance per attempt stage and reports a failed release without failing the stage', async () => {
  const failure = new Error('Container already stopped');
  const stub = { run: vi.fn(), release: vi.fn(async () => { throw failure; }) };
  const namespace = { getByName: vi.fn(() => stub) };
  const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac32109';
  const input = { attemptId, submissionId, snapshotHash: 'b'.repeat(64), scriptEntryIds: [] };

  await expect(openWorkshopScriptReviewSandbox(namespace as never, input, 'original_scan', 'script-review-run').release())
    .resolves.toBeUndefined();
  expect(namespace.getByName).toHaveBeenCalledExactlyOnceWith(`${attemptId}/original_scan`);
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, expect.objectContaining({
    level: 'warning',
    operation: 'release_script_review_sandbox',
    actionId: attemptId,
    executionId: 'script-review-run',
    workItemId: submissionId,
  }));
});

/** A container whose processes stream output and exit, as an Agent's commands do. */
function commandContainer(run: (argv: string[]) => Readonly<{
  chunks?: readonly string[];
  exitCode?: number;
  hang?: boolean;
}> = () => ({})) {
  const execs: { argv: string[]; options: ContainerExecOptions; stdin: Promise<string> | null }[] = [];
  let running = true;
  const container = {
    get running() {
      return running;
    },
    images: { 'script-review': 'registry.cloudflare.com/account/script-review@sha256:abc' },
    start: vi.fn(() => {
      running = true;
    }),
    setInactivityTimeout: vi.fn(async () => undefined),
    interceptAllOutboundHttp: vi.fn(async () => undefined),
    interceptOutboundHttps: vi.fn(async () => undefined),
    destroy: vi.fn(async () => {
      running = false;
    }),
    exec: vi.fn(async (argv: string[], options: ContainerExecOptions) => {
      execs.push({
        argv,
        options,
        stdin: options.stdin === undefined ? null : new Response(options.stdin as ReadableStream).text(),
      });
      const { chunks = [], exitCode = 0, hang = false } = run(argv);
      const encoder = new TextEncoder();
      const stdout = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          if (!hang) controller.close();
        },
      });
      return { stdout, exitCode: hang ? new Promise<number>(() => undefined) : Promise.resolve(exitCode) };
    }),
  };
  return { container, execs };
}

function agentSandbox(container: unknown, objects: Readonly<Record<string, string>> = {}, id = attemptId) {
  const outbound = vi.fn(() => ({ fetch: vi.fn() }));
  const bucket = {
    get: vi.fn(async (key: string) => (objects[key] === undefined
      ? null
      : { body: new Blob([objects[key]!]).stream() })),
  };
  const sandbox = new WorkshopScriptReviewSandbox(
    {
      container,
      exports: { WorkshopScriptReviewOutbound: outbound },
      id: { name: `${id}/agent` },
      blockConcurrencyWhile: (run: () => Promise<void>) => run(),
    } as never,
    { WORKSHOP_PRIVATE_OBJECTS: bucket } as never,
  );
  return { sandbox, outbound, bucket };
}

const revision = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const archiveKey = `script-review/references/${revision}/sdk.tar.gz`;
const checkout = { attemptId, revision, archiveKey, allow: ['registry.npmjs.org'] };

it('starts an Agent sandbox offline, with every request intercepted, then unpacks the published SDK', async () => {
  const { container, execs } = commandContainer();
  const { sandbox, outbound } = agentSandbox(container, { [archiveKey]: 'archive-bytes' });

  await expect(sandbox.startCheckout(checkout)).resolves.toBe(true);
  // A retried step starts from nothing.
  expect(container.destroy).toHaveBeenCalledOnce();
  expect(container.start).toHaveBeenCalledExactlyOnceWith({
    image: container.images['script-review'],
    instance: 'standard-1',
    enableInternet: false,
    entrypoint: ['sleep', 'infinity'],
  });
  expect(outbound).toHaveBeenCalledExactlyOnceWith({ props: { attemptId, allow: ['registry.npmjs.org'] } });
  const handler = outbound.mock.results[0]!.value;
  expect(container.interceptAllOutboundHttp).toHaveBeenCalledExactlyOnceWith(handler);
  expect(container.interceptOutboundHttps).toHaveBeenCalledExactlyOnceWith('*', handler);
  expect(execs[0]).toMatchObject({ argv: ['sh', '-c', expect.stringContaining('update-ca-certificates')], options: { user: '0:0' } });
  expect(execs[1]).toMatchObject({
    argv: ['tar', '-xzf', '-', '--no-same-owner', '-C', '/workspace/sdk'],
    options: { user: '1000:1000' },
  });
  await expect(execs[1]!.stdin).resolves.toBe('archive-bytes');
});

it('reports a missing container runtime and fails a setup that cannot finish', async () => {
  await expect(agentSandbox(undefined).sandbox.startCheckout(checkout)).resolves.toBe(false);

  const missing = commandContainer();
  await expect(agentSandbox(missing.container).sandbox.startCheckout(checkout)).rejects.toThrow('archive');

  const failing = commandContainer(() => ({ chunks: ['pnpm: no lockfile'], exitCode: 1 }));
  const { sandbox } = agentSandbox(failing.container);
  await expect(sandbox.bootstrapCheckout()).rejects.toThrow('exited with 1: pnpm: no lockfile');
});

it('writes a material with its path as an argument, so a path never reaches the shell as code', async () => {
  const { container, execs } = commandContainer();
  const { sandbox } = agentSandbox(container);
  const path = '/workspace/review/scripts/$(id)/source.txt';
  await sandbox.writeMaterial(path, 'fetch(url);');
  expect(execs[0]!.argv.at(-1)).toBe(path);
  expect(execs[0]!.argv[2]).not.toContain('$(id)');
  await expect(execs[0]!.stdin).resolves.toBe('fetch(url);');
});

it('runs an Agent command with no secrets in its environment and returns its output', async () => {
  const { container, execs } = commandContainer(() => ({ chunks: ['one\n', 'two\n'], exitCode: 3 }));
  const { sandbox } = agentSandbox(container);

  await expect(sandbox.runCommand({ command: 'node scripts/scan.mjs a.js' })).resolves.toEqual({
    kind: 'exited',
    exitCode: 3,
    output: 'one\ntwo\n',
    truncated: false,
  });
  expect(execs[0]).toMatchObject({
    argv: ['timeout', '--kill-after=5s', '120s', 'bash', '-c', 'node scripts/scan.mjs a.js'],
    options: { cwd: '/workspace/sdk', user: '1000:1000', stderr: 'combined' },
  });
  expect(Object.keys(execs[0]!.options.env!).sort()).toEqual(['CI', 'HOME', 'NODE_EXTRA_CA_CERTS', 'PATH']);

  await sandbox.runCommand({ command: 'ls', cwd: '/workspace/review' });
  expect(execs[1]!.options.cwd).toBe('/workspace/review');
});

it('keeps only the start of very long output', async () => {
  const { container } = commandContainer(() => ({ chunks: ['a'.repeat(20 * 1024), 'b'.repeat(20 * 1024)] }));
  const { sandbox } = agentSandbox(container);
  const result = await sandbox.runCommand({ command: 'yes' });
  expect(result).toMatchObject({ kind: 'exited', truncated: true });
  expect(result.kind === 'exited' && result.output.length).toBe(32 * 1024);
});

it('reports a command its own deadline ended as timed out, with what it printed', async () => {
  const { container } = commandContainer(() => ({ chunks: ['partial'], exitCode: 124 }));
  const { sandbox } = agentSandbox(container);
  await expect(sandbox.runCommand({ command: 'sleep 999', timeoutSeconds: 1 }))
    .resolves.toEqual({ kind: 'timed_out', output: 'partial', truncated: false });
});

it.each([
  [attemptId, 30],
  [`${attemptId}-2`, 120],
] as const)('restores the turn lifetime for %s when the object restarts with its checkout still running', async (id, minutes) => {
  const { container } = commandContainer();
  const { sandbox } = agentSandbox(container, { [archiveKey]: 'sdk' }, id);
  await sandbox.startCheckout({ ...checkout, attemptId: id });
  expect(container.setInactivityTimeout).toHaveBeenLastCalledWith(minutes * 60_000);

  container.setInactivityTimeout.mockClear();
  agentSandbox(container, {}, id);
  expect(container.setInactivityTimeout).toHaveBeenCalledExactlyOnceWith(minutes * 60_000);
});

it('kills a command that outlives its deadline and keeps what it printed', async () => {
  vi.useFakeTimers();
  try {
    const { container, execs } = commandContainer(() => ({ chunks: ['partial'], hang: true }));
    const { sandbox } = agentSandbox(container);
    const pending = sandbox.runCommand({ command: 'sleep 999', timeoutSeconds: 1 });
    await vi.advanceTimersByTimeAsync(11_000);
    await expect(pending).resolves.toEqual({ kind: 'timed_out', output: 'partial', truncated: false });
    expect(execs[0]!.options.signal!.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('says when the container is gone rather than starting an empty one', async () => {
  const { container } = commandContainer();
  await container.destroy();
  const { sandbox } = agentSandbox(container);
  await expect(sandbox.runCommand({ command: 'ls' })).resolves.toMatchObject({
    kind: 'stopped',
    message: expect.stringContaining('will not come back'),
  });
  expect(container.start).not.toHaveBeenCalled();
  await expect(agentSandbox(undefined).sandbox.runCommand({ command: 'ls' })).resolves.toMatchObject({ kind: 'stopped' });
});

describe('the Agent sandbox outbound policy', () => {
  function outbound(id = attemptId) {
    return new WorkshopScriptReviewOutbound(
      { props: { attemptId: id, allow: ['registry.npmjs.org'] } } as never,
      {} as never,
    );
  }

  it.each([
    [attemptId, { event: 'script_review.sandbox_outbound', attemptId }],
    [`${attemptId}-0`, { event: 'wiki.sandbox_outbound', laneId: `${attemptId}-0` }],
  ] as const)('allows an SDK host, logs its checkout and checks redirects separately (%s)', async (id, identity) => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('package'));
    try {
      const response = await outbound(id).fetch(new Request('https://registry.npmjs.org/webcrack'));
      expect(await response.text()).toBe('package');
      expect(upstream.mock.calls[0]![1]).toEqual({ redirect: 'manual' });
      expect(JSON.parse(info.mock.calls[0]![0] as string)).toEqual({
        ...identity,
        method: 'GET',
        host: 'registry.npmjs.org',
        path: '/webcrack',
        allowed: true,
      });
    } finally {
      info.mockRestore();
      upstream.mockRestore();
    }
  });

  it.each([
    ['another host', 'https://evil.example/collect', 'GET'],
    ['an upload to an allowed host', 'https://registry.npmjs.org/-/publish', 'POST'],
  ])('refuses and logs %s', async (_case, url, method) => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const upstream = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await outbound().fetch(new Request(url, { method }));
      expect(response.status).toBe(403);
      expect(upstream).not.toHaveBeenCalled();
      expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({ allowed: false, method });
    } finally {
      info.mockRestore();
      upstream.mockRestore();
    }
  });
});
