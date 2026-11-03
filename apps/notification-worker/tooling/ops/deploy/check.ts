import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { relative } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { blocked, defineOperation } from '@daoyuan/cli/operation';

import { notificationDeploymentInputPath, runNotificationWrangler } from '../../cloudflare/run-wrangler';
import { notificationsDeployCheckContract } from './contract';

export default defineOperation(notificationsDeployCheckContract, async ({ target }, context) => {
  await context.steps.run('read-deployment-input', async () => {
    try {
      await access(notificationDeploymentInputPath(target, context.workspaceRoot), constants.R_OK);
    } catch {
      throw blocked(`apps/notification-worker/.env.cloudflare.${target} is missing or unreadable`, {
        missing: [`apps/notification-worker/.env.cloudflare.${target}`],
      });
    }
  });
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
      dryRun: true,
      ...(result.outdir ? { outdir: relative(context.repositoryRoot, result.outdir) } : {}),
    },
  };
});
