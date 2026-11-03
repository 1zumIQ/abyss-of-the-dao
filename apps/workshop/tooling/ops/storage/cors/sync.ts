import { defineOperation } from '@daoyuan/cli/operation';
import { storageCorsSyncContract } from '@daoyuan/ops-cli/contracts/storage';

import {
  createWranglerCorsDependencies,
  syncBucketCors,
} from '../../../storage/bucket-cors';
import { privateBucketCorsPolicy, privateBucketCorsTarget } from '../../../storage/sync-private-bucket-cors';
import { publicBucketCorsPolicy, publicBucketCorsTarget } from '../../../storage/sync-public-bucket-cors';
import { workshopCloudflareCredentials } from '../credentials';

export default defineOperation(storageCorsSyncContract, async ({ target, scope, apply }, context) => {
  const credentials = await context.steps.run('resolve-credentials', () => workshopCloudflareCredentials(context, target));
  const selected = scope === 'private' ? privateBucketCorsTarget(target) : publicBucketCorsTarget(target);
  const configuration = {
    ...selected,
    policy: scope === 'private' ? privateBucketCorsPolicy(target) : publicBucketCorsPolicy(target),
    scope,
  };
  const dependencies = createWranglerCorsDependencies(configuration, {
    credentials: { CLOUDFLARE_ACCOUNT_ID: credentials.accountId, CLOUDFLARE_API_TOKEN: credentials.apiToken },
    baseEnvironment: context.environment,
    projectRoot: context.workspaceRoot,
    log: context.log.info,
  });
  const result = await context.steps.run(apply ? 'apply-cors' : 'plan-cors', () => (
    syncBucketCors(configuration, apply, dependencies)
  ));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
});
