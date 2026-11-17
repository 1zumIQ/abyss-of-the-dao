import { runCommand } from '@daoyuan/cli/command';
import type { DeployProvision } from '@daoyuan/app-manifest/provisions';

import { runNotificationWrangler } from './run-wrangler';

/** The Notification Worker's dry-run deploy, which bundles it, for `deploy check`. */
export const notificationsDeploy = {
  async dryRun(target, context) {
    const result = await runNotificationWrangler(target, 'check', {
      environment: context.environment as NodeJS.ProcessEnv,
      runCommand,
      projectRoot: context.workspaceRoot,
    });
    return result.outdir ? { outdir: result.outdir } : {};
  },
} satisfies DeployProvision;
