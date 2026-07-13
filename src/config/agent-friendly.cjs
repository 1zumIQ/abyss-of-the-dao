const AGENT_FRIENDLY_ENV_KEY = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';

/**
 * @param {string | undefined} value
 * @returns {boolean}
 */
function parseAgentFriendlyEnabled(value) {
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
function isAgentFriendlyEnabled(environment = process.env) {
  return parseAgentFriendlyEnabled(environment[AGENT_FRIENDLY_ENV_KEY]);
}

module.exports = {
  AGENT_FRIENDLY_ENV_KEY,
  isAgentFriendlyEnabled,
  parseAgentFriendlyEnabled,
};
