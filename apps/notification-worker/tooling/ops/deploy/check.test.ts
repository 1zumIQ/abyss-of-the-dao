import { copyFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it, vi } from 'vitest';

import check from './check';

vi.mock('@daoyuan/cli/command', () => ({ runCommand: vi.fn(async () => undefined) }));

describe('notifications.deploy.check', () => {
  it('blocks without the target deployment input', async () => {
    const { context } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(check.run({ target: 'preview', app: 'notifications' }, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/notification-worker/.env.cloudflare.preview'],
    });
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('dry-runs the deploy from the workspace input with the operation environment', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'notification-worker-'));
    await copyFile(new URL('../../../wrangler.jsonc', import.meta.url), join(workspaceRoot, 'wrangler.jsonc'));
    await writeFile(join(workspaceRoot, '.env.cloudflare.preview'), [
      `CLOUDFLARE_ACCOUNT_ID=${'a'.repeat(32)}`,
      'DAOYUAN_ENVIRONMENT=preview',
      `DAOYUAN_AUTH_SESSION_SECRET=${'A'.repeat(43)}=`,
    ].join('\n'));
    const { context, steps } = await createTestOperationContext({
      workspaceRoot,
      repositoryRoot: tmpdir(),
      environment: { PATH: '/bin' },
    });

    const result = await check.run({ target: 'preview', app: 'notifications' }, context);

    expect(result.status).toBe('passed');
    expect(result.data).toMatchObject({ worker: 'daoyuan-notifications-preview', dryRun: true });
    expect(steps.map((step) => [step.name, step.status])).toEqual([
      ['read-deployment-input', 'passed'],
      ['dry-run-deploy', 'passed'],
    ]);
    const [command, arguments_, options] = vi.mocked(runCommand).mock.calls[0]!;
    expect(command).toBe(join(workspaceRoot, 'node_modules/.bin/wrangler'));
    expect(arguments_.slice(0, 3)).toEqual(['deploy', '--dry-run', '--outdir']);
    expect(arguments_).toContain('--env=preview');
    expect(options).toMatchObject({ cwd: workspaceRoot, environment: { PATH: '/bin', WRANGLER_LOG: 'error' } });
  });
});
