export const AGENT_FRIENDLY_ENV_KEY = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';
const MARKDOWN_MEDIA_TYPE = 'text/markdown';
const QUALITY_VALUE_PATTERN = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u;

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

/**
 * @param {string | null} accept
 * @returns {boolean}
 */
export function acceptsAgentMarkdown(accept) {
  if (!accept) return false;

  return accept.split(',').some((range) => {
    const [rawMediaType, ...rawParameters] = range.split(';');
    if (rawMediaType?.trim().toLowerCase() !== MARKDOWN_MEDIA_TYPE) return false;

    const qualityParameter = rawParameters.find((parameter) => {
      const separator = parameter.indexOf('=');
      return separator >= 0
        && parameter.slice(0, separator).trim().toLowerCase() === 'q';
    });
    if (!qualityParameter) return true;

    const quality = qualityParameter.slice(qualityParameter.indexOf('=') + 1).trim();
    return QUALITY_VALUE_PATTERN.test(quality) && Number(quality) > 0;
  });
}
