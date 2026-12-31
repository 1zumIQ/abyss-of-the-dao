export const AGENT_FRIENDLY_ENV_KEY = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';

export function parseAgentFriendlyEnabled(value: string | undefined): boolean {
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;

  throw new Error(
    `${AGENT_FRIENDLY_ENV_KEY} must be unset, "true", or "false"; received ${JSON.stringify(value)}.`,
  );
}

export function isAgentFriendlyEnabled(environment: Record<string, string | undefined>): boolean {
  return parseAgentFriendlyEnabled(environment[AGENT_FRIENDLY_ENV_KEY]);
}
