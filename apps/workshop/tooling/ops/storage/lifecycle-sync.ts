import { defineOperation } from '@daoyuan/cli/operation';

import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../../storage/sync-private-bucket-cors';
import {
  createCloudflareLifecycleClient,
  syncScriptReviewLifecycle,
} from '../../storage/sync-script-review-lifecycle';
import { storageLifecycleSyncContract } from './contract';
import { workshopCloudflareCredentials } from './credentials';

export default defineOperation(storageLifecycleSyncContract, async ({ target, apply }, context) => {
  const credentials = await context.steps.run('resolve-credentials', () => workshopCloudflareCredentials(context, target));
  const dependencies = {
    ...createCloudflareLifecycleClient({
      accountId: credentials.CLOUDFLARE_ACCOUNT_ID,
      bucket: WORKSHOP_PRIVATE_BUCKET_NAMES[target],
      token: credentials.CLOUDFLARE_API_TOKEN,
    }),
    log: context.log.info,
  };
  const result = await context.steps.run(apply ? 'apply-lifecycle' : 'plan-lifecycle', () => (
    syncScriptReviewLifecycle(target, apply, dependencies)
  ));
  return { status: 'passed', data: { ...result, applied: result.state === 'applied' } };
});
