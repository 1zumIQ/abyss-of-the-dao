import 'server-only';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model';
import type { PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { buildWikiSdkPrefix } from '@daoyuan/blob/workshop';
import { wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';
import { wikiAgentSettingsPolicy } from '@daoyuan/wiki-authoring/agent/settings';

/** Each environment's own AI Gateway for Wiki writing, so its logs, limits and spend stay apart from Script Review's. */
const WIKI_AI_GATEWAYS = Object.freeze({
  production: 'daoyuan-workshop-wiki',
  preview: 'daoyuan-workshop-preview-wiki',
  development: 'daoyuan-workshop-local-wiki',
} as const satisfies Record<Cloudflare.Env['DAOYUAN_ENVIRONMENT'], string>);

/** How the WikiSummaryAgent reaches its model: its own key secrets and gateways. */
export const WIKI_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'WikiSummaryAgent',
  keySecretPrefix: wikiAgentSettingsPolicy.keySecretPrefix,
  gateways: WIKI_AI_GATEWAYS,
}) satisfies AgentModelAccess;

/** The Wiki SDK's published commits in this Worker's private bucket. */
export const WORKSHOP_WIKI_SDK = Object.freeze({
  name: 'Wiki SDK',
  definition: wikiSdk,
  prefix: buildWikiSdkPrefix,
}) satisfies PublishedAgentSdk;
