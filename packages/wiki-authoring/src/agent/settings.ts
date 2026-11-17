import 'server-only';

import { createAgentSettingsPolicy, type AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

/**
 * The WikiSummaryAgent's settings policy. Its rows, key secrets and SDK commit
 * are its own: selecting a model or an SDK revision for Wiki writing changes
 * nothing for another Agent.
 */

/** A turn writes a group of entries; the generation Workflow enforces the same bound. */
export const WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES = 30;

export const wikiAgentSettingsPolicy = createAgentSettingsPolicy({
  keySecretPrefix: 'WIKI_AGENT_KEY_',
  defaults: { maxSteps: 200, promptTimeoutMinutes: 25 },
  maxSteps: 400,
  maxPromptTimeoutMinutes: WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES,
});

/** `GET /workshop/api/admin/wiki/agent-settings`; current-only, because nothing stores it. */
export const wikiAgentSettingsViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: wikiAgentSettingsPolicy.viewSchema,
});

export type WikiAgentSettingsView = AgentSettingsView;
