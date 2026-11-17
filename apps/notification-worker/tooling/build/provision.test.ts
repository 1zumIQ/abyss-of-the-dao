import { access, chmod, copyFile, mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { notificationsDeploy } from './provision';

const SESSION_SECRET = `${'A'.repeat(43)}=`;

/**
 * A Notification Worker workspace whose `wrangler` records the working directory,
 * log level, arguments and the materialized config it was given, then exits with `exitCode`.
 */
async function workspace(exitCode = 0) {
  const root = await mkdtemp(join(tmpdir(), 'notification-worker-'));
  await copyFile(new URL('../../wrangler.jsonc', import.meta.url), join(root, 'wrangler.jsonc'));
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

function provisionContext(workspaceRoot: string) {
  return { workspaceRoot, repositoryRoot: tmpdir(), environment: { PATH: '/bin' }, log: () => undefined, signal: new AbortController().signal };
}

describe('notificationsDeploy', () => {
  it('dry-runs the Preview deploy with the materialized workspace config', async () => {
    const { root, invocation } = await workspace();
    await writeDeploymentInput(root);

    const result = await notificationsDeploy.dryRun('preview', provisionContext(root));

    expect(result).toEqual({ outdir: join(root, 'dist') });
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
  });

  it('runs no deploy without the deployment input and fails when the dry run fails', async () => {
    const missing = await workspace();
    // Plain operator errors with no code: the first names the file to create, the second
    // reports the fixture Wrangler's exit code.
    await expect(notificationsDeploy.dryRun('preview', provisionContext(missing.root)))
      .rejects.toThrow(join(missing.root, '.env.cloudflare.preview'));
    expect(await missing.ran()).toBe(false);

    const { root } = await workspace(1);
    await writeDeploymentInput(root);
    await expect(notificationsDeploy.dryRun('preview', provisionContext(root))).rejects.toThrow('failed with exit code 1');
  });
});
