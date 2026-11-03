import { runCommand } from '@daoyuan/cli/command';
import { defineOperation } from '@daoyuan/cli/operation';
import { checkIpDeployCheckContract } from '@daoyuan/ops-cli/contracts/deploy';

import { assertCheckIpWorkersBuildArtifact, CHECK_IP_WORKER_NAME } from '../../cloudflare/workers-builds';

/** Check IP has one environment and no secrets: build the Worker, then dry-run its version upload. */
export default defineOperation(checkIpDeployCheckContract, async (_input, context) => {
  const environment = { ...(context.environment as NodeJS.ProcessEnv), CLOUDFLARE_ENV: '' };
  const options = { cwd: context.workspaceRoot, environment };
  await context.steps.run('build-worker', () => runCommand('pnpm', ['exec', 'vinext', 'build'], options));
  await context.steps.run('verify-artifact', assertCheckIpWorkersBuildArtifact);
  await context.steps.run('dry-run-deploy', () => runCommand('pnpm', [
    'exec',
    'wrangler',
    'versions',
    'upload',
    '--dry-run',
    '--config',
    'dist/server/wrangler.json',
    '--keep-vars',
  ], options));
  return { status: 'passed', data: { app: 'check-ip', worker: CHECK_IP_WORKER_NAME } };
});
