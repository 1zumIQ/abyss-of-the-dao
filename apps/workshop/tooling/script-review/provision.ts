import type { ScriptReviewProvision } from '@daoyuan/app-manifest/provisions';

import { workshopCloudflareCredentials } from '../storage/provision';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';
import { createCloudflareLifecycleClient, syncScriptReviewLifecycle } from '../storage/sync-script-review-lifecycle';
import { publishReviewSdkWithWrangler } from './publish-review-sdk';

/** Script Review storage, for `storage lifecycle sync` and `storage review-sdk publish`. */
export const workshopScriptReview = {
  credentials: workshopCloudflareCredentials,
  syncLifecycle({ target, apply, credentials }, context) {
    const dependencies = {
      ...createCloudflareLifecycleClient({
        accountId: credentials.accountId,
        bucket: WORKSHOP_PRIVATE_BUCKET_NAMES[target],
        token: credentials.apiToken,
      }),
      log: context.log,
    };
    return syncScriptReviewLifecycle(target, apply, dependencies);
  },
  // Nothing reads a publication until an operator sets `sdk_revision` to its commit.
  publishSdk: ({ target, commit, apply }, context) => (
    publishReviewSdkWithWrangler(target, commit, apply, { environment: context.environment, log: context.log })
  ),
} satisfies ScriptReviewProvision;
