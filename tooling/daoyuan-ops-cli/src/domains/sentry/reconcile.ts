import { blocked } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';

import { defineOperation } from '../../kernel/operation';
import { sentryReconcileContract } from './contract';

/**
 * Plans, or with `apply` records, one already deployed release. The dry run
 * also resolves the Sentry credential, so a passing plan means `--apply` can write.
 */
export default defineOperation(sentryReconcileContract, async (input, context) => {
  const configuration = await context.steps.run('resolve-credentials', async () => {
    try {
      return await readSentryUploadConfiguration(context.repositoryRoot, input.target, context.environment);
    } catch {
      throw blocked('Sentry credentials are not configured (SENTRY_AUTH_TOKEN or .env.sentry-build-plugin)', {
        missing: ['SENTRY_AUTH_TOKEN'],
      });
    }
  });
  const deployedAt = new Date(input.deployedAt);
  const result = { target: input.target, version: input.version, commit: input.commit, deployedAt: deployedAt.toISOString() };
  await context.steps.run(input.apply ? 'apply-release' : 'plan-release', async () => {
    // A dry run writes nothing to Sentry.
    if (input.apply) {
      await recordSentryRelease(configuration, input.version, input.target, { commit: input.commit, deployedAt });
    }
  });
  return {
    status: 'passed',
    data: { ...result, applied: input.apply, organization: configuration.org, project: configuration.project },
  };
});
