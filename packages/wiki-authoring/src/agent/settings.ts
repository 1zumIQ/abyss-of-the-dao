import 'server-only';

import { createAgentSettingsPolicy, type AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

/**
 * The WikiSummaryAgent's settings policy. Its rows, key secrets and SDK commit
 * are its own: selecting a model or an SDK revision for Wiki writing changes
 * nothing for another Agent.
 */

/**
 * A turn writes a group of up to 64 entries; the generation Workflow enforces
 * the same bound. Each correction round is a turn of its own with the same budget.
 */
export const WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES = 120;

/**
 * The budget of one writing turn. Every entry needs at least one full read,
 * most a search or a reference read, its check and its share of one final
 * answer of up to 64 documents. Measured 12-entry groups took 6 to 19 model
 * requests, since models read in parallel; 400 steps leave several times that
 * for 64 entries, and a turn that reaches its limit still answers with what
 * it has and is corrected for the rest. An hour gives each entry about a
 * minute of model time for reading and writing; the caps double both.
 */
export const wikiAgentSettingsPolicy = createAgentSettingsPolicy({
  keySecretPrefix: 'WIKI_AGENT_KEY_',
  defaults: { maxSteps: 400, promptTimeoutMinutes: 60 },
  maxSteps: 800,
  maxPromptTimeoutMinutes: WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES,
});

/** `GET /workshop/api/admin/wiki/agent-settings`; current-only, because nothing stores it. */
export const wikiAgentSettingsViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: wikiAgentSettingsPolicy.viewSchema,
});

export type WikiAgentSettingsView = AgentSettingsView;
