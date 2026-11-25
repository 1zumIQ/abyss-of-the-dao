import 'server-only';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model';
import type { PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { buildWikiSdkPrefix } from '@daoyuan/blob/workshop';
import { wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';
import { wikiAgentSettingsPolicy } from '@daoyuan/wiki-authoring/agent/settings';

/** How the WikiSummaryAgent reaches its model: its own key secrets and gateways. */
export const WIKI_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'WikiSummaryAgent',
  keySecretPrefix: wikiAgentSettingsPolicy.keySecretPrefix,
  gatewayBinding: 'WIKI_AI_GATEWAY_ID' satisfies keyof Cloudflare.Env,
}) satisfies AgentModelAccess;

/** The Wiki SDK's published commits in this Worker's private bucket. */
export const WORKSHOP_WIKI_SDK = Object.freeze({
  name: 'Wiki SDK',
  definition: wikiSdk,
  prefix: buildWikiSdkPrefix,
}) satisfies PublishedAgentSdk;
