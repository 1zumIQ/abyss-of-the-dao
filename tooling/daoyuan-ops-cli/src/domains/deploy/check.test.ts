import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import type { WorkerDeclaration } from '@daoyuan/app-manifest/declaration';
import type { DeployProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import check from './check';
import { invalidDeploymentVariables } from './deployment-input';
import { runPromise } from '@daoyuan/effect-kit/run';

const invalidInput = new Error('Invalid Cloudflare Workshop deployment input:\n- CLOUDFLARE_ACCOUNT_ID\n- PUBLIC_SITE_ORIGIN');

function subject(deploy: DeployProvision, worker: Partial<WorkerDeclaration> = {}) {
  return {
    name: 'alpha',
    worker: {
      name: 'alpha',
      workers: { preview: 'alpha-preview', production: 'alpha' },
      deploy: { load: async () => deploy },
      ...worker,
    },
  };
}

/** A repository with `apps/alpha` as the Worker's workspace. */
async function repository() {
  const repositoryRoot = await mkdtemp(join(tmpdir(), 'daoyuan-deploy-'));
  const workspaceRoot = join(repositoryRoot, 'apps/alpha');
  await mkdir(workspaceRoot, { recursive: true });
  return { repositoryRoot, workspaceRoot };
}

describe('invalidDeploymentVariables', () => {
  it('reads the variable names of an invalid-input error only', () => {
    expect(invalidDeploymentVariables(invalidInput)).toEqual(['CLOUDFLARE_ACCOUNT_ID', 'PUBLIC_SITE_ORIGIN']);
    expect(invalidDeploymentVariables(new Error('Invalid Cloudflare deployment input:\n- KV_REST_API_URL'))).toEqual(['KV_REST_API_URL']);
    expect(invalidDeploymentVariables(new Error('connect ECONNREFUSED'))).toBeNull();
    expect(invalidDeploymentVariables('Invalid Cloudflare deployment input:')).toBeNull();
  });
});

describe('deploy.check', () => {
  it('blocks before the build without the declared env file', async () => {
    const build = vi.fn(async () => undefined);
    const roots = await repository();
    const { context, steps } = await createTestCapabilityContext(
      subject({ build, dryRun: async () => ({}) }, { deploymentInput: 'cloudflare-env-file' }),
      roots,
    );
    await expect(runPromise(check.run({ target: 'preview' }, context))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/alpha/.env.cloudflare.preview'],
    });
    expect(steps.map((step) => step.name)).toEqual(['read-deployment-input']);
    expect(build).not.toHaveBeenCalled();
  });

  it('blocks on invalid input with the variable names, never the parser message', async () => {
    const roots = await repository();
    const readInput = vi.fn(async () => {
      throw new TypeError('Invalid URL: https://secret.example');
    });
    const failing = await createTestCapabilityContext(subject({ readInput, dryRun: async () => ({}) }), roots);
    const failure = await runPromise(check.run({ target: 'preview' }, failing.context)).catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 'blocked', missing: ['apps/alpha/.env.cloudflare.preview'] });
    expect(String((failure as Error).message)).not.toContain('secret.example');

    const build = vi.fn(async () => {
      throw invalidInput;
    });
    const invalid = await createTestCapabilityContext(subject({ build, dryRun: async () => ({}) }), roots);
    await expect(runPromise(check.run({ target: 'preview' }, invalid.context))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['CLOUDFLARE_ACCOUNT_ID', 'PUBLIC_SITE_ORIGIN'],
    });
    expect(invalid.steps.map((step) => [step.name, step.status])).toEqual([
      ['read-deployment-input', 'passed'],
      ['build', 'blocked'],
    ]);
  });

  it('skips the steps a Worker does not declare and reports the dry run', async () => {
    const roots = await repository();
    await writeFile(join(roots.workspaceRoot, '.env.cloudflare.production'), '');
    const { context, steps } = await createTestCapabilityContext(
      subject({ dryRun: async () => ({ outdir: join(roots.workspaceRoot, 'dist') }) }, { deploymentInput: 'cloudflare-env-file' }),
      roots,
    );
    expect(await runPromise(check.run({ target: 'production' }, context))).toEqual({
      status: 'passed',
      data: { target: 'production', worker: 'alpha', outdir: 'apps/alpha/dist' },
    });
    expect(steps.map((step) => [step.name, step.status])).toEqual([
      ['read-deployment-input', 'passed'],
      ['build', 'skipped'],
      ['verify-artifact', 'skipped'],
      ['dry-run', 'passed'],
    ]);
  });

  it('asserts the declared generated artifact before the dry run', async () => {
    const roots = await repository();
    const dryRun = vi.fn(async () => ({}));
    const { context, steps } = await createTestCapabilityContext(
      subject({ build: async () => undefined, dryRun }, { artifact: 'dist/server' }),
      roots,
    );
    await expect(runPromise(check.run({ target: 'preview' }, context))).rejects.toThrow();
    expect(steps.map((step) => [step.name, step.status])).toEqual([
      ['read-deployment-input', 'passed'],
      ['build', 'passed'],
      ['verify-artifact', 'failed'],
    ]);
    expect(dryRun).not.toHaveBeenCalled();
  });
});
