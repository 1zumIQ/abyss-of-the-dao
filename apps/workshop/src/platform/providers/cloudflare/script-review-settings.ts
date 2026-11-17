import 'server-only';

import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';

import { WorkshopAgentSettingsObject } from './agent-settings-object';

/**
 * The Script Review Agent's settings object. The shared settings object keeps
 * its tables; Script Review's policy gives their defaults and validates every
 * read.
 */
export class WorkshopScriptReviewSettings extends WorkshopAgentSettingsObject {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env, scriptReviewAgentSettingsPolicy.defaults);
  }
}
