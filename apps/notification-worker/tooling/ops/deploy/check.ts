import { relative } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { defineOperation } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile } from '@daoyuan/cli/target';
import { notificationWorkerDeployCheckContract } from '@daoyuan/ops-cli/contracts/deploy';

import { runNotificationWrangler } from '../../cloudflare/run-wrangler';

export default defineOperation(notificationWorkerDeployCheckContract, async ({ target }, context) => {
  await context.steps.run('read-deployment-input', () => requireTargetEnvironmentFile({
    workspaceRoot: context.workspaceRoot,
    workspace: notificationWorkerDeployCheckContract.runtime.workspace,
    kind: 'cloudflare',
    target,
  }));
  const result = await context.steps.run('dry-run-deploy', () => runNotificationWrangler(target, 'check', {
    environment: context.environment,
    runCommand,
    projectRoot: context.workspaceRoot,
  }));
  return {
    status: 'passed',
    data: {
      app: 'notifications',
      target,
      worker: result.worker,
      ...(result.outdir ? { outdir: relative(context.repositoryRoot, result.outdir) } : {}),
    },
  };
});
