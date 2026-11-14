import { runCommand } from '@daoyuan/cli/command';
import type { DeployProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

import { readCloudflareDeploymentInput } from '../environment/cloudflare-environment';
import type { WorkshopDeploymentContext } from './contracts';
import { cloudflareDeploymentProvider } from './providers/cloudflare';

function deploymentContext(context: ProvisionContext): WorkshopDeploymentContext {
  return {
    // Workshop's ProcessEnv declares required names; the provider reads the environment as is.
    environment: context.environment as NodeJS.ProcessEnv,
    projectRoot: context.workspaceRoot,
    monorepoRoot: context.repositoryRoot,
    runCommand,
  };
}

/** The Workshop Cloudflare source preparation, build and deploy dry run, for `deploy check`. */
export const workshopDeploy = {
  // Fail before the build when `.env.cloudflare.<target>` plus the environment is incomplete.
  async readInput(target, context) {
    await readCloudflareDeploymentInput(context.workspaceRoot, target, context.environment);
  },
  build: (target, context) => cloudflareDeploymentProvider.prepare(deploymentContext(context), target),
  async dryRun(target, context) {
    await cloudflareDeploymentProvider.publish(deploymentContext(context), target, { dryRun: true });
    return {};
  },
} satisfies DeployProvision;
