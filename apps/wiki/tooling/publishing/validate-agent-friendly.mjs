import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

const enabled = isAgentFriendlyEnabled(process.env);
console.log(`Agent-friendly Markdown is ${enabled ? 'enabled' : 'disabled'}.`);
