import { AGENT_SDK_INSTRUCTIONS } from '@daoyuan/agent-runtime/sdk';
import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';

/**
 * The review SDK repository: the Agent's review workspace receives its instructions and project
 * documents. Nothing reads a published commit until an operator names it as Script Review's
 * `sdk_revision` setting.
 */
export const reviewSdkSource = {
  sdk: scriptReviewSdk,
  checkout: { directory: 'daoyuan-review-sdk', trustedPaths: [AGENT_SDK_INSTRUCTIONS, 'docs'] },
  prefix: buildScriptReviewReferencePrefix,
};
