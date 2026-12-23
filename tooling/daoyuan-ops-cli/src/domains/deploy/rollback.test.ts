import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import rollback from './rollback';
import { runPromise } from '@daoyuan/effect-kit/run';

const version = '123e4567-e89b-42d3-a456-426614174000';
const subject = {
  name: 'wiki',
  worker: {
    name: 'wiki',
    workers: { preview: 'daoyuan-wiki-preview', production: 'daoyuan-wiki' },
    deploymentInput: 'cloudflare-env-file' as const,
    deploy: { load: () => Promise.reject(new Error('not loaded')) },
  },
};

/** A Worker workspace whose `wrangler` records its arguments and account. */
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'daoyuan-rollback-'));
  await mkdir(join(root, 'node_modules/.bin'), { recursive: true });
  const record = join(root, 'wrangler-invocation');
  const wrangler = join(root, 'node_modules/.bin/wrangler');
  await writeFile(wrangler, ['#!/bin/sh', `echo "$CLOUDFLARE_ACCOUNT_ID $*" > '${record}'`].join('\n'));
  await chmod(wrangler, 0o755);
  return { root, invocation: () => readFile(record, 'utf8').then((line) => line.trim()) };
}

describe('deploy.rollback', () => {
  it('reports the Worker and version without --apply', async () => {
    const { context, steps } = await createTestCapabilityContext(subject);
    expect(await runPromise(rollback.run({ target: 'preview', worker: 'wiki', version, apply: false }, context))).toEqual({
      status: 'passed',
      data: { target: 'preview', worker: 'daoyuan-wiki-preview', version, applied: false },
    });
    expect(steps).toMatchObject([{ name: 'apply-rollback', status: 'skipped' }]);
  });

  it('blocks an applied rollback without the declared env file', async () => {
    const { root, invocation } = await workspace();
    const { context } = await createTestCapabilityContext(subject, { workspaceRoot: root, repositoryRoot: tmpdir() });
    await expect(runPromise(rollback.run({ target: 'preview', worker: 'wiki', version, apply: true }, context))).rejects.toMatchObject({
      status: 'blocked',
    });
    await expect(invocation()).rejects.toThrow();
  });

  it.each([
    ['no account variable', {}],
    ['an empty account variable', { CLOUDFLARE_ACCOUNT_ID: '' }],
  ])('rolls the declared Worker back by name with the account from its env file given %s', async (_name, variables) => {
    const { root, invocation } = await workspace();
    await writeFile(join(root, '.env.cloudflare.production'), `CLOUDFLARE_ACCOUNT_ID=${'a'.repeat(32)}\n`);
    const { context } = await createTestCapabilityContext(subject, { workspaceRoot: root, environment: { PATH: '/bin', ...variables } });

    expect(await runPromise(rollback.run({ target: 'production', worker: 'wiki', version, apply: true }, context))).toMatchObject({
      status: 'passed',
      data: { worker: 'daoyuan-wiki', applied: true },
    });
    expect(await invocation()).toBe(`${'a'.repeat(32)} rollback ${version} --name daoyuan-wiki --yes`);
  });
});
