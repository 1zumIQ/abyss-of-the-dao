import 'server-only';

import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

const recordOnce = createRepeatedFailures<string>();

/**
 * Whether this deployment serves Agent knowledge tools. An invalid flag is
 * reported and counts as off, so a misconfiguration never exposes them.
 */
export function servesAgentKnowledge(): boolean {
  try {
    return isAgentFriendlyEnabled(process.env);
  } catch (error) {
    recordOnce('config-invalid', (suppressedRecords) => logWikiServerFailure({
      event: 'wiki_agent_knowledge_config_invalid',
      operation: 'read_agent_knowledge_flag',
      reason: 'config-invalid',
      suppressedRecords,
    }, error));
    return false;
  }
}
