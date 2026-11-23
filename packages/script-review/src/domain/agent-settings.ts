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
 *
 * Both budgets end a turn with an answer, so the defaults agree. Production
 * review steps at `xhigh` took 3 to 40 seconds, about three a minute with their
 * tools. A 30-minute wait keeps its last fifth for the answer, leaving about
 * 24 minutes of work, roughly 70 steps; 80 steps keeps the step budget the
 * usual bound and the wait the bound for slow steps. The earlier 20 minutes
 * could not hold 120 such steps: the eight failed Production reviews of
 * November 18 to 22 were all still working after 15 minutes (#691).
 */
export const scriptReviewAgentSettingsPolicy = createAgentSettingsPolicy({
  keySecretPrefix: 'SCRIPT_REVIEW_AGENT_KEY_',
  defaults: { maxSteps: 80, promptTimeoutMinutes: SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES },
  maxSteps: 200,
  maxPromptTimeoutMinutes: SCRIPT_REVIEW_AGENT_MAX_PROMPT_TIMEOUT_MINUTES,
});

/** The read-only administration view of the Agent settings; it never carries a key. */
export const scriptReviewAgentSettingsViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ScriptReviewAgentSettingsViewSchemaVersion,
  dataSchema: scriptReviewAgentSettingsPolicy.viewSchema,
});

export type ScriptReviewAgentSettingsViewV2 = AgentSettingsView;
