import {
  publishAgentSdk,
  type AgentSdkPublication,
  type AgentSdkPublishDependencies,
} from '@daoyuan/agent-runtime/sdk-publication';
import { buildWikiSdkPrefix } from '@daoyuan/blob/workshop';
import { WIKI_SDK_TRUSTED_PATHS, wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';

import {
  agentSdkBucket,
  withWranglerSdkPublication,
  type AgentSdkCheckout,
} from '../agent-sdk/wrangler-publication';

type Target = 'preview' | 'production';

/**
 * The Wiki SDK repository: the Agent's workspace receives its instructions,
 * guides, templates and the reference tree's indexes; the reference files,
 * examples and evaluation fixtures travel in the archive.
 */
const WIKI_SDK_CHECKOUT: AgentSdkCheckout = {
  directory: 'daoyuan-wiki-sdk',
  trustedPaths: WIKI_SDK_TRUSTED_PATHS,
};

/**
 * Publishes one Wiki SDK commit to a deployment's private bucket, through the
 * shared SDK publication. Nothing reads it until an operator names it as the
 * WikiSummaryAgent's `sdk_revision` setting.
 */
export function publishWikiSdk(
  target: Target,
  commit: string,
  apply: boolean,
  dependencies: AgentSdkPublishDependencies,
): Promise<AgentSdkPublication> {
  return publishAgentSdk({
    sdk: wikiSdk,
    target,
    bucket: agentSdkBucket(target),
    prefix: buildWikiSdkPrefix,
    commit,
    apply,
  }, dependencies);
}

/** Publishes `commit` through Wrangler. */
export function publishWikiSdkWithWrangler(
  target: Target,
  commit: string,
  apply: boolean,
  options: Readonly<{ environment: Readonly<Record<string, string | undefined>>; log(message: string): void }>,
): Promise<AgentSdkPublication> {
  return withWranglerSdkPublication(
    WIKI_SDK_CHECKOUT,
    target,
    options,
    (dependencies) => publishWikiSdk(target, commit, apply, dependencies),
  );
}
