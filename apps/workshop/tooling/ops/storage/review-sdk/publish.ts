import { defineOperation } from '@daoyuan/cli/operation';
import { storageReviewSdkPublishContract } from '@daoyuan/ops-cli/contracts/storage';

import { publishReviewSdkWithWrangler } from '../../../script-review/publish-review-sdk';

/** Nothing reads a publication until an operator sets `sdk_revision` to its commit. */
export default defineOperation(storageReviewSdkPublishContract, async ({ target, commit, apply }, context) => {
  const publication = await context.steps.run(apply ? 'publish-sdk' : 'plan-sdk', () => (
    publishReviewSdkWithWrangler(target, commit, apply, { environment: context.environment, log: context.log.info })
  ));
  return { status: 'passed', data: { target, ...publication } };
});
