import type { DeployProvision } from '@daoyuan/app-manifest/provisions';
import { deployRouteWorker } from '@daoyuan/workers-builds/route-worker';

import { ogRouteWorker } from './route-worker';

/** The OG Worker's dry-run deploy, which bundles it, for `deploy check`. */
export const ogDeploy = {
  async dryRun(target, context) {
    const { outdir } = await deployRouteWorker(ogRouteWorker, target, 'check', {
      environment: context.environment as NodeJS.ProcessEnv,
      projectRoot: context.workspaceRoot,
    });
    return outdir ? { outdir } : {};
  },
} satisfies DeployProvision;
