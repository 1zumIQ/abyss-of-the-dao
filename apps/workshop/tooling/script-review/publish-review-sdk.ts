import { AGENT_SDK_INSTRUCTIONS } from '@daoyuan/agent-runtime/sdk';
import {
  publishAgentSdk,
  type AgentSdkPublication,
  type AgentSdkPublishDependencies,
} from '@daoyuan/agent-runtime/sdk-publication';
import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';

import {
  agentSdkBucket,
  withWranglerSdkPublication,
  type AgentSdkCheckout,
} from '../agent-sdk/wrangler-publication';

type Target = 'preview' | 'production';

/** The review SDK repository: the Agent's review workspace receives its instructions and project documents. */
const REVIEW_SDK_CHECKOUT: AgentSdkCheckout = {
  directory: 'daoyuan-review-sdk',
  trustedPaths: [AGENT_SDK_INSTRUCTIONS, 'docs'],
};

/**
 * Publishes one review SDK commit to a deployment's private bucket, through
 * the shared SDK publication. Nothing reads it until an operator names it as
 * Script Review's `sdk_revision` setting.
 */
export function publishReviewSdk(
  target: Target,
  commit: string,
  apply: boolean,
  dependencies: AgentSdkPublishDependencies,
): Promise<AgentSdkPublication> {
  return publishAgentSdk({
    sdk: scriptReviewSdk,
    target,
    bucket: agentSdkBucket(target),
    prefix: buildScriptReviewReferencePrefix,
    commit,
    apply,
  }, dependencies);
}

/** Publishes `commit` through Wrangler. */
export function publishReviewSdkWithWrangler(
  target: Target,
  commit: string,
  apply: boolean,
  options: Readonly<{ environment: Readonly<Record<string, string | undefined>>; log(message: string): void }>,
): Promise<AgentSdkPublication> {
  return withWranglerSdkPublication(
    REVIEW_SDK_CHECKOUT,
    target,
    options,
    (dependencies) => publishReviewSdk(target, commit, apply, dependencies),
  );
}
