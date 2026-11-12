import { createAgentSettingsPolicy, type AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

const ScriptReviewAgentSettingsViewSchemaVersion = 2 as const;

/** A review turn waits at most this long; the Workflow core enforces the same bound. */
export const SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES = 30;

/**
 * Script Review's own Agent settings: its provider key secrets, budget limits
 * and stored rows, decoded by the shared settings mechanics. The provider,
 * model, effort, budget and SDK commit are fixed for each attempt when its
 * analysis starts.
 */
export const scriptReviewAgentSettingsPolicy = createAgentSettingsPolicy({
  keySecretPrefix: 'SCRIPT_REVIEW_AGENT_KEY_',
  defaults: { maxSteps: 120, promptTimeoutMinutes: 20 },
  maxSteps: 200,
  maxPromptTimeoutMinutes: SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES,
});

/** The read-only administration view of the Agent settings; it never carries a key. */
export const scriptReviewAgentSettingsViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ScriptReviewAgentSettingsViewSchemaVersion,
  dataSchema: scriptReviewAgentSettingsPolicy.viewSchema,
});

export type ScriptReviewAgentSettingsViewV2 = AgentSettingsView;
