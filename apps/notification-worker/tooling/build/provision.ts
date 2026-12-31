import type { DeployProvision } from '@daoyuan/app-manifest/provisions';
import { deployRouteWorker } from '@daoyuan/workers-builds/route-worker';

import { notificationRouteWorker } from './route-worker';

/** The Notification Worker's dry-run deploy, which bundles it, for `deploy check`. */
export const notificationsDeploy = {
  async dryRun(target, context) {
    const { outdir } = await deployRouteWorker(notificationRouteWorker, target, 'check', {
      environment: context.environment as NodeJS.ProcessEnv,
      projectRoot: context.workspaceRoot,
    });
    return outdir ? { outdir } : {};
  },
} satisfies DeployProvision;
