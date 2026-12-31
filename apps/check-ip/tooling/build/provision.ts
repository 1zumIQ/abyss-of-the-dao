import { runCommand } from '@daoyuan/cli/command';
import { workersDeployArguments } from '@daoyuan/workers-builds/artifact';
import type { DeployProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

/** Check IP has one environment and no secrets. */
const options = (context: ProvisionContext) => ({
  cwd: context.workspaceRoot,
  environment: { ...(context.environment as NodeJS.ProcessEnv), CLOUDFLARE_ENV: '' },
});

/** The Check IP Worker build and version-upload dry run, for `deploy check`. */
export const checkIpDeploy = {
  build: (_target, context) => runCommand('pnpm', ['exec', 'vinext', 'build'], options(context)),
  async dryRun(_target, context) {
    await runCommand('pnpm', [
      'exec',
      'wrangler',
      ...workersDeployArguments({ projectRoot: context.workspaceRoot, label: 'Check IP' }, 'upload'),
      '--dry-run',
    ], options(context));
    return {};
  },
} satisfies DeployProvision;
