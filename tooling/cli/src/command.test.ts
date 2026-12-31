import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runPromise } from '@daoyuan/effect-kit/run';
import { describe, expect, it } from 'vitest';

import { captureCommand, runCommand } from './command';
import { formatCliFailure } from './failure';

const options = { cwd: process.cwd(), environment: { ...process.env, CLOUDFLARE_API_TOKEN: 'private' } };

describe('runCommand', () => {
  it('says how the step ended and names it without its later arguments or environment', async () => {
    const run = (script: string) => runCommand(process.execPath, ['-e', script, 'private'], options);
    await expect(run('process.exit(0)')).resolves.toBeUndefined();
    await expect(run('process.exit(3)')).rejects.toMatchObject({ command: 'node -e', end: { reason: 'exited', exitCode: 3 } });
    await expect(run('process.kill(process.pid, "SIGTERM")')).rejects.toMatchObject({
      command: 'node -e', end: { reason: 'terminated', signal: 'SIGTERM' },
    });
  });

  it('separates a missing executable, without its path', async () => {
    const missing = await runCommand(join(tmpdir(), 'daoyuan-missing-command'), ['deploy', 'private'], options)
      .catch((error: unknown) => error);
    expect(missing).toMatchObject({ command: 'daoyuan-missing-command deploy', end: { reason: 'missing-executable' } });
    expect(formatCliFailure(missing, 'failed')).not.toMatch(/private|\/|ENOENT/u);
  });
});

describe('captureCommand', () => {
  const capture = (script: string, extra: Readonly<{ timeoutMs?: number; signal?: AbortSignal }> = {}) => (
    runPromise(captureCommand(process.execPath, ['-e', script], { ...options, timeoutMs: 30_000, ...extra }))
  );

  it('returns stdout, and keeps what a failed probe printed out of its error', async () => {
    await expect(capture('process.stdout.write("answer")')).resolves.toBe('answer');
    const failure = await capture('console.error("sntrys_private"); process.exit(4)').catch((error: unknown) => error);
    expect(failure).toMatchObject({ end: { reason: 'exited', exitCode: 4 } });
    expect(formatCliFailure(failure, 'failed')).not.toContain('sntrys_private');
  });

  it.each([
    ['timed-out', { timeoutMs: 100 }],
    ['interrupted', { signal: AbortSignal.abort() }],
  ])('tells a probe that %s from one that exited', async (reason, extra) => {
    await expect(capture('setInterval(() => {}, 1000)', extra)).rejects.toMatchObject({ end: { reason } });
  });
});
