import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { exitCodeFor } from './envelope';
import type { CommandRegistry } from './registry';
import { command } from './registry';
import { probeOperation, runCli } from './supervisor';
import { importDeclaration } from './declarations';
import { fixtureEachContract } from './testing/fixture-each';
import { fixtureContract } from './testing/fixture-operation';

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

function cli(argv: readonly string[], options: Partial<Parameters<typeof runCli>[1]> = {}) {
  return runCli(argv, {
    registry,
    repositoryRoot,
    environment: { ...process.env, DAOYUAN_RUNS_DIR: runs },
    stdin: Readable.from([]),
    moduleOf,
    ...options,
  });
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
      data: { usage: 'daoyuan test fixture --mode <noisy|blocked|exit|hang|exit-code|composite> [--secret-value <value>]' },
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
