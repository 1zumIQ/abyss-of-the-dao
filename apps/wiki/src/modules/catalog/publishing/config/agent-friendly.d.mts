export const AGENT_FRIENDLY_ENV_KEY: 'DAOYUAN_ENABLE_AGENT_FRIENDLY';

export function parseAgentFriendlyEnabled(value: string | undefined): boolean;

export function isAgentFriendlyEnabled(environment: Record<string, string | undefined>): boolean;
export function acceptsAgentMarkdown(accept: string | null): boolean;
