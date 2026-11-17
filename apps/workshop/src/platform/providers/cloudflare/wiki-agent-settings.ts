import 'server-only';

import { wikiAgentSettingsPolicy } from '@daoyuan/wiki-authoring/agent/settings';

import { WorkshopAgentSettingsObject } from './agent-settings-object';

/**
 * The WikiSummaryAgent's settings object: its own class and namespace, so its
 * provider rows, model, budget and SDK commit are selected apart from Script
 * Review's. The shared settings object keeps the tables; the Wiki policy gives
 * their defaults and validates every read.
 */
export class WorkshopWikiAgentSettings extends WorkshopAgentSettingsObject {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env, wikiAgentSettingsPolicy.defaults);
  }
}
