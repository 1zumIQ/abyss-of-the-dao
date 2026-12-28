import 'server-only';

import { createAgentSettingsPolicy, type AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

/** Pending receipts and running lanes may still have the former two-hour wait pinned. */
export const WIKI_AGENT_MAX_PINNED_TIMEOUT_MINUTES = 120;

/**
 * A turn writes up to 64 entries. Parallel reads let measured 12-entry
 * groups finish in 6 to 19 requests. Corrections ask for outstanding
 * entries only and share the group's cumulative budget.
 */
export const wikiAgentSettingsPolicy = createAgentSettingsPolicy({
  keySecretPrefix: 'WIKI_AGENT_KEY_',
  defaults: { maxSteps: 128, promptTimeoutMinutes: 30 },
  maxSteps: 400,
  maxPromptTimeoutMinutes: 60,
  storedLimits: { maxSteps: 800, maxPromptTimeoutMinutes: WIKI_AGENT_MAX_PINNED_TIMEOUT_MINUTES },
});

/** `GET /workshop/api/admin/wiki/agent-settings`; current-only, because nothing stores it. */
export const wikiAgentSettingsViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: wikiAgentSettingsPolicy.viewSchema,
});

export type WikiAgentSettingsView = AgentSettingsView;
