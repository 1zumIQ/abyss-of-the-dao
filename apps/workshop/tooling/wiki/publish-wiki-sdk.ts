import { buildWikiSdkPrefix } from '@daoyuan/blob/workshop';
import { WIKI_SDK_TRUSTED_PATHS, wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';

/**
 * The Wiki SDK repository: the Agent's workspace receives its instructions, guides, templates and
 * the reference tree's indexes; the reference files, examples and evaluation fixtures travel in the
 * archive. Nothing reads a published commit until an operator names it as the WikiSummaryAgent's
 * `sdk_revision` setting.
 */
export const wikiSdkSource = {
  sdk: wikiSdk,
  checkout: { directory: 'daoyuan-wiki-sdk', trustedPaths: WIKI_SDK_TRUSTED_PATHS },
  prefix: buildWikiSdkPrefix,
};
