import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { readTargetEnvironmentFile, requireTargetEnvironmentFile } from '@daoyuan/cli/target';

import { defineOperation } from '../../kernel/operation';
import { deployRollbackContract } from './contract';

/**
 * Rolls any declared Worker back by name. Wrangler runs outside the App so
 * no local config overrides the declared Worker; the account comes from the
 * environment or the Worker's `.env.cloudflare.<target>`.
 */
export default defineOperation(deployRollbackContract, async ({ target, version, apply }, context) => {
  const { worker } = context.subject;
  // Targets without a Worker for `target` fail before the run.
  const workerName = worker.workers[target]!;
  if (!apply) {
    context.steps.skip('apply-rollback', 'Dry run: pass --apply to roll back');
    return { status: 'passed', data: { target, worker: workerName, version, applied: false } };
  }
  const accountId = await context.steps.run('read-deployment-input', async () => {
    if (worker.deploymentInput === 'cloudflare-env-file') {
      const workspace = relative(context.repositoryRoot, context.workspaceRoot);
      await requireTargetEnvironmentFile({ workspaceRoot: context.workspaceRoot, workspace, kind: 'cloudflare', target });
    }
    return context.environment.CLOUDFLARE_ACCOUNT_ID
      ?? (await readTargetEnvironmentFile(context.workspaceRoot, 'cloudflare', target))?.CLOUDFLARE_ACCOUNT_ID;
  });
  await context.steps.run('apply-rollback', () => runCommand(
    join(context.workspaceRoot, 'node_modules/.bin/wrangler'),
    ['rollback', version, '--name', workerName, '--yes'],
    {
      cwd: tmpdir(),
      environment: {
        ...(context.environment as NodeJS.ProcessEnv),
        ...(accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {}),
        WRANGLER_LOG: 'error',
      },
    },
  ));
  return { status: 'passed', data: { target, worker: workerName, version, applied: true } };
});
