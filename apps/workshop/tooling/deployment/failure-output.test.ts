import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { describe, expect, it } from 'vitest';

describe('deployment failure output', () => {
  it('keeps every aggregated failure and cause after the deployment outcome', () => {
    const registry = new Error('Registry Queue handoff failed', {
      cause: new Error('HTTP 500 from https://api.cloudflare.com/client/v4/queues?token=private'),
    });
    const sentry = new Error('Sentry release tracking failed', { cause: new Error('Authorization: Bearer sntrys_private') });
    const output = formatCliFailure(new AggregateError(
      [sentry, registry],
      'Worker was deployed, but Sentry release tracking and Registry Queue handoff failed',
    ), 'Workshop deployment command failed');

    expect(output.split('\n')).toEqual([
      'Worker was deployed, but Sentry release tracking and Registry Queue handoff failed',
      '  [1/2] Sentry release tracking failed',
      '    Cause: Authorization: Bearer [Redacted]',
      '  [2/2] Registry Queue handoff failed',
      '    Cause: HTTP 500 from https://api.cloudflare.com/client/v4/queues?[Redacted]',
    ]);
  });

  it('redacts secret assignments and bounds a cyclic cause chain', () => {
    const error = new Error('wrangler failed with CLOUDFLARE_API_TOKEN=abc123');
    error.cause = error;
    expect(formatCliFailure(error, 'failed')).toBe('wrangler failed with CLOUDFLARE_API_TOKEN=[Redacted]');
    expect(formatCliFailure(undefined, 'Workshop deployment command failed')).toBe('Workshop deployment command failed');
    expect(formatCliFailure(new Error('authorization: bearer abc.def'), 'failed')).toBe('authorization: bearer [Redacted]');
  });

  it('names the failed step without its later arguments or environment', async () => {
    const options = { cwd: process.cwd(), environment: { ...process.env, CLOUDFLARE_API_TOKEN: 'private' } };
    await expect(runCommand(process.execPath, ['-e', 'process.exit(0)'], options)).resolves.toBeUndefined();
    await expect(runCommand(process.execPath, ['-e', 'process.exit(3)', 'private'], options))
      .rejects.toThrow(/^Command node -e failed with exit code 3$/u);
    await expect(runCommand(process.execPath, ['-e', 'process.kill(process.pid, "SIGTERM")'], options))
      .rejects.toThrow(/^Command node -e terminated by SIGTERM$/u);
    const missing = runCommand(join(tmpdir(), 'daoyuan-missing-command'), ['deploy', 'private'], options);
    await expect(missing).rejects.toThrow(/^Command daoyuan-missing-command deploy could not start$/u);
    await expect(missing).rejects.toMatchObject({ cause: { code: 'ENOENT' } });
  });
});
