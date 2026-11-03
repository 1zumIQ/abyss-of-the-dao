import { runCommand } from '@daoyuan/cli/command';
import { blocked, defineOperation } from '@daoyuan/cli/operation';
import { targetEnvironmentFileName } from '@daoyuan/cli/target';
import { workshopDeployCheckContract } from '@daoyuan/ops-cli/contracts/deploy';

import { runWorkshopDeployment } from '../../build/run-deployment';
import { readCloudflareDeploymentInput } from '../../environment/cloudflare-environment';

const INVALID_INPUT_PREFIX = 'Invalid Cloudflare Workshop deployment input:';

/**
 * The variables an invalid-input error names; those messages list variable
 * names only. `null` for any other failure.
 */
export function invalidWorkshopDeploymentVariables(error: unknown): readonly string[] | null {
  if (!(error instanceof Error) || !error.message.startsWith(INVALID_INPUT_PREFIX)) return null;
  return error.message.split('\n').slice(1).flatMap((line) => {
    const name = /^- ([A-Z][A-Z0-9_]*)$/u.exec(line)?.[1];
    return name ? [name] : [];
  });
}

export default defineOperation(workshopDeployCheckContract, async ({ target }, context) => {
  // Fail before the build when `.env.cloudflare.<target>` plus the environment is incomplete.
  await context.steps.run('read-deployment-input', async () => {
    try {
      await readCloudflareDeploymentInput(context.workspaceRoot, target, context.environment);
    } catch (error) {
      // Parser errors other than the variable list (an empty origin's URL
      // TypeError) can carry the offending value, so they are not chained.
      throw blocked(`Workshop ${target} Cloudflare deployment input is incomplete or invalid`, {
        missing: invalidWorkshopDeploymentVariables(error) ?? [targetEnvironmentFileName('apps/workshop', 'cloudflare', target)],
      });
    }
  });
  await context.steps.run('prepare-and-dry-run-deploy', () => runWorkshopDeployment(['verify', 'cloudflare', target], {
    // Workshop's ProcessEnv declares required names; the legacy entry passes process.env as is.
    environment: context.environment as NodeJS.ProcessEnv,
    projectRoot: context.workspaceRoot,
    monorepoRoot: context.repositoryRoot,
    runCommand,
  }));
  return { status: 'passed', data: { app: 'workshop', target } };
});
