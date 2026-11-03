import { access, chmod, copyFile, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it } from 'vitest';

import check from './check';

const SESSION_SECRET = `${'A'.repeat(43)}=`;

/**
 * A Notification Worker workspace whose `wrangler` records the working directory,
 * log level, arguments and the materialized config it was given, then exits with `exitCode`.
 */
async function workspace(exitCode = 0) {
  const root = await mkdtemp(join(tmpdir(), 'notification-worker-'));
  await copyFile(new URL('../../../wrangler.jsonc', import.meta.url), join(root, 'wrangler.jsonc'));
  await mkdir(join(root, 'node_modules/.bin'), { recursive: true });
  const record = join(root, 'wrangler-invocation');
  const wrangler = join(root, 'node_modules/.bin/wrangler');
  await writeFile(wrangler, [
    '#!/bin/sh',
    `{ pwd; echo "$WRANGLER_LOG"; echo "$*"; } > '${record}.txt'`,
    'while [ "$#" -gt 0 ]; do',
    `  if [ "$1" = --config ]; then cat "$2" > '${record}.json'; fi`,
    '  shift',
    'done',
    `exit ${exitCode}`,
  ].join('\n'));
  await chmod(wrangler, 0o755);
  const invocation = async () => {
    const [cwd, logLevel, arguments_] = (await readFile(`${record}.txt`, 'utf8')).split('\n');
    return { cwd, logLevel, arguments: arguments_!.split(' '), config: JSON.parse(await readFile(`${record}.json`, 'utf8')) };
  };
  const ran = () => access(`${record}.txt`).then(() => true, () => false);
  return { root, invocation, ran };
}

async function writeDeploymentInput(root: string) {
  await writeFile(join(root, '.env.cloudflare.preview'), [
    `CLOUDFLARE_ACCOUNT_ID=${'a'.repeat(32)}`,
    'DAOYUAN_ENVIRONMENT=preview',
    `DAOYUAN_AUTH_SESSION_SECRET=${SESSION_SECRET}`,
  ].join('\n'));
}

describe('notification-worker.deploy.check', () => {
  it('blocks without the target deployment input and runs no deploy', async () => {
    const { root, ran } = await workspace();
    const { context } = await createTestOperationContext({ workspaceRoot: root, environment: { PATH: '/bin' } });

    await expect(check.run({ target: 'preview', app: 'notifications' }, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/notification-worker/.env.cloudflare.preview'],
    });
    expect(await ran()).toBe(false);
  });

  it('dry-runs the Preview deploy with the materialized workspace config', async () => {
    const { root, invocation } = await workspace();
    await writeDeploymentInput(root);
    const { context } = await createTestOperationContext({
      workspaceRoot: root,
      repositoryRoot: tmpdir(),
      environment: { PATH: '/bin' },
    });

    const result = await check.run({ target: 'preview', app: 'notifications' }, context);

    expect(result).toMatchObject({
      status: 'passed',
      data: { app: 'notifications', target: 'preview', worker: 'daoyuan-notifications-preview' },
    });
    const { cwd, logLevel, arguments: arguments_, config } = await invocation();
    expect(cwd).toBe(await realpath(root));
    // Wrangler would otherwise print the plaintext session secret in its binding table.
    expect(logLevel).toBe('error');
    expect(arguments_.slice(0, 3)).toEqual(['deploy', '--dry-run', '--outdir']);
    expect(arguments_).toContain('--env=preview');
    expect(config).toMatchObject({
      account_id: 'a'.repeat(32),
      env: { preview: { name: 'daoyuan-notifications-preview', vars: { DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET } } },
    });
    expect(JSON.stringify(result)).not.toContain(SESSION_SECRET);
  });

  it('fails when the dry run fails', async () => {
    const { root } = await workspace(1);
    await writeDeploymentInput(root);
    const { context } = await createTestOperationContext({ workspaceRoot: root, environment: { PATH: '/bin' } });

    await expect(check.run({ target: 'preview', app: 'notifications' }, context)).rejects.toThrow('wrangler deploy');
  });
});
