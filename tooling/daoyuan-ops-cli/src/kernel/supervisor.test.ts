import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Envelope } from './envelope';
import { exitCodeFor } from './envelope';
import type { CommandRegistry } from './registry';
import { command } from './registry';
import { probeOperation, runCli } from './supervisor';
import { importDeclaration } from './declarations';
import { fixtureEachContract } from './testing/fixture-each';
import { fixtureContract } from './testing/fixture-operation';
import { fixtureStreamContract } from './testing/fixture-stream';

const repositoryRoot = fileURLToPath(new URL('../../../..', import.meta.url)).replace(/\/$/u, '');
const registry: CommandRegistry = [command(['test', 'fixture'], fixtureContract)];

let runs: string;
beforeEach(async () => {
  runs = await mkdtemp(join(tmpdir(), 'daoyuan-runs-'));
});
afterEach(async () => {
  await rm(runs, { recursive: true, force: true });
});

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

describe('runCli', () => {
  it('keeps operation and child output out of the envelope and redacts the log', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'noisy', '--json']);

    expect(envelope).toMatchObject({ status: 'passed', data: { workspace: join(repositoryRoot, 'tooling/daoyuan-ops-cli') } });
    const log = await readFile(join(repositoryRoot, envelope.logPath!), 'utf8');
    expect(log).toContain('console noise Bearer [Redacted]');
    expect(log).toContain('raw stdout noise');
    expect(log).toContain('inherited child noise');
    expect(log).not.toContain('secret-token-value');
  }, 30_000);

  it('maps outcome errors to statuses, exit codes and missing prerequisites', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'blocked']);

    expect(envelope).toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_API_TOKEN'] });
    expect(envelope.reason).toContain('Provider login is missing');
    expect(exitCodeFor(envelope.status)).toBe(2);
  }, 30_000);

  it('fails operations that exit without reporting or leave a failing exit code', async () => {
    expect(await cli(['test', 'fixture', '--mode', 'exit'])).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('exited with code 7'),
    });
    expect(await cli(['test', 'fixture', '--mode', 'exit-code'])).toMatchObject({
      status: 'failed',
      reason: 'Operation set exit code 4',
    });
  }, 30_000);

  it('stops at the first failed step and renders its debug command', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'composite']);

    expect(envelope).toMatchObject({
      status: 'failed',
      failedStep: 'second',
      debugCommand: 'daoyuan test fixture --mode blocked',
      steps: [
        { name: 'first', status: 'passed' },
        { name: 'second', status: 'failed', detail: expect.stringContaining('second step broke') },
      ],
    });
  }, 30_000);

  it('kills an operation that outlives its deadline', async () => {
    const envelope = await cli(['test', 'fixture', '--mode', 'hang']);

    expect(envelope).toMatchObject({ status: 'failed', reason: 'Deadline of 500 ms exceeded' });
  }, 30_000);

  it('answers usage errors, help and schema without running the operation', async () => {
    expect(await cli(['test', 'fixture', '--mode', 'unknown', '--extra'])).toMatchObject({
      status: 'failed',
      failedStep: 'parse-arguments',
      missing: ['--extra'],
      debugCommand: 'daoyuan schema test fixture',
    });
    expect(await cli(['test', 'fixture', '--help'])).toMatchObject({
      status: 'passed',
      data: { usage: 'daoyuan test fixture --mode <noisy|blocked|exit|hang|exit-code|composite|step-hang> [--secret-value <value>]' },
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
  }, 30_000);

  it('probes implementations against their registered contract', async () => {
    const probe = (contract: typeof fixtureContract) => probeOperation(contract, { repositoryRoot, environment: process.env, moduleOf });

    expect(await probe(fixtureContract)).toEqual({ status: 'passed' });
    expect(await probe({ ...fixtureContract, mutating: true })).toMatchObject({ status: 'failed' });
    expect(await probe({ ...fixtureContract, id: 'test.other' })).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('does not implement test.other'),
    });
  }, 30_000);
});

describe('runCli for each declared target', () => {
  const workspaces = ['alpha', 'beta'].map((name) => `tooling/daoyuan-ops-cli/src/kernel/testing/fixture-${name === 'alpha' ? 'app' : 'beta'}`);
  const each = async (argv: readonly string[]) => cli(['test', 'each', ...argv], {
    registry: [command(['test', 'each'], fixtureEachContract)],
    declarations: await Promise.all(workspaces.map(async (workspace) => ({
      workspace,
      declaration: await importDeclaration(repositoryRoot, workspace),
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
  }, 30_000);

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
  }, 30_000);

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
  }, 30_000);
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
  }, 30_000);
});

describe('persisted run outcomes', () => {
  async function outcome(envelope: Awaited<ReturnType<typeof cli>>) {
    return JSON.parse(await readFile(join(repositoryRoot, envelope.outcomePath!), 'utf8')) as Record<string, unknown>;
  }

  it('records the final envelope of passed, blocked and failed runs', async () => {
    for (const mode of ['noisy', 'blocked', 'composite'] as const) {
      const envelope = await cli(['test', 'fixture', '--mode', mode]);
      expect(await outcome(envelope)).toMatchObject({
        version: 1,
        runId: envelope.runId,
        state: 'finished',
        steps: envelope.steps,
        envelope: { status: envelope.status, ...(envelope.debugCommand ? { debugCommand: envelope.debugCommand } : {}) },
      });
    }
  }, 60_000);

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
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    const exited = new Promise<number | null>((resolvePromise) => child.once('exit', resolvePromise));

    const { readdir } = await import('node:fs/promises');
    let progress: Record<string, unknown> | undefined;
    for (let attempt = 0; attempt < 200 && (progress?.currentStep !== 'waiting' || !stderr.includes('Waiting for the next package')); attempt += 1) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
      const [id] = await readdir(runs);
      if (!id) continue;
      try {
        progress = JSON.parse(await readFile(join(runs, id, 'outcome.json'), 'utf8')) as Record<string, unknown>;
      } catch {
        // Not written yet; a partially written file is never visible.
      }
    }
    try {
      expect(progress).toMatchObject({ state: 'running', currentStep: 'waiting', steps: [{ name: 'first', status: 'passed' }] });
      expect(stdout).toBe('');
      expect(stderr).toContain('Waiting for the next package');
      expect(stderr).not.toContain('secret-token-value');
    } catch (error) {
      child.kill('SIGKILL');
      throw error;
    }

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
  }, 60_000);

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
    const { readdir } = await import('node:fs/promises');
    expect(await readdir(runs)).toEqual([]);
  }, 30_000);

  it('exits with the failure status code', async () => {
    const { output, exited } = await spawnStream('fail');

    expect((await exited).code).toBe(1);
    expect(output.stdout).toBe('');
  }, 30_000);

  it('stops on SIGINT with that signal and lets the command finish', async () => {
    // Its own process group, so the test can signal the group as a terminal does.
    const { child, output, exited } = await spawnStream('wait', { detached: true });
    for (let attempt = 0; attempt < 200 && !output.stdout.includes('waiting'); attempt += 1) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
    }
    try {
      expect(output.stdout).toContain('waiting');
    } catch (error) {
      process.kill(-child.pid!, 'SIGKILL');
      throw error;
    }

    process.kill(-child.pid!, 'SIGINT');
    expect((await exited).signal).toBe('SIGINT');
    expect(output.stdout).toContain('stopping');
  }, 30_000);

  /** The stream's exit, or `undefined` when it has not exited within 15 s. */
  async function exitWithin15s(exited: Promise<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<undefined>((resolvePromise) => {
      timer = setTimeout(() => resolvePromise(undefined), 15_000);
    });
    try {
      return await Promise.race([exited, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  it('relays SIGTERM sent to the CLI alone through the command to its child', async () => {
    const { child, output, exited } = await spawnStream('relay');
    for (let attempt = 0; attempt < 200 && !output.stdout.includes('child waiting'); attempt += 1) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
    }
    try {
      expect(output.stdout).toContain('child waiting');
    } catch (error) {
      child.kill('SIGKILL');
      throw error;
    }

    // Signals the CLI process only, not its group.
    child.kill('SIGTERM');
    const stopped = await exitWithin15s(exited);
    if (stopped === undefined) child.kill('SIGKILL');
    expect(stopped?.signal).toBe('SIGTERM');
    expect(output.stdout).toContain('child stopping');
  }, 30_000);

  it('stops a command on a group SIGTERM, as Playwright sends it', async () => {
    const { child, output, exited } = await spawnStream('relay', { detached: true });
    for (let attempt = 0; attempt < 200 && !output.stdout.includes('child waiting'); attempt += 1) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
    }
    try {
      expect(output.stdout).toContain('child waiting');
    } catch (error) {
      process.kill(-child.pid!, 'SIGKILL');
      throw error;
    }

    process.kill(-child.pid!, 'SIGTERM');
    const stopped = await exitWithin15s(exited);
    if (stopped === undefined) process.kill(-child.pid!, 'SIGKILL');
    expect(stopped?.signal).toBe('SIGTERM');
    expect(output.stdout).toContain('child stopping');
  }, 30_000);

  it('answers help and usage errors with an envelope', async () => {
    const options = { registry: [command(['test', 'stream'], fixtureStreamContract)], moduleOf: () => streamModule };

    expect(await cli(['test', 'stream', '--help'], options)).toMatchObject({ status: 'passed' });
    expect(await cli(['test', 'stream', '--bogus'], options)).toMatchObject({ status: 'failed', failedStep: 'parse-arguments' });
  });
});
