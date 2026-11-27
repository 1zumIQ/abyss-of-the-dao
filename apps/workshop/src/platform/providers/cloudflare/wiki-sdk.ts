import 'server-only';

import type { PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { buildWikiSdkPrefix } from '@daoyuan/blob/workshop';
import { wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';

/** The Wiki SDK's published commits in this Worker's private bucket. */
export const WORKSHOP_WIKI_SDK = Object.freeze({
  name: 'Wiki SDK',
  definition: wikiSdk,
  prefix: buildWikiSdkPrefix,
}) satisfies PublishedAgentSdk;
