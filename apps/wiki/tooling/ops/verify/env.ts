import { defineOperation } from '@daoyuan/cli/operation';
import { wikiVerifyEnvContract } from '@daoyuan/ops-cli/contracts/verify';

import { readProjectRuntimeEnv } from '../../runtime/runtime-env-loader';
import { validateRuntimeEnvironment } from '../../runtime/validate-runtime-env';

/** The Wiki runtime environment gate over env files read without mutating `process.env`. */
export default defineOperation(wikiVerifyEnvContract, async (_input, context) => {
  const { environment, loadedEnvFiles } = await context.steps.run('load-env-files', async () => (
    readProjectRuntimeEnv('production-build', context.workspaceRoot, context.environment)
  ));
  const issues = await context.steps.run('validate', async () => validateRuntimeEnvironment(environment));
  const data = { loadedEnvFiles, issues };
  return issues.length === 0
    ? { status: 'passed', data }
    : {
      status: 'failed',
      reason: `Runtime environment validation failed: ${issues.map(({ variable }) => variable).join(', ')}`,
      data,
    };
});
