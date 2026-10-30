import { beforeEach, expect, it, vi } from 'vitest';

import {
  openWorkshopScriptReviewSandbox,
  WorkshopScriptReviewSandbox,
} from './script-review-sandbox';

const mocks = vi.hoisted(() => ({ report: vi.fn() }));

vi.mock('@daoyuan/workshop-observability/server', () => ({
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
  return new WorkshopScriptReviewSandbox({ container } as never, {} as never);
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
