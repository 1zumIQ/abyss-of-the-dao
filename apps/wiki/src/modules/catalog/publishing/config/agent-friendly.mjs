export const AGENT_FRIENDLY_ENV_KEY = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';

/**
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function parseAgentFriendlyEnabled(value) {
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;

  throw new Error(
    `${AGENT_FRIENDLY_ENV_KEY} must be unset, "true", or "false"; received ${JSON.stringify(value)}.`,
  );
}

/**
 * @param {Record<string, string | undefined>} environment
 * @returns {boolean}
 */
export function isAgentFriendlyEnabled(environment) {
  return parseAgentFriendlyEnabled(environment[AGENT_FRIENDLY_ENV_KEY]);
}
