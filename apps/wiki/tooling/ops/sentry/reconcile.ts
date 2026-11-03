import { blocked, defineOperation } from '@daoyuan/cli/operation';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';

import { reconcileWikiSentryRelease } from '../../cloudflare/sentry-release';
import { wikiSentryReconcileContract } from './contract';

/**
 * Plans, or with `apply` records, one already deployed release. The dry run
 * also resolves the Sentry credential, so a passing plan means `--apply` can write.
 */
export default defineOperation(wikiSentryReconcileContract, async (input, context) => {
  const configuration = await context.steps.run('resolve-credentials', async () => {
    try {
      return await readSentryUploadConfiguration(context.repositoryRoot, input.target, context.environment);
    } catch (error) {
      throw blocked('Sentry credentials are not configured (SENTRY_AUTH_TOKEN or .env.sentry-build-plugin)', {
        missing: ['SENTRY_AUTH_TOKEN'],
        cause: error,
      });
    }
  });
  const request = {
    target: input.target,
    version: input.version,
    commit: input.commit,
    deployedAt: new Date(input.deployedAt),
    ...(input.apply ? {} : { dryRun: true as const }),
  };
  const result = await context.steps.run(input.apply ? 'record-release' : 'plan-release', () => (
    reconcileWikiSentryRelease(request, recordSentryRelease, async () => configuration)
  ));
  return {
    status: 'passed',
    data: { ...result, organization: configuration.org, project: configuration.project },
  };
});
