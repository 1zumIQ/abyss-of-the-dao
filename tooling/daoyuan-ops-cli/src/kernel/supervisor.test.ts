import type { ChildProcess } from 'node:child_process';
import { unwatchFile, watchFile } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import type { Envelope } from './envelope';
import { exitCodeFor } from './envelope';
import type { CommandRegistry } from './registry';
import { command } from './registry';
import { probeOperation, probeOperations, runCli } from './supervisor';
import { importDeclaration } from './declarations';
import { fixtureEachContract } from './testing/fixture-each';
import { fixtureContract } from './testing/fixture-operation';
import { fixtureStreamContract } from './testing/fixture-stream';
import { startAtWallTime } from './testing/test-clock';
import { runPromise } from '@daoyuan/effect-kit/run';

const repositoryRoot = fileURLToPath(new URL('../../../..', import.meta.url)).replace(/\/$/u, '');
const registry: CommandRegistry = [command(['test', 'fixture'], fixtureContract)];

let runs: string;
/** Real CLI processes a test started; one a failing test leaves running is killed with its group. */
const started: Array<Readonly<{ child: ChildProcess; group: boolean }>> = [];
beforeEach(async () => {
  runs = await mkdtemp(join(tmpdir(), 'daoyuan-runs-'));
});
afterEach(async () => {
  for (const { child, group } of started.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    if (group && child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
    else child.kill('SIGKILL');
  }
  await rm(runs, { recursive: true, force: true });
});

/**
 * Resolves once the text `read` returns contains `text`, checked as `stream`
 * delivers output; rejects if the stream ends first, so a broken child fails
 * the test instead of waiting for its timeout.
 */
function untilOutput(stream: NodeJS.ReadableStream, read: () => string, text: string): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const check = () => {
      if (!read().includes(text)) return;
      stream.off('data', check);
      stream.off('end', ended);
      resolvePromise();
    };
    const ended = () => {
      stream.off('data', check);
      reject(new Error(`Output ended without ${JSON.stringify(text)}: ${read()}`));
    };
    stream.on('data', check);
    stream.once('end', ended);
    check();
  });
}

const fixtureModule = fileURLToPath(new URL('./testing/fixture-operation.ts', import.meta.url));
const moduleOf = () => fixtureModule;

async function cli(argv: readonly string[], options: Partial<Parameters<typeof runCli>[1]> = {}): Promise<Envelope> {
  const outcome = await runCli(argv, {
    registry,
    repositoryRoot,
    environment: { ...process.env, DAOYUAN_RUNS_DIR: runs },
    stdin: Readable.from([]),
    moduleOf,
    ...options,
  });
  if ('streamed' in outcome) throw new Error('unexpected streamed run');
  return outcome;
}

type FinishedMode = 'noisy' | 'blocked' | 'composite';
let finishedRunsDirectory: Promise<string> | undefined;
const finishedRuns = new Map<FinishedMode, Promise<Envelope>>();
/**
 * The one real run of a fixture mode that finishes on its own, shared by the
 * tests that read its envelope, log or outcome record. Its runs directory
 * outlives the per-test one, so its paths stay readable.
 */
function finishedRun(mode: FinishedMode): Promise<Envelope> {
  let run = finishedRuns.get(mode);
  if (run === undefined) {
    finishedRunsDirectory ??= mkdtemp(join(tmpdir(), 'daoyuan-finished-runs-'));
    run = finishedRunsDirectory.then((directory) => cli(['test', 'fixture', '--mode', mode, '--json'], {
      environment: { ...process.env, DAOYUAN_RUNS_DIR: directory },
    }));
    finishedRuns.set(mode, run);
  }
  return run;
}
afterAll(async () => {
  if (finishedRunsDirectory !== undefined) await rm(await finishedRunsDirectory, { recursive: true, force: true });
});

describe('runCli', () => {
  it('keeps operation and child output out of the envelope and redacts the log', async () => {
    const envelope = await finishedRun('noisy');

    expect(envelope).toMatchObject({ status: 'passed', data: {
      workspace: join(repositoryRoot, 'tooling/daoyuan-ops-cli'),
      // The worker's own loader setting never reaches a command the operation starts.
      loaderTsconfig: null,
    } });
    const log = await readFile(join(repositoryRoot, envelope.logPath!), 'utf8');
    expect(log).toContain('console noise Bearer [Redacted]');
    expect(log).toContain('raw stdout noise');
    expect(log).toContain('inherited child noise');
    expect(log).not.toContain('secret-token-value');
  });

  it('maps outcome errors to statuses, exit codes and missing prerequisites', async () => {
    const envelope = await finishedRun('blocked');

    expect(envelope).toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_API_TOKEN'] });
    expect(envelope.reason).toContain('Provider login is missing');
    expect(await readFile(join(repositoryRoot, envelope.logPath!), 'utf8'))
      .toMatch(/^\[cli\] operation blocked: .*Provider login is missing/mu);
    expect(exitCodeFor(envelope.status)).toBe(2);
  });

  it('reports a bug as the failed operation and logs its stack beside the envelope', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'bug']);

    expect(envelope).toMatchObject({ status: 'failed', reason: 'fixture bug' });
    const log = await readFile(join(repositoryRoot, envelope.logPath!), 'utf8');
    expect(log).toMatch(/TypeError: fixture bug\n\s+at .*tooling\/daoyuan-ops-cli\/src\/kernel\/testing\/fixture-operation\.ts/u);
    expect(log).not.toContain(repositoryRoot);
  });

  it('fails operations that exit without reporting or leave a failing exit code', async () => {
    expect(await cli(['test', 'fixture', '--mode', 'exit'])).toMatchObject({
      status: 'failed',
      reason: 'Operation worker exited with code 7 before reporting a result',
    });
    expect(await cli(['test', 'fixture', '--mode', 'killed'])).toMatchObject({
      status: 'failed',
      reason: 'Operation worker was terminated by SIGKILL before reporting a result',
    });
    expect(await cli(['test', 'fixture', '--mode', 'exit-code'])).toMatchObject({
      status: 'failed',
      reason: 'Operation set exit code 4',
    });
  });

  it('stops at the first failed step and renders its debug command', async () => {
    const envelope = await finishedRun('composite');

    expect(envelope).toMatchObject({
      status: 'failed',
      failedStep: 'second',
      debugCommand: 'daoyuan test fixture --mode blocked',
      steps: [
        { name: 'first', status: 'passed' },
        { name: 'second', status: 'failed', detail: expect.stringContaining('second step broke') },
      ],
    });
    expect(await readFile(join(repositoryRoot, envelope.logPath!), 'utf8'))
      .toMatch(/^\[cli\] step second failed after \d+ ms: second step broke$/mu);
  });

  describe('on its deadline', () => {
    let clock: TestRunner;
    let gate: string;
    beforeEach(async () => {
      clock = makeTestRunner();
      // The worker receives its deadline as wall-clock time.
      await startAtWallTime(clock);
      gate = await mkdtemp(join(tmpdir(), 'daoyuan-gate-'));
    });
    afterEach(async () => {
      await clock.dispose();
      await rm(gate, { recursive: true, force: true });
    });

    /**
     * Starts the fixture on the test clock and resolves once its worker runs
     * the step `waiting`, with the run's pending envelope.
     */
    async function startWaitingStep(mode: 'step-hang' | 'step-release'): Promise<Readonly<{ envelope: Promise<Envelope> }>> {
      const envelope = cli(['test', 'fixture', '--mode', mode], {
        runner: clock.runner,
        environment: { ...process.env, DAOYUAN_RUNS_DIR: runs, DAOYUAN_FIXTURE_RELEASE: join(gate, 'release') },
      });
      await runOutcomeOnceItShows(runs, (record) => record.currentStep === 'waiting');
      return { envelope };
    }

    it('kills a worker still running when the 500 ms deadline and 5 s grace have passed', async () => {
      const { envelope } = await startWaitingStep('step-hang');

      await clock.advance(5_500);

      expect(await envelope).toMatchObject({
        status: 'failed',
        reason: 'Deadline of 500 ms exceeded',
        steps: [{ name: 'first', status: 'passed' }, { name: 'waiting', status: 'failed', detail: 'Step did not finish' }],
      });
    });

    it('spares a worker that finishes before the grace period ends', async () => {
      const { envelope } = await startWaitingStep('step-release');

      await clock.advance(5_499);
      await writeFile(join(gate, 'release'), '');

      expect(await envelope).toMatchObject({ status: 'passed', steps: [{ name: 'waiting', status: 'passed' }] });
    });
  });

  it('answers usage errors, help and schema without running the operation', async () => {
    expect(await cli(['test', 'fixture', '--mode', 'unknown', '--extra'])).toMatchObject({
      status: 'failed',
      failedStep: 'parse-arguments',
      missing: ['--extra'],
      debugCommand: 'daoyuan schema test fixture',
    });
    expect(await cli(['test', 'fixture', '--help'])).toMatchObject({
      status: 'passed',
      data: { usage: 'daoyuan test fixture --mode <noisy|blocked|bug|exit|killed|hang|exit-code|composite|step-hang|step-release> [--secret-value <value>]' },
    });
    expect(await cli(['schema', 'test', 'fixture'])).toMatchObject({
      status: 'passed',
      data: { required: ['mode'], 'x-daoyuan': { operation: 'test.fixture' } },
    });
    expect(await cli(['test'])).toMatchObject({ status: 'passed', data: { commands: [{ command: 'daoyuan test fixture' }] } });
    expect(await cli(['nothing'])).toMatchObject({ status: 'failed', reason: 'Unknown command daoyuan nothing' });
  });

  it('refuses to run an implementation that differs from its registered contract', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'noisy'], {
      registry: [command(['test', 'fixture'], { ...fixtureContract, mutating: true })],
    });
    expect(envelope).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('test.fixture differs from its registered contract'),
    });
  });

  it('probes implementations against their registered contract', async () => {
    const options = { repositoryRoot, environment: process.env, moduleOf };
    // Contracts with distinct IDs share one probe worker.
    const probes = await runPromise(probeOperations([fixtureContract, { ...fixtureContract, id: 'test.other' }], options));

    expect(probes.get('test.fixture')).toEqual({ status: 'passed' });
    expect(await runPromise(probeOperation({ ...fixtureContract, mutating: true }, options))).toMatchObject({ status: 'failed' });
    expect(probes.get('test.other')).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('does not implement test.other'),
    });
  });
});

describe('runCli for each declared target', () => {
  const workspaces = ['alpha', 'beta'].map((name) => `tooling/daoyuan-ops-cli/src/kernel/testing/fixture-${name === 'alpha' ? 'app' : 'beta'}`);
  const each = async (argv: readonly string[]) => cli(['test', 'each', ...argv], {
    registry: [command(['test', 'each'], fixtureEachContract)],
    declarations: await Promise.all(workspaces.map(async (workspace) => ({
      workspace,
      declaration: await runPromise(importDeclaration(repositoryRoot, workspace)),
    }))),
    moduleOf: () => fileURLToPath(new URL('./testing/fixture-each.ts', import.meta.url)),
  });

  it('runs every target in its own workspace and skips targets without the environment', async () => {
    expect(await each(['--target', 'production'])).toMatchObject({
      status: 'passed',
      steps: [{ name: 'alpha/touch', status: 'passed' }, { name: 'beta/touch', status: 'passed' }],
      data: { targets: {
        alpha: { status: 'passed', data: { worker: 'alpha', workspace: join(repositoryRoot, workspaces[0]!) } },
        beta: { status: 'passed', data: { worker: 'beta', workspace: join(repositoryRoot, workspaces[1]!) } },
      } },
    });
    expect(await each(['--target', 'preview'])).toMatchObject({
      status: 'passed',
      steps: [{ name: 'beta/resolve-target', status: 'skipped' }, { name: 'alpha/touch', status: 'passed' }],
    });
  });

  it('checks every target read-only, stops a write at the first failure and reruns that target alone', async () => {
    expect(await each(['--target', 'production', '--fail', 'alpha'])).toMatchObject({
      status: 'failed',
      failedStep: 'alpha/touch',
      reason: expect.stringContaining('alpha: '),
      debugCommand: 'daoyuan test each --target production --worker alpha --fail alpha',
      steps: [{ name: 'alpha/touch', status: 'failed' }, { name: 'beta/touch', status: 'passed' }],
    });
    expect(await each(['--target', 'production', '--fail', 'alpha', '--apply'])).toMatchObject({
      status: 'failed',
      steps: [{ name: 'alpha/touch', status: 'failed' }, { name: 'beta/resolve-target', status: 'skipped' }],
    });
  });

  it('narrows to the named target and refuses one without the environment', async () => {
    expect(await each(['--target', 'production', '--worker', 'beta'])).toMatchObject({
      status: 'passed',
      steps: [{ name: 'beta/touch' }],
    });
    expect(await each(['--target', 'preview', '--worker', 'beta'])).toMatchObject({
      status: 'failed',
      failedStep: 'resolve-targets',
      reason: 'beta has no preview Worker',
    });
  });
});

describe('daoyuan bin', () => {
  it('emits one failed envelope when the CLI itself cannot start a run', async () => {
    const { execFile } = await import('node:child_process');
    const bin = fileURLToPath(new URL('../../bin/daoyuan.mjs', import.meta.url));
    const output = await new Promise<{ code: number | null; stdout: string }>((resolvePromise) => {
      const child = execFile(process.execPath, [bin, 'auth', 'whoami', '--target', 'preview'], {
        env: { ...process.env, DAOYUAN_RUNS_DIR: '/dev/null/runs' },
      }, (_error, stdout) => resolvePromise({ code: child.exitCode, stdout }));
    });

    expect(output.code).toBe(1);
    expect(output.stdout.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(output.stdout)).toMatchObject({ status: 'failed', failedStep: 'start-run' });
  });
});

/** Written into the watched directory to learn that the watch delivers changes. */
/** How often a status watch compares the file it watches; it notices every change, however late. */
const STATUS_INTERVAL_MS = 20;

/**
 * The outcome record of the one run under `runsDirectory` once `matches`
 * holds; records are replaced atomically, so every read is whole. It watches
 * file status rather than file-system events: macOS starts an event stream
 * some time after `watch` returns and never reports what was written before,
 * which on a busy machine lost the write this waits for.
 */
function runOutcomeOnceItShows(
  runsDirectory: string,
  matches: (record: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return new Promise((resolvePromise, reject) => {
    const watched = new Set<string>();
    let settled = false;
    const listener = () => { void check(); };
    const follow = (path: string) => {
      if (watched.has(path)) return;
      watched.add(path);
      watchFile(path, { interval: STATUS_INTERVAL_MS }, listener);
    };
    const settle = () => {
      settled = true;
      for (const path of watched) unwatchFile(path, listener);
    };
    const check = async () => {
      if (settled) return;
      try {
        const [id] = await readdir(runsDirectory);
        if (id === undefined) return;
        const outcomePath = join(runsDirectory, id, 'outcome.json');
        follow(outcomePath);
        const record = JSON.parse(await readFile(outcomePath, 'utf8')) as Record<string, unknown>;
        if (!matches(record) || settled) return;
        settle();
        resolvePromise(record);
      } catch (error) {
        // Not written yet: its status watch reads it again once it is.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        settle();
        reject(error as Error);
      }
    };
    follow(runsDirectory);
    void check();
  });
}

describe('persisted run outcomes', () => {
  async function outcome(envelope: Awaited<ReturnType<typeof cli>>) {
    return JSON.parse(await readFile(join(repositoryRoot, envelope.outcomePath!), 'utf8')) as Record<string, unknown>;
  }

  it('records the final envelope of passed, blocked and failed runs', async () => {
    for (const mode of ['noisy', 'blocked', 'composite'] as const) {
      const envelope = await finishedRun(mode);
      expect(await outcome(envelope)).toMatchObject({
        version: 1,
        runId: envelope.runId,
        state: 'finished',
        steps: envelope.steps,
        envelope: { status: envelope.status, ...(envelope.debugCommand ? { debugCommand: envelope.debugCommand } : {}) },
      });
    }
  });

  it('streams redacted progress before completion and records an interrupted outcome', async () => {
    const { spawn } = await import('node:child_process');
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
    const entry = fileURLToPath(new URL('./testing/fixture-cli.ts', import.meta.url));
    const child = spawn(process.execPath, ['--import', tsx, entry, 'test', 'fixture', '--mode', 'step-hang'], {
      env: { ...process.env, DAOYUAN_RUNS_DIR: runs },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    started.push({ child, group: false });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    const exited = new Promise<number | null>((resolvePromise) => child.once('exit', resolvePromise));

    await untilOutput(child.stderr, () => stderr, 'Waiting for the next package');
    const progress = await runOutcomeOnceItShows(runs, (record) => record.currentStep === 'waiting');

    expect(progress).toMatchObject({ state: 'running', currentStep: 'waiting', steps: [{ name: 'first', status: 'passed' }] });
    expect(stdout).toBe('');
    expect(stderr).not.toContain('secret-token-value');

    child.kill('SIGINT');
    expect(await exited).toBe(1);
    const envelope = JSON.parse(stdout) as Awaited<ReturnType<typeof cli>>;
    expect(envelope).toMatchObject({ status: 'failed', reason: 'Interrupted' });
    expect(await outcome(envelope)).toMatchObject({
      state: 'interrupted',
      steps: [{ name: 'first', status: 'passed' }, { name: 'waiting', status: 'failed', detail: 'Step did not finish' }],
      envelope: { status: 'failed', reason: 'Interrupted', debugCommand: 'daoyuan test fixture --mode step-hang' },
    });
    const log = await readFile(join(repositoryRoot, envelope.logPath!), 'utf8');
    expect(log).toContain('Waiting for the next package');
    expect(log).not.toContain('secret-token-value');
  });

  it('reports a running record whose supervisor is gone as interrupted', async () => {
    const { effectiveRunState } = await import('./run-outcome');
    const record = { version: 1 as const, runId: 'r', command: 'c', operation: 'o', startedAt: '', updatedAt: '', steps: [] };
    expect(effectiveRunState({ ...record, state: 'running', pid: process.pid })).toBe('running');
    expect(effectiveRunState({ ...record, state: 'running', pid: 2 ** 22 + 12_345 })).toBe('interrupted');
    expect(effectiveRunState({ ...record, state: 'finished', pid: 2 ** 22 + 12_345 })).toBe('finished');
  });
});

describe('streaming commands', () => {
  const streamModule = fileURLToPath(new URL('./testing/fixture-stream.ts', import.meta.url));

  async function spawnStream(mode: string, options: Readonly<{ detached?: boolean }> = {}) {
    const { spawn } = await import('node:child_process');
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
    const entry = fileURLToPath(new URL('./testing/fixture-stream-cli.ts', import.meta.url));
    const child = spawn(process.execPath, ['--import', tsx, entry, 'test', 'stream', '--mode', mode], {
      env: { ...process.env, DAOYUAN_RUNS_DIR: runs },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: options.detached ?? false,
    });
    started.push({ child, group: options.detached ?? false });
    const output = { stdout: '', stderr: '' };
    child.stdout.on('data', (chunk: Buffer) => { output.stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { output.stderr += chunk.toString(); });
    const exited = new Promise<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>>((resolvePromise) => {
      child.once('close', (code, signal) => resolvePromise({ code, signal }));
    });
    return { child, output, exited };
  }

  it('passes the terminal output through and writes no envelope or run', async () => {
    const { output, exited } = await spawnStream('print');

    expect(await exited).toEqual({ code: 0, signal: null });
    expect(output.stdout).toBe('stream stdout line\n');
    expect(output.stderr).toContain('stream stderr line');
    expect(await readdir(runs)).toEqual([]);
  });

  it('exits with the failure status code', async () => {
    const { output, exited } = await spawnStream('fail');

    expect((await exited).code).toBe(1);
    expect(output.stdout).toBe('');
  });

  it('stops on SIGINT with that signal and lets the command finish', async () => {
    // Its own process group, so the test can signal the group as a terminal does.
    const { child, output, exited } = await spawnStream('wait', { detached: true });
    await untilOutput(child.stdout, () => output.stdout, 'waiting');

    process.kill(-child.pid!, 'SIGINT');
    expect((await exited).signal).toBe('SIGINT');
    expect(output.stdout).toContain('stopping');
  });

  it('relays SIGTERM sent to the CLI alone through the command to its child', async () => {
    const { child, output, exited } = await spawnStream('relay');
    await untilOutput(child.stdout, () => output.stdout, 'child waiting');

    // Signals the CLI process only, not its group.
    child.kill('SIGTERM');
    expect((await exited).signal).toBe('SIGTERM');
    expect(output.stdout).toContain('child stopping');
  });

  it('stops a command on a group SIGTERM, as Playwright sends it', async () => {
    const { child, output, exited } = await spawnStream('relay', { detached: true });
    await untilOutput(child.stdout, () => output.stdout, 'child waiting');

    process.kill(-child.pid!, 'SIGTERM');
    expect((await exited).signal).toBe('SIGTERM');
    expect(output.stdout).toContain('child stopping');
  });

  it('answers help and usage errors with an envelope', async () => {
    const options = { registry: [command(['test', 'stream'], fixtureStreamContract)], moduleOf: () => streamModule };

    expect(await cli(['test', 'stream', '--help'], options)).toMatchObject({ status: 'passed' });
    expect(await cli(['test', 'stream', '--bogus'], options)).toMatchObject({ status: 'failed', failedStep: 'parse-arguments' });
  });
});
