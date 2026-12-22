import type { ScriptReviewProvision } from '@daoyuan/app-manifest/provisions';

import { publishAgentSdkWithWrangler } from '../agent-sdk/wrangler-publication';
import { workshopCloudflareCredentials } from '../storage/provision';
import { WORKSHOP_BUCKET_NAMES } from '../storage/bucket-names';
import { createCloudflareLifecycleClient, syncScriptReviewLifecycle } from '../storage/sync-script-review-lifecycle';
import { reviewSdkSource } from './publish-review-sdk';

/** Script Review storage, for `storage lifecycle sync` and `storage review-sdk publish`. */
export const workshopScriptReview = {
  credentials: workshopCloudflareCredentials,
  syncLifecycle({ target, apply, credentials }, context) {
    const dependencies = {
      ...createCloudflareLifecycleClient({
        ...credentials,
        bucket: WORKSHOP_BUCKET_NAMES.private[target],
      }),
      log: context.log,
    };
    return syncScriptReviewLifecycle(target, apply, dependencies);
  },
  // Nothing reads a publication until an operator sets `sdk_revision` to its commit.
  publishSdk: async ({ target, commit, apply }, context) => publishAgentSdkWithWrangler(reviewSdkSource, { target, commit, apply }, {
    credentials: await workshopCloudflareCredentials(target, context),
    environment: context.environment,
    log: context.log,
  }),
} satisfies ScriptReviewProvision;
